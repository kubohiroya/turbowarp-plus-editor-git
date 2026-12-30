import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';
import {commit, git, startFixture} from './smart-http-fixture.js';

const screenshots = process.env.TWGIT_SCREENSHOTS;

test('deletes a branch on GitHub from the branch menu and the history, after signing in and asking, and offers Undo', async t => {
    const fixture = await startFixture(t);
    const {bare, client, seed} = fixture;
    // Two branches on GitHub that were fetched; only one has a local branch.
    const branch = async (name, text) => {
        git(seed, 'switch', '-q', '-c', name, 'main');
        await fs.writeFile(path.join(seed, 'project.txt'), text);
        const oid = commit(seed, text);
        git(seed, 'push', '-q', bare, name);
        git(client, 'fetch', '-q', bare, `${name}:refs/remotes/origin/${name}`);
        return oid;
    };
    const walk = await branch('walk', 'ネコが歩く');
    const jump = await branch('jump', 'ネコが跳ぶ');
    git(client, 'branch', '--no-track', 'walk', 'origin/walk');
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    fixture.origins.add(new URL(server.url).origin);
    const args = ['--enable-experimental-web-platform-features'];
    if (process.platform === 'darwin') args.push('--single-process', '--no-zygote', '--disable-crash-reporter');
    const browser = await chromium.launch({args});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let pulls = [];
    await page.route('https://api.github.com/**', route => route.fulfill({json: pulls, headers: {'Access-Control-Allow-Origin': '*'}}));
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale: 'ja', writable: true, connection: true, proxyOrigin: fixture.origin});
    const cdp = await page.context().newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
        type, x: 100, y: 100, data: {items: [], files: [client], dragOperationsMask: 1}});
    await page.waitForFunction(() => window.directoryReady);
    const side = page.locator('#side');
    await side.getByRole('button', {name: 'リポジトリを選択…'}).click();
    await page.getByRole('dialog', {name: 'ローカル Git', exact: true}).getByRole('button', {name: '閉じる', exact: true}).first().click();
    const button = page.getByRole('button', {name: 'ブランチ: main', exact: true});
    const list = page.getByRole('menu', {name: 'ブランチを削除'});
    const snackbar = page.locator('[data-git-snackbar]');
    const openList = async () => {
        await button.click();
        await page.getByRole('menuitem', {name: 'ブランチを削除…', exact: true}).click();
        await list.waitFor();
    };
    const has = name => git(bare, 'branch', '--list', name) !== '';
    await openList();
    assert.deepEqual(await list.getByRole('menuitem').allTextContents(),
        ['walk を削除…', 'GitHub の jump を削除…', 'GitHub の main を削除…', 'GitHub の walk を削除…']);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'remote-delete-menu.png')});
    // Signing in comes first, and the deletion goes on from there.
    await list.getByRole('menuitem', {name: 'GitHub の walk を削除…'}).click();
    await page.getByRole('dialog', {name: 'リポジトリの GitHub 接続'}).locator('button', {hasText: /^接続$/u}).click();
    const confirm = page.getByRole('dialog', {name: 'GitHub のブランチを削除', exact: true});
    await confirm.getByText(`GitHub の fixture/work から、ブランチ walk を削除しますか？ 先頭のコミットは「ネコが歩く」（${walk.slice(0, 8)}）です。`, {exact: false}).waitFor();
    await confirm.getByText('コミットはすべて、このパソコンの walk に入っています', {exact: false}).waitFor();
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'remote-delete-confirm.png')});
    await confirm.getByRole('button', {name: 'キャンセル'}).click();
    await confirm.waitFor({state: 'detached'});
    assert.equal(has('walk'), true);
    await openList();
    await list.getByRole('menuitem', {name: 'GitHub の walk を削除…'}).click();
    await confirm.getByRole('button', {name: 'GitHub から削除'}).click();
    await snackbar.getByRole('status').getByText(`GitHub の walk を削除しました（コミット ${walk.slice(0, 8)}）。`).waitFor();
    assert.equal(has('walk'), false);
    assert.equal(git(client, 'rev-parse', 'walk'), walk);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'remote-deleted.png')});
    await snackbar.getByRole('button', {name: '元に戻す'}).click();
    await snackbar.getByRole('status').getByText('GitHub に walk を作り直しました。').waitFor();
    assert.equal(git(bare, 'rev-parse', 'walk'), walk);
    // The default branch, and one that a pull request uses, stay.
    await openList();
    await list.getByRole('menuitem', {name: 'GitHub の main を削除…'}).click();
    await snackbar.getByRole('alert').getByText('GitHub の既定のブランチなので、削除できません。').waitFor();
    pulls = [{number: 12, title: '跳ぶ', head: {ref: 'jump', sha: jump, repo: {full_name: 'fixture/work'}},
        base: {ref: 'main', sha: walk, repo: {full_name: 'fixture/work'}}}];
    const inHistory = async () => {
        await side.getByRole('button', {name: '操作: ネコが跳ぶ'}).click();
        await side.getByRole('menuitem', {name: 'GitHub の jump を削除…'}).click();
    };
    await inHistory();
    await snackbar.getByRole('alert').getByText('jump は、開いているプルリクエスト #12 が使っています。', {exact: false}).waitFor();
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'remote-delete-used.png')});
    assert.equal(await confirm.count(), 0);
    assert.equal(has('jump'), true);
    // From the history: this branch alone has its commit.
    pulls = [];
    await inHistory();
    await confirm.getByText('main, origin/main に取り込まれていないコミットが 1 件あります', {exact: false}).waitFor();
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'remote-delete-unmerged.png')});
    await confirm.getByRole('button', {name: 'GitHub から削除'}).click();
    await snackbar.getByRole('status').getByText(`GitHub の jump を削除しました（コミット ${jump.slice(0, 8)}）。`).waitFor();
    await side.locator(`[data-oid="${jump}"]`).waitFor({state: 'detached'});
    assert.equal(has('jump'), false);
    // Deleted by someone else on GitHub: only the copy here is left to remove.
    git(bare, 'branch', '-qD', 'walk');
    await openList();
    await list.getByRole('menuitem', {name: 'GitHub の walk を削除…'}).click();
    const forget = page.getByRole('dialog', {name: 'GitHub にはもうないブランチ'});
    await forget.getByRole('button', {name: '控えを消す'}).click();
    const forgotten = snackbar.filter({hasText: '控えの'});
    await forgotten.getByRole('status').getByText(`控えの origin/walk を消しました（コミット ${walk.slice(0, 8)}）。`).waitFor();
    assert.equal(await forgotten.getByRole('button', {name: '元に戻す'}).count(), 0);
    assert.equal(git(client, 'for-each-ref', '--format=%(refname)', 'refs/remotes').includes('walk'), false);
    assert.deepEqual(errors, []);
});
