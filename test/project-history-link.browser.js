import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function repositoryFiles(t) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-history-link-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    // A commit can start Git's background maintenance, whose lock file may vanish while the files are read.
    const git = (...args) => execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'user.name=Fixture',
        '-c', 'user.email=fixture@example.invalid', ...args], {cwd: directory});
    git('init', '-q', '-b', 'main');
    for (const text of ['First step', 'Second step']) {
        await fs.writeFile(path.join(directory, 'notes.txt'), `${text}\n`);
        git('add', '-A');
        git('commit', '-q', '-m', text);
    }
    const files = [];
    for (const entry of await fs.readdir(directory, {recursive: true, withFileTypes: true})) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        files.push([path.relative(directory, file).split(path.sep).join('/'), [...await fs.readFile(file)]]);
    }
    return files;
}

test('a history from a link can be read, offers nothing that writes, and leaves with its project', async t => {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./project-history-link-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 1000, height: 700}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.url);
    await page.evaluate(files => openHistory(files), await repositoryFiles(t));
    const side = page.locator('#side');
    await side.getByText('Set up Git').or(side.getByRole('button', {name: 'Open Folder…'})).first().waitFor();
    // Nothing shows until the project is on the screen.
    assert.equal(await side.locator('.twgit-graph-commit').count(), 0);
    await page.evaluate(() => setProjectState('SHOWING_WITHOUT_ID'));
    await side.locator('.twgit-graph-commit').first().waitFor();
    // Showing the history brings the panel up. In this page it is a dialog over the side panel.
    const panel = page.getByRole('dialog', {name: 'Local Git'});
    await panel.waitFor({timeout: 5000}).catch(() => {});
    if (await panel.isVisible()) await page.keyboard.press('Escape');
    await side.locator('.twgit-graph-menu-button').first().click();
    const items = await page.getByRole('menuitem').allTextContents();
    assert.ok(items.length && !items.some(item => /branch|restore/i.test(item)), items.join());
    await page.keyboard.press('Escape');
    await side.getByRole('button', {name: /^First step/}).click();
    await panel.getByText('Repository: star-history').waitFor();
    await panel.getByText('notes.txt').first().waitFor();
    assert.deepEqual(await page.evaluate(() => requests), ['https://editor.test/star-history.zip']);
    // The steps that save, commit, send and merge are not there, nor are the actions that write.
    assert.equal(await page.getByRole('list', {name: 'Local Git views'}).count(), 0);
    assert.equal(await page.getByRole('button', {name: /commit$|Connect to GitHub|Switch/i}).count(), 0);
    await page.evaluate(() => loadAnotherProject());
    await side.locator('.twgit-graph-commit').first().waitFor({state: 'detached'});
    assert.deepEqual(errors, []);
});
