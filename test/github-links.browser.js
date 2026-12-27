import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

const screenshots = process.env.TWGIT_SCREENSHOTS;

/** A repository on `branch` whose origin is GitHub. `sent` records the branch as fetched from there. */
async function makeRepository(t, {branch, sent, remote = 'https://github.com/fixture/neko.git'}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-links-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8'}).trim();
    git('init', '-q', '-b', branch);
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.com');
    await fs.writeFile(path.join(root, 'README.md'), '# neko\n');
    git('add', '.');
    git('commit', '-q', '-m', 'Start');
    if (remote) git('remote', 'add', 'origin', remote);
    if (sent) {
        git('update-ref', `refs/remotes/origin/${branch}`, 'HEAD');
        git('config', `branch.${branch}.remote`, 'origin');
        git('config', `branch.${branch}.merge`, `refs/heads/${branch}`);
    }
    return root;
}

async function open(t, {locale, root, width = 900}) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    const browser = await chromium.launch();
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width, height: 800}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale, writable: true, folders: true});
    if (root) {
        const cdp = await page.context().newCDPSession(page);
        for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
            type, x: 100, y: 100, data: {items: [], files: [root], dragOperationsMask: 1}});
        await page.waitForFunction(() => window.directoryReady);
        await page.locator('#side').getByRole('button', {name: locale === 'ja' ? /^フォルダを開く/u : 'Open Folder…'}).click();
        await page.getByRole('button', {name: /^(?:Branch|ブランチ): /u}).waitFor();
    }
    // The stand-in menu item takes no clicks; the item itself answers the keyboard.
    await page.locator('#file-menu').getByRole('button', {name: locale === 'ja' ? 'GitHub のページを開く…' : 'Open GitHub pages…'}).press('Enter');
    return {page, dialog: page.getByRole('dialog', {name: locale === 'ja' ? 'GitHub のページを開く' : 'Open GitHub pages'})};
}

test('a branch sent to GitHub gets every page of its repository, in Japanese and in a narrow window', async t => {
    const root = await makeRepository(t, {branch: '12-neko-walk', sent: true});
    const {page, dialog} = await open(t, {locale: 'ja', root, width: 390});
    await expect(dialog.getByText('fixture/neko', {exact: true})).toBeVisible();
    const pull = dialog.getByRole('link', {name: '今のブランチからプルリクエストを作る', exact: true});
    await expect(pull).toHaveAttribute('href', 'https://github.com/fixture/neko/compare/12-neko-walk?expand=1');
    await expect(pull).toHaveAttribute('target', '_blank');
    await expect(pull).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(dialog.getByRole('link', {name: 'ライセンスを追加', exact: true})).toBeVisible();
    await expect(dialog.getByRole('link', {name: '「Wiki」の使い方'})).toHaveAttribute('href', /turbowarp-plus-guides-github\/talk-lessons\/#chapter-07$/u);
    assert.equal(await dialog.evaluate(element => [...element.querySelectorAll('.twgit-github-links, .twgit-github-links *')]
        .every(item => item.getBoundingClientRect().right <= innerWidth)), true);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'github-links-ja.png')});
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
});

test('a branch that was not sent and an existing license hide their links', async t => {
    const root = await makeRepository(t, {branch: 'draft', sent: false});
    await fs.writeFile(path.join(root, 'LICENSE'), 'MIT\n');
    const {page, dialog} = await open(t, {locale: 'en', root});
    await expect(dialog.getByRole('link', {name: 'Issues', exact: true})).toHaveAttribute('href', 'https://github.com/fixture/neko/issues');
    await expect(dialog.getByText('Send the current branch to GitHub', {exact: false})).toBeVisible();
    await expect(dialog.locator('[data-github-link=newPull], [data-github-link=license]')).toHaveCount(0);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'github-links-en.png')});
});

test('without a repository or a GitHub remote the account links remain', async t => {
    const {dialog} = await open(t, {locale: 'en'});
    await expect(dialog.getByRole('link', {name: 'Create a repository', exact: true})).toHaveAttribute('href', 'https://github.com/new');
    await expect(dialog.locator('[data-github-link]')).toHaveCount(3);
    const root = await makeRepository(t, {branch: 'main', sent: false, remote: 'https://example.com/fixture/neko.git'});
    const other = await open(t, {locale: 'en', root});
    await expect(other.dialog.getByText('has no GitHub remote', {exact: false})).toBeVisible();
    await expect(other.dialog.locator('[data-github-link]')).toHaveCount(3);
});
