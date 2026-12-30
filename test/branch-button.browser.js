import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

// Screenshots go where TWGIT_SCREENSHOTS points, when set.
const screenshots = process.env.TWGIT_SCREENSHOTS;
const repository = {repository: true, branch: 'main', head: '1234567890abcdef1234567890abcdef12345678',
    branches: ['jump', 'main', 'sound'], remoteBranches: ['score'], writable: true, busy: false, project: true};
const noRepository = {repository: false, branch: undefined, head: null, branches: [], remoteBranches: [], writable: false, busy: false,
    project: false};

async function open(t, locale) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-button-page.js', import.meta.url))});
    const browser = await chromium.launch();
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 640, height: 420}, locale: locale === 'ja' ? 'ja-JP' : 'en-US', deviceScaleFactor: 2});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'error') errors.push(message.text());});
    // The snackbar's time runs on a clock the test moves.
    await page.clock.install();
    await page.goto(server.url);
    const mount = (state, deletes = false) => page.evaluate(value => mountBranchButton(value), {state, locale, deletes});
    const calls = () => page.evaluate(() => calls);
    const focused = () => page.evaluate(() => document.activeElement.textContent);
    t.after(() => assert.deepEqual(errors, []));
    return {page, mount, calls, focused};
}

test('the branch button lists the branches, moves with the keyboard and switches through the panel in Japanese', async t => {
    const {page, mount, calls, focused} = await open(t, 'ja');
    await mount(repository);
    const button = page.getByRole('button', {name: 'ブランチ: main'});
    assert.equal(await button.getAttribute('aria-haspopup'), 'menu');
    assert.equal(await button.getAttribute('aria-expanded'), 'false');
    assert.match(await button.textContent(), /^main▾$/u);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-button.png')});

    // ArrowDown opens the menu on the current branch; the arrows wrap, Home and End go to the ends.
    await button.focus();
    await page.keyboard.press('ArrowDown');
    const menu = page.getByRole('menu', {name: 'ブランチ'});
    await menu.waitFor();
    assert.equal(await button.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await menu.locator('[role^="menuitem"]').allTextContents(),
        ['jump', '✓main', 'sound', 'score を作って切り替える', '新しいブランチ…', 'ローカル Git を開く']);
    assert.deepEqual(await menu.getByRole('menuitemradio').evaluateAll(items => items.map(item => item.getAttribute('aria-checked'))),
        ['false', 'true', 'false']);
    assert.equal(await focused(), '✓main');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'sound');
    await page.keyboard.press('End');
    assert.equal(await focused(), 'ローカル Git を開く');
    await page.keyboard.press('ArrowDown');
    assert.equal(await focused(), 'jump');
    await page.keyboard.press('ArrowUp');
    assert.equal(await focused(), 'ローカル Git を開く');
    await page.keyboard.press('Home');
    assert.equal(await focused(), 'jump');
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-menu.png')});
    // Escape closes the menu and returns to the button.
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(), 0);
    assert.equal(await button.evaluate(element => element === document.activeElement), true);

    // ArrowUp opens on the last item. Choosing the current branch only closes the menu.
    await page.keyboard.press('ArrowUp');
    assert.equal(await focused(), 'ローカル Git を開く');
    await page.keyboard.press('Enter');
    assert.deepEqual(await calls(), [['open']]);
    await button.click();
    await menu.getByRole('menuitemradio', {name: 'main'}).click();
    assert.equal(await menu.count(), 0);
    assert.deepEqual(await calls(), [['open']]);

    // A switch goes through the panel; its result shows in a snackbar, and the panel stays closed.
    const snackbar = page.locator('[data-git-snackbar]');
    await button.click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.deepEqual((await calls()).at(-1), ['switchBranch', 'sound']);
    await page.evaluate(() => finish({done: true}));
    await snackbar.getByRole('status').getByText('ブランチを切り替えました。').waitFor();
    // With a project folder selected, it offers the panel's Reload Project; focus stays on the button.
    const reload = snackbar.getByRole('button', {name: '作品を再読込'});
    assert.equal(await reload.count(), 1);
    assert.equal(await button.evaluate(element => element === document.activeElement), true);
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-snackbar.png')});
    // Tab reaches its buttons; while focused it stays, and it hides after six seconds once left alone.
    await page.keyboard.press('Tab');
    assert.equal(await reload.evaluate(element => element === document.activeElement), true);
    await page.clock.runFor(7000);
    assert.equal(await snackbar.count(), 1);
    await page.keyboard.press('Tab');
    assert.equal(await snackbar.getByRole('button', {name: '閉じる'}).evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Shift+Tab');
    await reload.click();
    await snackbar.waitFor({state: 'detached'});
    assert.deepEqual((await calls()).at(-1), ['reload']);
    assert.equal(await button.evaluate(element => element === document.activeElement), true);
    // A refused switch tells the panel's reason as an alert, with a way to open the panel.
    await button.click();
    await menu.getByRole('menuitemradio', {name: 'jump'}).click();
    await page.evaluate(() => finish({done: false, error: 'ブランチを切り替える前に、実行を止めてください。'}));
    await snackbar.getByRole('alert').getByText('ブランチを切り替える前に、実行を止めてください。').waitFor();
    assert.equal(await snackbar.getByRole('button', {name: '作品を再読込'}).count(), 0);
    await snackbar.getByRole('button', {name: 'ローカル Git を開く'}).click();
    await snackbar.waitFor({state: 'detached'});
    assert.deepEqual((await calls()).slice(-2), [['switchBranch', 'jump'], ['open']]);
    // A switch cancelled at the panel's question tells nothing.
    await button.click();
    await menu.getByRole('menuitemradio', {name: 'jump'}).click();
    await page.evaluate(() => finish({done: false}));
    await menu.waitFor({state: 'detached'});
    await page.clock.runFor(100);
    assert.equal(await snackbar.count(), 0);
    // Without a project folder there is nothing to reload; a new result replaces the old, and hides by itself.
    await mount({...repository, project: false});
    await button.click();
    await menu.getByRole('menuitem', {name: 'score を作って切り替える'}).click();
    await page.evaluate(() => finish({done: true}));
    await snackbar.getByText('ブランチを切り替えました。').waitFor();
    assert.deepEqual(await snackbar.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))), ['閉じる']);
    assert.equal(await snackbar.locator('button.twgit-close svg').count(), 1);
    assert.deepEqual((await calls()).at(-1), ['createFromRemote', 'score']);
    await page.clock.runFor(5000);
    assert.equal(await snackbar.count(), 1);
    await page.clock.runFor(1500);
    await snackbar.waitFor({state: 'detached'});
    // Hovering keeps it; Escape on it closes it and returns to the button.
    await button.click();
    await menu.getByRole('menuitemradio', {name: 'sound'}).click();
    await page.evaluate(() => finish({done: false, error: '最初の理由'}));
    await snackbar.getByText('最初の理由').waitFor();
    await button.click();
    await menu.getByRole('menuitemradio', {name: 'sound'}).click();
    await page.evaluate(() => finish({done: false, error: '次の理由'}));
    await snackbar.getByText('次の理由').waitFor();
    assert.equal(await snackbar.count(), 1);
    await snackbar.hover();
    await page.clock.runFor(7000);
    assert.equal(await snackbar.count(), 1);
    await snackbar.getByRole('button', {name: 'ローカル Git を開く'}).focus();
    await page.keyboard.press('Escape');
    await snackbar.waitFor({state: 'detached'});
    assert.equal(await button.evaluate(element => element === document.activeElement), true);
    assert.deepEqual((await calls()).filter(call => call[0] === 'open'), [], 'Escape runs no action');
    await mount(repository);

    // New Branch: a small form at HEAD, with "Switch to it" on. A refused name stays to be corrected.
    await button.click();
    await menu.getByRole('menuitem', {name: '新しいブランチ…'}).click();
    const dialog = page.getByRole('dialog', {name: '新しいブランチ'});
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('checkbox', {name: '作ったら切り替える'}).isChecked(), true);
    const input = dialog.getByRole('textbox', {name: '新しいブランチの名前'});
    assert.equal(await input.evaluate(element => element === document.activeElement), true);
    await page.keyboard.type('main');
    await page.keyboard.press('Enter');
    assert.deepEqual((await calls()).at(-1), ['createBranch', 'main', true]);
    assert.equal(await input.isDisabled(), true);
    await page.evaluate(() => finish({done: false, error: '同じ名前のブランチがすでにあります。'}));
    await dialog.getByRole('alert').getByText('同じ名前のブランチがすでにあります。').waitFor();
    await page.waitForFunction(() => document.activeElement.matches('[role="dialog"] input:not([type])') &&
        document.activeElement.selectionEnd === 4);
    await page.keyboard.type('title-screen');
    await dialog.getByRole('checkbox').uncheck();
    await dialog.getByRole('button', {name: 'ブランチを作る'}).click();
    assert.deepEqual((await calls()).at(-1), ['createBranch', 'title-screen', false]);
    await page.evaluate(() => finish({done: true}));
    await dialog.waitFor({state: 'detached'});
    // Created without switching: the snackbar says so, and the panel stays closed.
    await snackbar.getByRole('status').getByText('ブランチを作りました。').waitFor();
    assert.deepEqual((await calls()).at(-1), ['createBranch', 'title-screen', false]);
    assert.equal(await button.evaluate(element => element === document.activeElement), true);
    await snackbar.getByRole('button', {name: '閉じる'}).click();
    // Escape cancels the form.
    await button.click();
    await menu.getByRole('menuitem', {name: '新しいブランチ…'}).click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'detached'});

    // While the panel is busy, the branches cannot be chosen.
    await mount({...repository, busy: true});
    await button.click();
    assert.deepEqual(await menu.locator('[aria-disabled="true"]').allTextContents(),
        ['jump', 'sound', 'score を作って切り替える', '新しいブランチ…']);
    await menu.getByRole('menuitemradio', {name: 'jump'}).click({force: true});
    assert.deepEqual(await calls(), []);
    // A click elsewhere closes the menu.
    await page.mouse.click(20, 300);
    await menu.waitFor({state: 'detached'});
});

test('the branch menu deletes another branch and offers Undo', async t => {
    const {page, mount, calls, focused} = await open(t, 'ja');
    await mount(repository, true);
    const button = page.getByRole('button', {name: 'ブランチ: main'});
    const snackbar = page.locator('[data-git-snackbar]');
    const list = page.getByRole('menu', {name: 'ブランチを削除'});
    const openList = async () => {
        await button.click();
        await page.getByRole('menuitem', {name: 'ブランチを削除…'}).click();
        await list.waitFor();
    };
    await openList();
    // The current branch is not offered; the keyboard moves as in the menu before it.
    assert.deepEqual(await list.getByRole('menuitem').allTextContents(), ['jump を削除…', 'sound を削除…']);
    assert.equal(await focused(), 'jump を削除…');
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-delete-menu.png')});
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await list.waitFor({state: 'detached'});
    assert.deepEqual(await calls(), [['deleteBranch', 'sound']]);
    await page.evaluate(() => finishDelete());
    await snackbar.getByRole('status').getByText('sound を削除しました（コミット abcdef01）。').waitFor();
    if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-deleted.png')});
    await snackbar.getByRole('button', {name: '元に戻す'}).click();
    assert.deepEqual((await calls()).at(-1), ['undo', 'sound']);
    await page.evaluate(() => finish({done: true}));
    await snackbar.getByRole('status').getByText('ブランチを元に戻しました。').waitFor();
    // A refusal tells why; a declined confirmation tells nothing.
    await openList();
    await list.getByRole('menuitem', {name: 'jump を削除…'}).click();
    await page.evaluate(() => finish({done: false, error: '断った理由'}));
    await snackbar.getByRole('alert').getByText('断った理由').waitFor();
    await snackbar.getByRole('button', {name: '閉じる'}).click();
    await openList();
    await list.getByRole('menuitem', {name: 'jump を削除…'}).click();
    await page.evaluate(() => finish({done: false}));
    assert.equal(await snackbar.count(), 0);
    // Nothing to delete with only the current branch, and nothing offered without writes.
    for (const state of [{...repository, branches: ['main']}, {...repository, writable: false}]) {
        await mount(state, true);
        await button.click();
        assert.equal(await page.getByRole('menuitem', {name: 'ブランチを削除…'}).count(), 0);
        await page.keyboard.press('Escape');
    }
});

test('the branch button tells each repository state apart, and only lists the branches without writes', async t => {
    const {page, mount, calls} = await open(t, 'ja');
    // No repository: "Git", which offers to choose one.
    await mount(noRepository);
    const git = page.getByRole('button', {name: 'ローカル Git'});
    assert.match(await git.textContent(), /^Git▾$/u);
    await git.click();
    const menu = page.getByRole('menu', {name: 'ブランチ'});
    assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['リポジトリを選択…', 'ローカル Git を開く']);
    await page.keyboard.press('Enter');
    assert.deepEqual(await calls(), [['choose']]);

    // A detached HEAD shows its short commit ID; no branch is current.
    await mount({...repository, branch: undefined});
    const detached = page.getByRole('button', {name: 'ブランチ未選択の HEAD: 1234567'});
    await detached.click();
    assert.deepEqual(await menu.getByRole('menuitemradio').evaluateAll(items => items.map(item => item.getAttribute('aria-checked'))),
        ['false', 'false', 'false']);
    await page.keyboard.press('Escape');

    // A branch without records yet says so, and offers no new branch, since there is no commit to start one at.
    await mount({...repository, head: null, branches: [], remoteBranches: []});
    const unborn = page.getByRole('button', {name: 'ブランチ: main (コミットはまだありません)'});
    assert.match(await unborn.textContent(), /^mainコミットはまだありません▾$/u);
    await unborn.click();
    assert.deepEqual(await menu.locator('[role^="menuitem"]').allTextContents(), ['ローカル Git を開く']);
    await page.keyboard.press('Escape');

    // Without writes, the branches are listed but cannot be chosen, and nothing creates one.
    await mount({...repository, writable: false});
    await page.getByRole('button', {name: 'ブランチ: main'}).click();
    assert.deepEqual(await menu.locator('[role^="menuitem"]').allTextContents(), ['jump', '✓main', 'sound', 'ローカル Git を開く']);
    assert.equal(await menu.locator('[role="menuitemradio"][aria-disabled="true"]').count(), 3);
    await menu.getByRole('menuitemradio', {name: 'sound'}).click({force: true});
    assert.deepEqual(await calls(), []);
    assert.equal(await menu.count(), 1);
});

test('the branch button speaks English', async t => {
    const {page, mount} = await open(t, 'en');
    await mount(repository);
    await page.getByRole('button', {name: 'Branch: main'}).click();
    assert.deepEqual(await page.getByRole('menu', {name: 'Branches'}).locator('[role^="menuitem"]').allTextContents(),
        ['jump', '✓main', 'sound', 'Create and switch to score', 'New Branch…', 'Open Local Git']);
    await page.getByRole('menuitemradio', {name: 'jump'}).click();
    await page.evaluate(() => finish({done: true}));
    const snackbar = page.locator('[data-git-snackbar]');
    await snackbar.getByText('Switched branches.').waitFor();
    assert.deepEqual(await snackbar.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label') ?? button.textContent)),
        ['Reload Project', 'Close']);
    await mount(noRepository);
    await page.getByRole('button', {name: 'Local Git'}).click();
    assert.deepEqual(await page.getByRole('menuitem').allTextContents(), ['Choose Repository…', 'Open Local Git']);
});

test('the branch button shares the panel\'s repository, switches as the panel does and follows other tools', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-entry-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', env: {...process.env,
        GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.invalid'}}).trim();
    git('init', '-q', '-b', 'main');
    await fs.writeFile(path.join(root, 'notes.txt'), 'main\n');
    git('add', '.');
    git('commit', '-qm', 'first');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    git('branch', 'jump');
    git('update-ref', 'refs/remotes/origin/score', 'HEAD');
    for (const panelFirst of [false, true]) {
        const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
        // Writes to a dropped directory need these, as in the Editor's browser tests.
        const args = ['--enable-experimental-web-platform-features'];
        if (process.platform === 'darwin') args.push('--single-process', '--no-zygote', '--disable-crash-reporter');
        const browser = await chromium.launch({args});
        try {
            const page = await browser.newPage({viewport: {width: 900, height: 700}});
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            page.on('console', message => {if (message.type() === 'error') errors.push(message.text());});
            await page.goto(server.url);
            await page.evaluate(options => mountEntry(options), {locale: 'en', writable: true, panelFirst});
            const cdp = await page.context().newCDPSession(page);
            for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
                type, x: 100, y: 100, data: {items: [], files: [root], dragOperationsMask: 1}});
            await page.waitForFunction(() => window.directoryReady);
            const panel = page.getByRole('dialog', {name: 'Local Git'});
            const menu = page.getByRole('menu', {name: 'Branches'});
            // Git is set up in the side panel: before a repository is chosen, the menu bar shows no Git button.
            const side = page.locator('#side');
            await side.getByRole('heading', {name: 'Set up Git'}).waitFor();
            assert.equal(await page.locator('#menu-bar').getByRole('button').count(), 0);
            // Without a GitHub connection, the setup offers the repository only.
            assert.equal(await side.getByRole('button', {name: 'Connection Mode…'}).count(), 0);
            // Choose Repository… in the side panel picks the repository and opens the panel on it.
            await side.getByRole('button', {name: 'Choose Repository…'}).click();
            await panel.getByText('Repository: ' + path.basename(root)).waitFor();
            assert.equal(await panel.getByText('Branch and Git status', {exact: true}).count(), 0);
            assert.equal(await panel.locator('[data-git-upstream]').count(), 0);
            await page.getByRole('button', {name: 'Branch: main', exact: true}).waitFor();
            const workflow = panel.getByRole('list', {name: 'Local Git views'});
            const changes = workflow.getByRole('button', {name: 'Commit', exact: true});
            const history = workflow.getByRole('button', {name: 'Create PR', exact: true});
            const sync = workflow.getByRole('button', {name: 'Send to GitHub', exact: true});
            const github = workflow.getByRole('button', {name: 'Merge', exact: true});
            const fileCount = (count) => changes.locator('.twgit-count').filter({hasText: new RegExp(`^${count}$`)});
            assert.deepEqual(await workflow.getByRole('button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))),
                ['Save files', 'Commit', 'Send to GitHub', 'Create PR', 'Merge']);
            assert.equal(await panel.getByRole('tablist').count(), 0);
            await workflow.getByRole('button', {name: 'Save files'}).press('Enter');
            await panel.getByRole('region', {name: 'Save files'}).getByText('No unsaved files.').waitFor();
            await changes.press('Space');
            for (const name of ['Refresh local status']) {
                await panel.getByRole('button', {name, exact: true}).locator('svg[aria-hidden="true"]').waitFor();
            }
            await fileCount(0).waitFor();
            const currentStep = workflow.locator('[aria-current="step"]');
            assert.equal(await changes.getAttribute('aria-expanded'), 'true');
            await page.evaluate(() => host.setDirty(true));
            await fs.writeFile(path.join(root, 'notes.txt'), `Updated ${panelFirst}\n`);
            await page.evaluate(() => host.setDirty(false));
            await panel.getByRole('button', {name: 'Refresh local status', exact: true}).click();
            await fileCount(1).and(changes.locator('[data-review-pending]')).waitFor();
            for (const step of [changes, sync, history, github]) await step.locator('svg[aria-hidden="true"]').waitFor();
            await currentStep.getByRole('button', {name: 'Commit', exact: true}).waitFor();
            const notes = panel.locator('[data-git-group="unstaged"]').filter({hasText: 'notes.txt'});
            await notes.locator('[data-git-file-kind="text"]').waitFor();
            await notes.locator('[data-git-status="unstaged"]').getByText('Unstaged').waitFor();
            await notes.click();
            const workingDiff = panel.locator('.twgit-diff .diff').getByText(`Updated ${panelFirst}`, {exact: true});
            await workingDiff.waitFor();
            assert.equal(await panel.getByRole('button', {name: 'Switch: jump'}).count(), 0);
            await sync.press('Enter');
            assert.equal(await sync.getAttribute('aria-expanded'), 'true');
            await panel.getByRole('region', {name: 'Send to GitHub'}).getByText('GitHub sync is unavailable in this Editor.').waitFor();
            await github.press('Enter');
            assert.equal(await github.getAttribute('aria-expanded'), 'true');
            await history.press('Space');
            assert.equal(await history.getAttribute('aria-expanded'), 'true');
            await panel.locator('.twgit-graph-commit').filter({hasText: 'first'}).click();
            const committedNotes = panel.locator('[data-git-group="commit"]').filter({hasText: 'notes.txt'});
            await committedNotes.locator('[data-git-status="commit"]').getByText('Committed').waitFor();
            await committedNotes.click();
            await panel.locator('.twgit-diff .diff').getByText('main', {exact: true}).waitFor();
            await fileCount(1).waitFor();
            await changes.click();
            await workingDiff.waitFor();
            await history.click();
            await panel.locator('.twgit-diff .diff').getByText('main', {exact: true}).waitFor();
            await changes.click();
            await panel.getByRole('checkbox', {name: 'Include in commit: notes.txt'}).check();
            await panel.getByLabel('Commit message').fill('Record the saved notes');
            await panel.getByRole('button', {name: 'Run commit', exact: true}).click();
            await panel.getByText('Added commit “Record the saved notes” to the history.', {exact: true}).waitFor();
            await fileCount(0).waitFor();
            assert.equal(git('log', '-1', '--format=%s'), 'Record the saved notes');
            await history.click();
            await panel.locator(`[data-oid="${git('rev-parse', 'HEAD')}"]`).waitFor();
            // A switch from the panel moves the button.
            await panel.getByRole('button', {name: 'Switch: jump'}).click();
            await page.getByRole('button', {name: 'Branch: jump', exact: true}).waitFor();
            await expect(panel.getByRole('group', {name: 'Branch', exact: true}).locator('code')).toHaveText('jump');
            assert.equal(git('branch', '--show-current'), 'jump');
            // With the panel in view too, the button lists a branch another tool creates without switching to it.
            git('branch', 'beside-panel');
            // The open dialog covers the menu bar, so the button is pressed without the pointer.
            const button = page.locator('#menu-bar .twgit-branch-button');
            const branches = page.locator('#menu-bar').getByRole('menuitemradio', {includeHidden: true});
            await expect(async () => {
                await button.dispatchEvent('click');
                const names = await branches.allTextContents();
                await button.dispatchEvent('click');
                assert.ok(names.some(name => name.includes('beside-panel')), names.join());
            }).toPass({timeout: 10_000});
            git('branch', '-q', '-D', 'beside-panel');
            await panel.getByRole('button', {name: 'Close', exact: true}).click();
            await panel.waitFor({state: 'detached'});
            // An explorer action asked while the panel is reading, as right after a folder opens, waits instead of being refused.
            await fs.writeFile(path.join(root, 'extra.txt'), 'extra\n');
            const unfollow = await page.evaluateHandle(() => followExplorer());
            await page.waitForFunction(() => window.explorerGit);
            for (const [kind, staged] of [['stage', 'extra.txt'], ['unstage', '']]) {
                const result = await page.evaluate(async kind => {
                    const reading = explorerGit.refresh();
                    const changed = await explorerGit.change(kind, {path: 'extra.txt', kind: 'file'}, () => true);
                    await reading;
                    return changed;
                }, kind);
                assert.deepEqual(result, {done: true});
                assert.equal(git('diff', '--cached', '--name-only'), staged);
            }
            await fs.rm(path.join(root, 'extra.txt'));
            await unfollow.evaluate(stop => stop());
            // With the panel closed, the button follows branches another tool creates and switches to.
            git('branch', 'from-cli');
            git('switch', '-q', 'from-cli');
            await page.getByRole('button', {name: 'Branch: from-cli', exact: true}).waitFor({timeout: 10_000});
            // A switch from the button goes through the panel's checks: unsaved edits refuse it, and a snackbar tells why.
            const snackbar = page.locator('[data-git-snackbar]');
            await page.evaluate(() => {host.dirty = true;});
            await page.getByRole('button', {name: 'Branch: from-cli', exact: true}).click();
            await menu.getByRole('menuitemradio', {name: 'main', exact: true}).click();
            await snackbar.getByRole('alert').getByText('Stop the project, and save or record (or undo) every change, before switching branches.').waitFor();
            assert.equal(git('branch', '--show-current'), 'from-cli');
            assert.equal(await panel.count(), 0);
            // Its action opens the panel, which shows the same reason.
            await snackbar.getByRole('button', {name: 'Open Local Git'}).click();
            await panel.getByText('Stop the project, and save or record (or undo) every change, before switching branches.').waitFor();
            await panel.getByRole('button', {name: 'Close', exact: true}).click();
            await page.evaluate(() => {host.dirty = false;});
            await page.getByRole('button', {name: 'Branch: from-cli', exact: true}).click();
            await menu.getByRole('menuitemradio', {name: 'main', exact: true}).click();
            await snackbar.getByRole('status').getByText('Switched branches.').waitFor();
            await page.getByRole('button', {name: 'Branch: main', exact: true}).waitFor();
            assert.equal(git('branch', '--show-current'), 'main');
            assert.equal(await panel.count(), 0);
            // No project folder is selected, so there is nothing to reload.
            assert.equal(await snackbar.getByRole('button', {name: 'Reload Project'}).count(), 0);
            // Create and switch to an origin branch.
            await page.getByRole('button', {name: 'Branch: main', exact: true}).click();
            await menu.getByRole('menuitem', {name: 'Create and switch to score'}).click();
            await page.getByRole('button', {name: 'Branch: score', exact: true}).waitFor();
            assert.equal(git('branch', '--show-current'), 'score');
            await snackbar.getByRole('button', {name: 'Close'}).click();
            git('switch', '-q', 'main');
            // Delete a merged branch from the menu, and put it back with Undo; Git CLI sees both.
            await page.getByRole('button', {name: 'Branch: main', exact: true}).click();
            await menu.getByRole('menuitem', {name: 'Delete Branch…'}).click();
            await page.getByRole('menu', {name: 'Delete Branch'}).getByRole('menuitem', {name: 'Delete score…'}).click();
            const confirm = page.getByRole('dialog', {name: 'Delete Branch', exact: true});
            await confirm.getByText('Its commits are all on main, origin/score.', {exact: false}).waitFor();
            await confirm.getByRole('button', {name: 'Cancel'}).click();
            await confirm.waitFor({state: 'detached'});
            assert.equal(git('branch', '--list', 'score'), 'score');
            // The history's actions reach the same deletion. This branch has a commit of its own.
            const lone = git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'only here');
            git('branch', 'lone', lone);
            await side.locator(`[data-oid="${lone}"]`).waitFor();
            await side.getByRole('button', {name: 'Actions: only here'}).click();
            await side.getByRole('menuitem', {name: 'Delete lone…'}).click();
            const warning = page.getByRole('dialog', {name: 'Delete a Branch with Unmerged Commits'});
            await warning.getByText(`commits that are not on main: 1. The latest is “only here” (${lone.slice(0, 8)})`, {exact: false}).waitFor();
            await warning.getByRole('button', {name: 'Delete Anyway'}).click();
            await snackbar.getByRole('status').getByText(`Deleted lone (it was at ${lone.slice(0, 8)}).`).waitFor();
            assert.equal(git('branch', '--list', 'lone'), '');
            await side.locator(`[data-oid="${lone}"]`).waitFor({state: 'detached'});
            await snackbar.getByRole('button', {name: 'Undo'}).click();
            await snackbar.getByRole('status').getByText('Restored the branch.').waitFor();
            assert.equal(git('rev-parse', 'lone'), lone);
            await side.locator(`[data-oid="${lone}"]`).waitFor();
            // Rename the current branch with an unsaved edit in the Editor and a change in the folder; origin/main was fetched.
            git('update-ref', 'refs/remotes/origin/main', 'HEAD');
            await page.evaluate(() => {host.dirty = true;});
            await fs.writeFile(path.join(root, 'notes.txt'), 'being edited\n');
            await page.getByRole('button', {name: 'Branch: main', exact: true}).click();
            await menu.getByRole('menuitem', {name: 'Rename Branch…'}).click();
            const naming = page.getByRole('dialog', {name: 'Rename Branch', exact: true});
            const field = naming.getByRole('textbox', {name: 'New name for main'});
            const apply = naming.getByRole('button', {name: 'Rename', exact: true});
            assert.equal(await field.inputValue(), 'main');
            assert.equal(await field.evaluate(input => document.activeElement === input && input.selectionEnd - input.selectionStart), 4);
            assert.equal(await apply.isDisabled(), true);
            await naming.getByText('main stays on GitHub, and the next push makes a new branch there with the new name.', {exact: false}).waitFor();
            for (const [name, reason] of [['jump', 'A branch with this name already exists.'], ['Jump', 'only in upper and lower case'],
                ['jump/two', 'clashes with an existing branch'], ['two words', 'Git cannot use this name']]) {
                await field.fill(name);
                await naming.getByRole('status').getByText(reason, {exact: false}).waitFor();
                assert.equal(await apply.isDisabled(), true);
                await field.press('Enter');
                assert.equal(await naming.count(), 1);
            }
            if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-rename-refused.png')});
            await field.fill('walking-cat');
            assert.equal(await naming.getByRole('status').textContent(), '');
            if (screenshots) await page.screenshot({path: path.join(screenshots, 'branch-rename.png')});
            await field.press('Enter');
            await snackbar.getByRole('status').getByText('Renamed main to walking-cat.').waitFor();
            await page.getByRole('button', {name: 'Branch: walking-cat', exact: true}).waitFor();
            assert.equal(git('branch', '--show-current'), 'walking-cat');
            assert.equal(git('branch', '--list', 'main'), '');
            assert.equal(git('status', '--porcelain'), 'M notes.txt');
            await snackbar.getByRole('button', {name: 'Undo'}).click();
            await snackbar.getByRole('status').getByText('The branch is main again.').waitFor();
            await page.getByRole('button', {name: 'Branch: main', exact: true}).waitFor();
            assert.equal(git('branch', '--show-current'), 'main');
            // The history renames another branch; Cancel renames nothing and tells nothing.
            await side.getByRole('button', {name: 'Actions: only here'}).click();
            await side.getByRole('menuitem', {name: 'Rename lone…'}).click();
            await naming.getByRole('textbox').fill('alone');
            await naming.getByRole('button', {name: 'Cancel'}).click();
            await naming.waitFor({state: 'detached'});
            assert.equal(git('rev-parse', 'lone'), lone);
            await side.getByRole('button', {name: 'Actions: only here'}).click();
            await side.getByRole('menuitem', {name: 'Rename lone…'}).click();
            await naming.getByRole('textbox').fill('alone');
            await apply.click();
            await snackbar.getByRole('status').getByText('Renamed lone to alone.').waitFor();
            assert.equal(git('rev-parse', 'alone'), lone);
            await page.evaluate(() => {host.dirty = false;});
            git('checkout', '-q', '--', 'notes.txt');
            git('update-ref', '-d', 'refs/remotes/origin/main');
            git('branch', '-q', '-D', 'score', 'alone', 'from-cli');
            // Disposing the panel removes the button.
            await page.evaluate(() => panel.dispose());
            await page.locator('.twgit-branch-button').waitFor({state: 'detached'});
            assert.deepEqual(errors, []);
        } finally {
            await browser.close();
            await server.close();
        }
    }
});

test('the side panel sets up Git with a GitHub connection, and the menu bar shows Git only after that', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-setup-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    execFileSync('git', ['init', '-q', '-b', 'main'], {cwd: root});
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    const args = ['--enable-experimental-web-platform-features'];
    if (process.platform === 'darwin') args.push('--single-process', '--no-zygote', '--disable-crash-reporter');
    const browser = await chromium.launch({args});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale: 'ja', writable: true, panelFirst: true, connection: true});
    const cdp = await page.context().newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
        type, x: 100, y: 100, data: {items: [], files: [root], dragOperationsMask: 1}});
    await page.waitForFunction(() => window.directoryReady);
    const side = page.locator('#side');
    await side.getByRole('heading', {name: 'Git の設定'}).waitFor();
    assert.equal(await page.locator('#menu-bar').getByRole('button').count(), 0);
    // The connection mode comes first, in the side panel instead of a menu.
    await side.getByRole('button', {name: '接続方式…'}).click();
    const preferences = page.getByRole('dialog', {name: 'GitHub 接続設定'});
    await preferences.getByRole('combobox', {name: '既定の接続方式'}).waitFor();
    await preferences.getByRole('button', {name: '閉じる'}).click();
    await side.getByRole('button', {name: 'リポジトリを選択…'}).click();
    // Once a repository is chosen, the menu bar shows Git and the side panel connects to GitHub.
    await page.locator('#menu-bar').getByRole('button').first().waitFor();
    await page.keyboard.press('Escape');
    const connection = side.getByRole('button', {name: 'GitHub に接続…', exact: true});
    for (const [state, label, color] of [
        ['disconnected', '未接続', 'rgb(197, 42, 50)'],
        ['connected', '接続済み', 'rgb(22, 133, 59)'],
        ['connecting', 'GitHub の認証待ち', 'rgb(194, 138, 0)'],
        ['reauth-required', '再認証が必要', 'rgb(193, 93, 0)']
    ]) {
        await page.evaluate(state => host.setConnectionStatus(state), state);
        await expect(connection).toHaveAttribute('title', label);
        const icon = connection.locator('.twgit-connection-icon');
        assert.equal(await icon.getAttribute('aria-hidden'), 'true');
        assert.ok((await icon.locator('svg path').getAttribute('d')).startsWith('M12 2a10 10'));
        const badge = icon.locator('[data-git-connection-state]');
        assert.equal(await badge.getAttribute('data-git-connection-state'), state);
        assert.equal(await badge.evaluate(el => getComputedStyle(el).backgroundColor), color);
        const iconBounds = await icon.boundingBox();
        const badgeBounds = await badge.boundingBox();
        assert.ok(badgeBounds.x >= iconBounds.x + iconBounds.width / 2);
        assert.ok(badgeBounds.y < iconBounds.y + iconBounds.height / 2);
        if (screenshots) {
            await fs.mkdir(screenshots, {recursive: true});
            await connection.screenshot({path: path.join(screenshots, `connection-badge-${state}.png`)});
        }
    }
    await page.evaluate(() => host.setConnectionStatus('disconnected'));
    await connection.click();
    await page.getByRole('dialog', {name: 'リポジトリの GitHub 接続'}).waitFor();
});

test('a host with folder commands binds the opened folder\'s repository, and clears it for a folder without Git', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-folder-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    execFileSync('git', ['init', '-q', '-b', 'main'], {cwd: root});
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    const args = ['--enable-experimental-web-platform-features'];
    if (process.platform === 'darwin') args.push('--single-process', '--no-zygote', '--disable-crash-reporter');
    const browser = await chromium.launch({args});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'error') errors.push(message.text());});
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale: 'en', writable: true, connection: true, folders: true});
    const cdp = await page.context().newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
        type, x: 100, y: 100, data: {items: [], files: [root], dragOperationsMask: 1}});
    await page.waitForFunction(() => window.directoryReady);
    const side = page.locator('#side');
    const note = side.getByText('The open folder is not a Git repository.');
    // The setup opens folders with the host's commands instead of choosing a repository.
    await side.getByRole('heading', {name: 'Set up Git'}).waitFor();
    await side.getByText('Open the folder of a project kept in Git.').waitFor();
    assert.equal(await side.getByRole('button', {name: 'Choose Repository…'}).count(), 0);
    assert.equal(await side.getByRole('button', {name: 'Connection Mode…'}).count(), 1);
    assert.equal(await note.count(), 0);
    await side.getByRole('button', {name: 'Open Folder Saved in This Browser…'}).click();
    assert.equal(await page.evaluate(() => host.browserFolder), 1);
    // Opening the folder binds the panel to its repository: the menu bar shows Git and the side panel connects to GitHub.
    await side.getByRole('button', {name: 'Open Folder…'}).click();
    await page.locator('#menu-bar').getByRole('button').first().waitFor();
    await side.getByRole('button', {name: 'Connect to GitHub…'}).waitFor();
    // A folder without Git unbinds it, and the setup tells why.
    await page.evaluate(() => panel.clearRepository());
    await note.waitFor();
    assert.equal(await page.locator('#menu-bar').getByRole('button').count(), 0);
    assert.equal(await side.getByRole('button', {name: 'Open Folder…'}).count(), 1);
    assert.equal(await side.getByRole('button', {name: 'Connect to GitHub…'}).count(), 0);
    assert.deepEqual(errors, []);
});

test('reloading the project after a branch switch keeps the repository, though the folder closes while it loads', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-reopen-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', env: {...process.env,
        GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.invalid'}}).trim();
    git('init', '-q', '-b', 'main');
    // The project is at the root of the repository.
    await fs.writeFile(path.join(root, 'project.source.json'), '{}\n');
    git('add', '.');
    git('commit', '-qm', 'first');
    git('branch', 'jump');
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    const args = ['--enable-experimental-web-platform-features'];
    if (process.platform === 'darwin') args.push('--single-process', '--no-zygote', '--disable-crash-reporter');
    const browser = await chromium.launch({args});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'error') errors.push(message.text());});
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale: 'en', writable: true, folders: true, reopens: true});
    // The GitHub items stand in their own File menu section, so a divider sets them apart from the folder commands.
    assert.deepEqual(await page.locator('#file-menu > section[data-menu-section] [data-menu-item]').allInnerTexts(),
        ['Releases…', 'Open GitHub pages…']);
    const cdp = await page.context().newCDPSession(page);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', {
        type, x: 100, y: 100, data: {items: [], files: [root], dragOperationsMask: 1}});
    await page.waitForFunction(() => window.directoryReady);
    await page.locator('#side').getByRole('button', {name: 'Open Folder…'}).click();
    await page.getByRole('button', {name: 'Branch: main', exact: true}).click();
    await page.getByRole('menu', {name: 'Branches'}).getByRole('menuitemradio', {name: 'jump'}).click();
    await page.getByRole('button', {name: 'Reload Project', exact: true}).click();
    await page.waitForFunction(() => host.reopened === 1);
    // The panel opened the project itself, so the folder closing on the way does not unbind its repository.
    await page.getByRole('button', {name: 'Branch: jump', exact: true}).waitFor();
    assert.equal(git('branch', '--show-current'), 'jump');
    await page.getByRole('button', {name: 'Branch: jump', exact: true}).click();
    await page.getByRole('menu', {name: 'Branches'}).getByRole('menuitem', {name: 'Open Local Git'}).click();
    await page.getByRole('dialog', {name: 'Local Git'}).getByText('Repository: ' + path.basename(root)).waitFor();
    assert.deepEqual(errors, []);
});

test('without device folders (Safari, Firefox), the setup shows Open Folder as unavailable and keeps the browser folders', async t => {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./branch-entry-page.js', import.meta.url))});
    const browser = await chromium.launch();
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.url);
    await page.evaluate(options => mountEntry(options), {locale: 'ja', writable: true, folders: true, deviceFolders: false});
    const side = page.locator('#side');
    await side.getByRole('heading', {name: 'Git の設定'}).waitFor();
    const open = side.getByRole('button', {name: 'フォルダを開く…', exact: true});
    assert.equal(await open.isDisabled(), true);
    await side.getByText('このブラウザーでは端末のフォルダを開けません。Chrome か Edge を使うか、ブラウザーに保存したフォルダを開いてください。').waitFor();
    await side.getByRole('button', {name: 'ブラウザーに保存したフォルダを開く…'}).click();
    assert.equal(await page.evaluate(() => host.browserFolder), 1);
    assert.deepEqual(errors, []);
});


test('unified account settings replace both legacy connection entry points when the host supplies them', async t => {
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'twgit-unified-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
    execFileSync('git',['init','-q','-b','main'],{cwd:root});
    const server=await serveEditorRuntime({script:fileURLToPath(new URL('./branch-entry-page.js',import.meta.url))});
    const browser=await chromium.launch({headless:true,args:['--enable-experimental-web-platform-features']});
    t.after(async()=>{await browser.close();await server.close();});
    const page=await browser.newPage({viewport:{width:900,height:700}});await page.goto(server.url);
    await page.evaluate(options=>mountEntry(options),{locale:'ja',writable:true,panelFirst:true,connection:true,unified:true});
    const cdp=await page.context().newCDPSession(page);
    for(const type of ['dragEnter','dragOver','drop'])await cdp.send('Input.dispatchDragEvent',{type,x:100,y:100,data:{items:[],files:[root],dragOperationsMask:1}});
    await page.waitForFunction(()=>window.directoryReady);
    const side=page.locator('#side');await side.getByRole('button',{name:'接続方式…',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>host.accountSettings),['ja']);assert.equal(await page.getByRole('dialog').count(),0);
    await side.getByRole('button',{name:'リポジトリを選択…',exact:true}).click();
    await page.locator('#menu-bar').getByRole('button').first().waitFor();await page.keyboard.press('Escape');
    await side.getByRole('button',{name:'GitHub に接続…',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>host.accountSettings),['ja','ja']);assert.equal(await page.getByRole('dialog').count(),0);
});

test('a repository with no commit yet says so instead of opening an empty menu', async t => {
    const {page, mount} = await open(t, 'ja');
    await mount({...repository, branch: 'main', head: null, branches: [], remoteBranches: [], tabbed: true});
    await page.getByRole('button', {name: /ブランチ: main/}).click();
    const menu = page.getByRole('menu', {name: 'ブランチ'});
    await menu.waitFor();
    const items = menu.locator('[role^="menuitem"]');
    assert.deepEqual(await items.allTextContents(), ['コミットはまだありません']);
    assert.equal(await items.first().getAttribute('aria-disabled'), 'true');
});
