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
    await expect(list.getByRole('checkbox')).toHaveCount(0);
    await expect(list.locator('[data-git-status="commit"]').first()).toBeVisible();
    await expect(list.locator('[data-commit-selection]')).toHaveCount(0);
});
