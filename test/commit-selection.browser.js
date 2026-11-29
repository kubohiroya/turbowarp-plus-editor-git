import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function open(t, options) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./commit-selection-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(server.url);
    await page.evaluate(options => mountCommitSelection(options), options);
    return {page, panel: page.getByRole('dialog', {name: options.locale === 'ja' ? 'ローカル Git' : 'Local Git'})};
}

test('shows the host repository title, refreshes renamed titles and reuses its artwork for the tab', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'ブラウザーに保存した作品'});
    const identity = panel.locator('.twgit-context-item').filter({hasText: 'リポジトリ:'});
    await expect(identity.locator('strong')).toHaveText('ブラウザーに保存した作品');
    const {rootName} = await page.evaluate(() => inspectCommitSelection());
    await expect(identity).not.toContainText(rootName);
    const icon = await page.evaluate(() => gitTabIcon);
    const path = await identity.locator(':scope > svg path').getAttribute('d');
    assert.ok(decodeURIComponent(icon).includes(`d="${path}"`));
    await page.evaluate(() => setRepositoryDisplayName('名前を変更した作品'));
    await panel.getByRole('button', {name: 'ローカル状態を更新', exact: true}).click();
    await expect(identity.locator('strong')).toHaveText('名前を変更した作品');
});

test('selects project elements from the left, synchronizes shared files and commits only the checked files', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const code = panel.locator('[data-git-element="code"]').locator('..');
    const settings = panel.locator('[data-git-element="settings"]').locator('..');
    const costume = panel.locator('[data-git-element="costumes"]').locator('..');
    await expect(panel.getByRole('heading', {name: 'コミットするファイルの選択', exact: true})).toBeVisible();
    const groups = panel.locator('.twgit-selection-section');
    await expect(groups.locator(':scope > summary')).toHaveText(['ステージとスプライト', 'その他のファイル']);
    await groups.first().locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(code.locator('button')).toBeHidden();
    await page.keyboard.press('Space');
    await expect(code.locator('button')).toBeVisible();
    await code.locator('button').click();
    const actions = panel.getByRole('group', {name: '次のコミットに入れる変更', exact: true});
    const include = actions.getByRole('button', {name: 'コミットに含める', exact: true});
    await expect(include).toHaveClass('twgit-primary');
    await expect(include.locator('[aria-hidden="true"]')).toHaveText('☑️');
    const diffBounds = await panel.locator('.twgit-diff-content').boundingBox();
    const actionBounds = await actions.boundingBox();
    const buttonBounds = await include.boundingBox();
    assert.ok(actionBounds.y >= diffBounds.y + diffBounds.height);
    assert.ok(actionBounds.y - diffBounds.y - diffBounds.height < 16, 'actions follow the diff content');
    assert.ok(Math.abs(buttonBounds.x + buttonBounds.width - actionBounds.x - actionBounds.width) < 2);
    await include.click();
    const exclude = actions.getByRole('button', {name: 'コミットから外す', exact: true});
    await expect(exclude).toHaveClass('twgit-primary');
    await expect(exclude.locator('[aria-hidden="true"]')).toHaveText('■');
    await expect(code.getByRole('checkbox')).toBeChecked();
    await exclude.click();
    await expect(code.getByRole('checkbox')).not.toBeChecked();
    await expect(code).toContainText('Git のインデックスに未追加');
    await code.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(code.getByRole('checkbox')).toBeChecked();
    await expect(settings.getByRole('checkbox')).toBeChecked();
    await expect(code).toContainText('コミットに含める');
    await expect(code.locator('[data-git-status="unstaged"]')).toHaveCount(0);
    await expect(costume.getByRole('checkbox')).toHaveAttribute('aria-checked', 'mixed');
    await expect(costume).toContainText('一部をコミットに含める');
    await expect(panel.getByRole('status').filter({hasText: '選択したファイル 1 件'})).toBeVisible();
    await panel.getByText('ファイル単位の一覧', {exact: true}).click();
    const projectFile = panel.getByRole('checkbox', {name: 'コミットに含める: project.source.json', exact: true});
    await expect(projectFile).toBeChecked();
    await projectFile.uncheck();
    await expect(code.getByRole('checkbox')).not.toBeChecked();
    await expect(settings.getByRole('checkbox')).not.toBeChecked();
    await expect(code).toContainText('Git のインデックスに未追加');
    await expect(costume.getByRole('checkbox')).not.toBeChecked();
    await costume.getByRole('checkbox').check();
    await expect(code.getByRole('checkbox')).toBeChecked();
    await expect(settings.getByRole('checkbox')).toBeChecked();
    await expect(costume.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
    await expect(costume).toContainText('コミットに含める');
    const notes = panel.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true});
    await notes.check();
    await expect(notes.locator('..')).toContainText('コミットに含める');
    await notes.uncheck();
    const unchanged = await page.evaluate(() => inspectCommitSelection());
    assert.deepEqual(unchanged.index, unchanged.initialIndex, 'checkboxes must not rewrite the Git index');
    assert.equal(unchanged.head, unchanged.initialHead, 'selection must not create a commit');
    await panel.getByLabel('コミットメッセージ').fill('Select the project and its new costume');
    const execute = panel.getByRole('button', {name: 'コミットの実行', exact: true});
    await expect(execute).toBeEnabled();
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/commit-selection-ja.png'});
    }
    await execute.click();
    await expect(panel.getByText('変更をローカルにコミットしました。', {exact: true})).toBeVisible();
    const committed = await page.evaluate(() => inspectCommitSelection());
    assert.notEqual(committed.head, committed.initialHead);
    assert.deepEqual(committed.committedPaths, ['assets/new.svg', 'project.source.json']);
    assert.deepEqual(committed.changes, ['notes.txt']);
    await expect(notes).not.toBeChecked();
    await expect(execute).toBeDisabled();
});

test('omits commit selection and execution for a read-only host', async t => {
    const {panel} = await open(t, {locale: 'en', writable: false});
    await panel.getByRole('list', {name: 'Local Git views'}).getByRole('button', {name: 'Commit', exact: true}).click();
    await expect(panel.locator('[data-git-element="code"]')).toBeVisible();
    await expect(panel.getByRole('checkbox')).toHaveCount(0);
    await expect(panel.getByRole('button', {name: 'Run commit', exact: true})).toHaveCount(0);
});

test('runs a commit in English and keeps its history comparison free of selection checkboxes', async t => {
    const {page, panel} = await open(t, {locale: 'en'});
    const workflow = panel.getByRole('list', {name: 'Local Git views'});
    await workflow.getByRole('button', {name: 'Commit', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('Commit message').fill('Record the code');
    await panel.getByRole('button', {name: 'Run commit', exact: true}).click();
    await expect(panel.getByText('Recorded the changes (commit).', {exact: true})).toBeVisible();
    const {head} = await page.evaluate(() => inspectCommitSelection());
    await workflow.getByRole('button', {name: 'Create PR', exact: true}).click();
    await panel.locator(`[data-oid="${head}"]`).first().click();
    const list = panel.locator('.twgit-element-list');
    await expect(list.locator('[data-git-element="code"]')).toBeVisible();
    const record = list.locator('xpath=ancestor::*[contains(@class, "twgit-graph-record")][1]');
    await expect(record.getByRole('region', {name: 'Commit log', exact: true})).toContainText('Record the code');
    await expect(list.getByRole('checkbox')).toHaveCount(0);
    await expect(list.locator('[data-git-status="commit"]').first()).toBeVisible();
    await expect(list.locator('[data-commit-selection]')).toHaveCount(0);
});


test('GitHub synchronization is a separate step between committing and creating a pull request', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: '接続確認用の作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await expect(workflow.getByRole('button')).toHaveText(['ファイルの保存0', 'コミット3', 'GitHubと同期', 'PRを作成', 'マージ']);
    const steps = await workflow.getByRole('button').all();
    const first = await steps[0].boundingBox();
    for (const step of steps) assert.equal((await step.boundingBox()).y, first.y);
    await workflow.getByRole('button', {name: 'GitHubと同期', exact: true}).click();
    const region = panel.getByRole('region', {name: 'GitHubと同期', exact: true});
    await expect(region.getByRole('group', {name: 'GitHub と同期', exact: true})).toBeVisible();
    await expect(region.getByRole('button')).toHaveCount(3);
    for (const operation of ['fetch', 'pull', 'push'])
        await expect(region.getByRole('button', {name: new RegExp('（' + operation + '）')})).toBeEnabled();
    await expect(region).toContainText('main');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/sync-step-ja.png'});
    }
    for (const name of ['PRを作成', 'マージ']) {
        await workflow.getByRole('button', {name, exact: true}).click();
        await expect(panel.locator('.twgit-sync')).toHaveCount(0);
    }
});


test('PR commit accordions preserve full logs and keep expansion separate from selection', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'ログ表示の検証作品'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を変更\n\n10歩から20歩へ変更。\n緑の旗で確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.getByText('変更をローカルにコミットしました。', {exact: true})).toBeVisible();
    await page.evaluate(() => openPullRequestLog());
    await page.setViewportSize({width: 760, height: 720});
    const selection = page.getByRole('region', {name: 'PRに含めるコミット', exact: true});
    const checkbox = selection.getByRole('checkbox', {name: '歩数を変更 をPRに含める', exact: true});
    const summary = selection.locator('.twgit-commit-accordion > summary');
    await expect(checkbox).not.toBeChecked();
    await expect(summary).toContainText('歩数を変更');
    await expect(selection.locator('.twgit-commit-message')).toBeHidden();
    await summary.focus();await page.keyboard.press('Enter');
    await expect(selection.locator('.twgit-commit-message')).toHaveText('歩数を変更\n\n10歩から20歩へ変更。\n緑の旗で確認する。');
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await summary.click();await expect(selection.locator('.twgit-commit-message')).toBeHidden();
    await expect(checkbox).toBeChecked();
    await summary.click();
    await selection.getByLabel('PRのタイトル', {exact: true}).fill('歩数の更新');
    await expect(selection.getByRole('button', {name: 'PRの内容を確認', exact: true})).toBeEnabled();
    assert.equal((await page.evaluate(() => publicationCalls)).filter(call => call[0] !== 'read-refs').length, 0);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await selection.locator('.twgit-pr-commit').screenshot({path: process.env.TWGIT_SCREENSHOTS + '/pr-commit-log.png'});
    }
});

test('remote commit logs preserve literal message text and tolerate an unknown date', async t => {
    const {page} = await open(t, {locale: 'ja'});
    await page.evaluate(() => openRemoteCommitLog());
    const summary = page.locator('.twgit-commit-accordion > summary');
    await expect(summary).toContainText('Remote subject');
    await summary.focus();await page.keyboard.press('Space');
    await expect(page.getByRole('region', {name: 'コミットログ', exact: true})).toContainText('remote author');
    await expect(page.locator('.twgit-commit-message')).toContainText('<script>window.unexpected = true</script>');
    assert.equal(await page.evaluate(() => window.unexpected), undefined);
    await expect(page.locator('.twgit-commit-log time')).toHaveCount(0);
});
