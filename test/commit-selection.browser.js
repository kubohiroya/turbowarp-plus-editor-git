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
    // Most tests here read the timeline; it starts folded, as one of them checks.
    if (options.timeline !== false) await page.evaluate(() => localStorage.setItem('turbowarp-plus-git:timeline-open', '1'));
    await page.evaluate(options => mountCommitSelection(options), options);
    return {page, panel: page.getByRole('dialog', {name: options.locale === 'ja' ? 'ローカル Git' : 'Local Git'})};
}

test('host refresh preserves a commit snackbar until its own dismissal timeout', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await page.clock.install();
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('更新通知を保持');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    const snack = panel.locator('[data-git-snackbar]');
    await expect(snack.getByRole('status')).toHaveText('コミット「更新通知を保持」を履歴に追加しました。');
    await page.evaluate(() => refreshCommitSelection());
    await expect(snack.getByRole('status')).toHaveText('コミット「更新通知を保持」を履歴に追加しました。');
    await page.clock.runFor(5000); await expect(snack).toBeVisible();
    await page.clock.runFor(1100); await expect(snack).toHaveCount(0);
});

test('the last commit is corrected in place, by its message or with a chosen file', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const message = panel.getByLabel('コミットメッセージ');
    const mode = panel.getByRole('button', {name: 'コミットの方法を選ぶ'});
    const choose = async name => {
        await mode.click();
        await panel.getByRole('menuitemradio', {name, exact: true}).click();
        await expect(panel.getByRole('menu')).toHaveCount(0);
    };
    // The menu opens on the way in use and moves with the arrow keys; Escape gives the focus back.
    await mode.press('ArrowDown');
    await expect(panel.getByRole('menuitemradio', {name: 'コミットの実行', exact: true})).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(panel.getByRole('menuitemradio', {name: 'コミットの実行（Amend）', exact: true})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(mode).toBeFocused();
    await expect(panel.getByRole('menu')).toHaveCount(0);
    const run = panel.getByRole('button', {name: 'コミットの実行（Amend）', exact: true});
    const plain = panel.getByRole('button', {name: 'コミットの実行', exact: true});
    const status = panel.locator('[data-git-snackbar]').getByRole('status');
    // It is not known whether the commit is on GitHub, so it is not corrected.
    await message.fill('書きかけ');
    await choose('コミットの実行（Amend）');
    await expect(panel.getByRole('alert')).toContainText('GitHub にあるかを確認できていません');
    await expect(plain).toBeVisible();
    await expect(message).toHaveValue('書きかけ');
    await page.evaluate(() => forgetOrigin());
    // Ticking brings the last message; unticking brings back the draft.
    const before = await page.evaluate(() => readLastCommits());
    await choose('コミットの実行（Amend）');
    await expect(run).toBeVisible();
    await expect(message).toHaveValue(before[0].message.trim());
    await expect(run).toBeDisabled();
    await choose('コミットの実行');
    await expect(message).toHaveValue('書きかけ');
    await choose('コミットの実行（Amend）');
    await expect(run).toBeVisible();
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/amend-ja.png'});
    await message.fill('直したメッセージ');
    await run.click();
    await expect(status).toHaveText('直前のコミットを「直したメッセージ」に修正しました。');
    await expect(plain).toBeVisible();
    await expect(message).toHaveValue('書きかけ');
    const renamed = await page.evaluate(() => readLastCommits());
    assert.equal(renamed.length, before.length);
    assert.equal(renamed[0].message, '直したメッセージ\n');
    assert.equal(renamed[0].tree, before[0].tree);
    // A chosen file is added with the message unchanged; the others stay as uncommitted changes.
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await choose('コミットの実行（Amend）');
    await expect(run).toBeVisible();
    await run.click();
    await expect(status).toHaveText('直前のコミットを「直したメッセージ」に修正しました。');
    const added = await page.evaluate(() => readLastCommits());
    assert.equal(added.length, before.length);
    assert.notEqual(added[0].tree, before[0].tree);
    await expect(panel.locator('[data-git-group]').filter({hasText: 'notes.txt'})).toHaveCount(1);
});

test('discards ordinary files after asking, deletes new ones after asking again, and keeps project files listed with them', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await page.evaluate(() => writeFixtureFile('memo.txt', 'memo\n'));
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const bulk = panel.getByRole('button', {name: /^選んだ変更を破棄/u});
    await expect(bulk).toBeHidden();
    await panel.locator('.twgit-discard-selected > summary').click();
    await expect(bulk).toBeDisabled();
    // A file of the project shows the button, why it cannot be used, and what to do instead.
    const code = panel.locator('[data-git-element="code"]');
    await panel.getByText('ファイル単位の一覧', {exact: true}).click();
    await panel.locator('.twgit-file-list').getByRole('button', {name: /^project\.source\.json/u}).click();
    const single = panel.getByRole('group', {name: '次のコミットに入れる変更', exact: true});
    await single.locator('summary', {hasText: '変更の取り消し'}).click();
    await expect(single.getByRole('button', {name: '変更を破棄…'})).toBeDisabled();
    await expect(single).toContainText('項目ごとに破棄するか、作品全体を直前のコミットに戻してください');
    await code.locator('..').getByRole('checkbox').check();
    await expect(bulk).toBeDisabled();
    await expect(bulk).toHaveAccessibleDescription(/ファイル単位では破棄できません/u);
    await panel.getByRole('checkbox', {name: /notes\.txt/u}).check();
    await panel.getByRole('checkbox', {name: /memo\.txt/u}).check();
    await expect(bulk).toBeEnabled();
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/discard-panel-ja.png'});
    await bulk.click();
    const first = page.getByRole('dialog', {name: '変更を破棄', exact: true});
    await expect(first).toContainText('notes.txt');
    await expect(first).not.toContainText('memo.txt');
    await expect(first).toContainText('次のファイルは変えません');
    await expect(first).toContainText('project.source.json');
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/discard-dialog-ja.png'});
    await first.getByRole('button', {name: '破棄する'}).click();
    const second = page.getByRole('dialog', {name: '新しいファイルを削除', exact: true});
    await expect(second).toContainText('memo.txt');
    // Cancelling the second question writes nothing, not even what the first one confirmed.
    await second.getByRole('button', {name: 'キャンセル'}).click();
    await expect(second).toHaveCount(0);
    const read = name => page.evaluate(name => readFixtureFile(name), name);
    assert.equal(await read('notes.txt'), 'leave this edit out of the commit\n');
    assert.equal(await read('memo.txt'), 'memo\n');
    const data = await read('project.source.json');
    await bulk.click();
    await first.getByRole('button', {name: '破棄する'}).click();
    await second.getByRole('button', {name: '削除する'}).click();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('変更を破棄しました。');
    assert.equal(await read('notes.txt'), 'first\n');
    assert.equal(await read('memo.txt'), null);
    assert.equal(await read('project.source.json'), data);
    await expect(panel.getByRole('checkbox', {name: /notes\.txt/u})).toHaveCount(0);
    await expect(code).toHaveCount(1);
});

for (const locale of ['ja', 'en']) test(`discards one part of the project, then all of it, and brings both back (${locale})`, async t => {
    const ja = locale === 'ja';
    const {page, panel} = await open(t, {locale, twoSprites: true});
    const steps = () => page.evaluate(async () => (await readWorkingProject()).targets.slice(1).map(target => target.blocks.move.inputs.STEPS[1][1]));
    const read = name => page.evaluate(name => readFixtureFile(name), name);
    const shoot = async name => {if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/${name}-${locale}.png`});};
    await panel.getByRole('list', {name: ja ? 'ローカル Git の表示' : 'Local Git views'}).getByRole('button', {name: ja ? 'コミット' : 'Commit', exact: true}).click();
    const code = panel.locator('[data-git-element="code"]');
    await expect(code).toHaveCount(2);
    const saved = await read('project.source.json');
    await code.first().click();
    const single = panel.locator('.twgit-diff-actions');
    const one = single.getByRole('button', {name: ja ? '変更を破棄…' : 'Discard Changes…'});
    await shoot('discard-element-panel');
    await one.click();
    const question = page.getByRole('dialog', {name: ja ? '変更を破棄' : 'Discard changes', exact: true});
    await expect(question.getByRole('listitem')).toHaveText([/Cat/u]);
    await shoot('discard-element-dialog');
    await question.getByRole('button', {name: ja ? 'キャンセル' : 'Cancel'}).click();
    assert.equal(await read('project.source.json'), saved);
    await one.click();
    await question.getByRole('button', {name: ja ? '破棄する' : 'Discard', exact: true}).click();
    const notice = panel.locator('[data-git-snackbar]');
    await expect(notice.getByRole('status')).toContainText(ja ? '変更を破棄しました' : 'Discarded the changes');
    await expect(notice.getByRole('button', {name: ja ? '作品を再読込' : 'Reload Project'})).toBeVisible();
    assert.deepEqual(await steps(), ['10', '30']);
    await expect(code).toHaveCount(1);

    const more = panel.locator('.twgit-discard-selected');
    await more.locator('summary').click();
    await more.getByRole('button').last().scrollIntoViewIfNeeded();
    await shoot('discard-project-panel');
    await more.getByRole('button', {name: ja ? '作品を直前のコミットに戻す…' : 'Return the Project to the Last Commit…'}).click();
    const whole = page.getByRole('dialog', {name: ja ? '作品を直前のコミットに戻す' : 'Return the project to the last commit', exact: true});
    await expect(whole).toContainText('assets/new.svg');
    await expect(whole).not.toContainText('notes.txt');
    await shoot('discard-project-dialog');
    await whole.getByRole('button', {name: ja ? '戻す' : 'Return', exact: true}).click();
    await expect(code).toHaveCount(0);
    assert.deepEqual(await steps(), ['10', '10']);
    assert.equal(await read('assets/new.svg'), null);
    assert.equal(await read('notes.txt'), 'leave this edit out of the commit\n');

    const undo = more.getByRole('button', {name: ja ? '破棄する前の状態に戻す…' : 'Bring Back the Discarded State…'});
    await undo.click();
    const back = page.getByRole('dialog', {name: ja ? '破棄する前の状態に戻す' : 'Bring back the discarded state', exact: true});
    await shoot('discard-undo-dialog');
    await back.getByRole('button', {name: ja ? '戻す' : 'Bring Back', exact: true}).click();
    await expect(code).toHaveCount(1);
    assert.deepEqual(await steps(), ['10', '30']);
    assert.ok(await read('assets/new.svg'));
    await expect(undo).toHaveCount(0);
});

test('does not discard while the open project has unsaved edits, and says why', async t => {
    const {page, panel} = await open(t, {locale: 'ja', dirty: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.getByRole('checkbox', {name: /notes\.txt/u}).check();
    await panel.locator('.twgit-discard-selected > summary').click();
    for (const name of [/^選んだ変更を破棄/u, '作品を直前のコミットに戻す…']) {
        await panel.getByRole('button', {name}).click();
        await expect(panel.getByRole('alert')).toContainText('未保存の編集を保存するか取り消してください');
    }
    assert.match(await page.evaluate(() => readFixtureFile('project.source.json')), /"20"/u);
    assert.equal(await page.evaluate(() => readFixtureFile('notes.txt')), 'leave this edit out of the commit\n');
});

test('a commit without an author explains why, and a host refresh right after keeps that explanation', async t => {
    // The host offers an author, but an empty one: the form does not ask, and the commit fails on the missing author.
    const {page, panel} = await open(t, {locale: 'ja', anonymous: true, hostAuthor: {name: '', email: ''}});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('作者なし');
    await expect(panel.getByRole('group', {name: 'コミットの作者'})).toHaveCount(0);
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    const alert = panel.getByRole('alert').filter({hasText: 'コミットの作者の名前とメールが決まっていません'});
    await expect(alert).toBeVisible();
    await expect(alert).toContainText('コミットに使うアカウント');
    // A host refresh, such as the one a save or a file watcher queues during the commit, must not hide why it failed.
    await page.evaluate(() => refreshCommitSelection());
    await expect(alert).toBeVisible();
    await expect(panel.getByLabel('コミットメッセージ')).toHaveValue('作者なし');
});

test('without an author in Git settings, the commit form asks for one, records it and keeps it in this browser only', async t => {
    const {page, panel} = await open(t, {locale: 'ja', anonymous: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('作者を入れて記録');
    const author = panel.getByRole('group', {name: 'コミットの作者'});
    await expect(author).toContainText('Git の設定は変えません');
    const run = panel.getByRole('button', {name: 'コミットの実行', exact: true});
    await expect(run).toBeDisabled();
    await author.getByLabel('名前').fill('Neko');
    await author.getByLabel('メール').fill('not-an-email');
    await expect(author.getByLabel('メール')).toHaveAttribute('aria-invalid', 'true');
    await expect(run).toBeDisabled();
    await author.getByLabel('メール').fill('neko@example.invalid');
    await expect(run).toBeEnabled();
    await run.click();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('コミット「作者を入れて記録」を履歴に追加しました。');
    // The typed author is on the commit; the repository's Git settings stay without one.
    assert.deepEqual(await page.evaluate(() => readCommitAuthor()),
        {author: 'Neko <neko@example.invalid>', configured: null});
    assert.equal(await page.evaluate(() => localStorage.getItem('twgit-commit-author')),
        JSON.stringify({name: 'Neko', email: 'neko@example.invalid'}));
});

test('the commit form keeps a complete author when the person leaves the fields, without a commit', async t => {
    const {page, panel} = await open(t, {locale: 'ja', anonymous: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const author = panel.getByRole('group', {name: 'コミットの作者'});
    const kept = () => page.evaluate(() => localStorage.getItem('twgit-commit-author'));
    await author.getByLabel('名前').fill(' Neko ');
    await author.getByLabel('メール').fill('not-an-email');
    await author.getByLabel('メール').blur();
    assert.equal(await kept(), null, 'an author no commit would accept is not kept');
    await author.getByLabel('メール').fill('neko@example.invalid');
    await author.getByLabel('メール').blur();
    assert.equal(await kept(), JSON.stringify({name: 'Neko', email: 'neko@example.invalid'}));
});

test('timeline zoom stays at the chart bottom right beside remote counts without repeated captions', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: 'タイムライン配置の検証作品'});
    await page.evaluate(() => configureSendPreview({kind: 'same', connected: false}));
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    for (const view of ['コミット', 'GitHubへ送る', 'PRを作成', 'マージ']) {
        await workflow.getByRole('button', {name: view, exact: true}).click();
        await expect(timeline.getByRole('heading', {name: 'コミット履歴', exact: true})).toHaveCount(0);
        await expect(timeline.locator('.twgit-timeline-remote-check')).toHaveCount(0);
        const legend = timeline.getByRole('group', {name: 'GitHubへの反映状況', exact: true});
        await expect(legend).toHaveAttribute('title', /取得済み origin\/\* との比較/);
        const chart = await timeline.locator('.twgit-timeline-chart').boundingBox();
        const remote = await timeline.locator('.twgit-timeline-remote').boundingBox();
        const zoom = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
        const controls = await zoom.boundingBox();
        assert.ok(chart.x + chart.width <= remote.x + 1);
        assert.ok(controls.x + controls.width <= chart.x + chart.width);
        assert.ok(controls.x + controls.width > chart.x + chart.width - 20);
        assert.ok(controls.y + controls.height > chart.y + chart.height - 12);
        assert.ok(controls.x + controls.width < remote.x, 'zoom stays outside the remote-count column');
        if (process.env.TWGIT_SCREENSHOTS && view === 'コミット') {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-chart-controls.png'});
        }
    }
    await page.setViewportSize({width: 520, height: 420});
    const zoom = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
    await zoom.scrollIntoViewIfNeeded();
    await expect(zoom.getByRole('button', {name: '拡大', exact: true})).toBeInViewport();
    const controls = await zoom.boundingBox(), remote = await timeline.locator('.twgit-timeline-remote').boundingBox();
    assert.ok(controls.x + controls.width <= remote.x);
});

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

test('selects project elements from the left, keeps them apart from the project file and commits the checked files', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const code = panel.locator('[data-git-element="code"]').locator('..');
    const settings = panel.locator('[data-git-element="state"]').locator('..');
    const costume = panel.locator('[data-git-element="costumes"]').locator('..');
    await expect(panel.getByRole('heading', {name: '変更されているもの', exact: true})).toBeVisible();
    const groups = panel.locator('.twgit-selection-section');
    await expect(groups.locator(':scope > summary')).toHaveText(['ステージとスプライト', 'その他のファイル']);
    await groups.first().locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(code.locator('button.twgit-file')).toBeHidden();
    await page.keyboard.press('Space');
    await expect(code.locator('button.twgit-file')).toBeVisible();
    await code.locator('button.twgit-file').click();
    const actions = panel.getByRole('group', {name: '次のコミットに入れる変更', exact: true});
    const include = actions.getByRole('button', {name: 'コミットに含める', exact: true});
    // The commit is the only filled button of this step.
    await expect(panel.locator('.twgit-primary:visible')).toHaveCount(1);
    await expect(include.locator('[aria-hidden="true"]')).toHaveText('☑️');
    const diffBounds = await panel.locator('.twgit-diff-content').boundingBox();
    const actionBounds = await actions.boundingBox();
    const buttonBounds = await include.boundingBox();
    assert.ok(actionBounds.y >= diffBounds.y + diffBounds.height);
    assert.ok(actionBounds.y - diffBounds.y - diffBounds.height < 16, 'actions follow the diff content');
    assert.ok(Math.abs(buttonBounds.x + buttonBounds.width - actionBounds.x - actionBounds.width) < 2);
    await include.click();
    const exclude = actions.getByRole('button', {name: 'コミットから外す', exact: true});
    await expect(exclude.locator('[aria-hidden="true"]')).toHaveText('■');
    await expect(code.getByRole('checkbox')).toBeChecked();
    await exclude.click();
    await expect(code.getByRole('checkbox')).not.toBeChecked();
    await expect(code).toContainText('Git のインデックスに未追加');
    await code.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(code.getByRole('checkbox')).toBeChecked();
    await expect(settings.getByRole('checkbox')).not.toBeChecked();
    await expect(code).toContainText('コミットに含める');
    await expect(panel.locator('.twgit-partial')).toContainText('選んだ項目だけを記録します');
    await expect(code.locator('[data-git-status="unstaged"]')).toHaveCount(0);
    await expect(costume.getByRole('checkbox')).not.toBeChecked();
    await expect(panel.getByRole('status').filter({hasText: '選択したファイル 1 件'})).toBeVisible();
    await panel.getByText('ファイル単位の一覧', {exact: true}).click();
    const projectFile = panel.getByRole('checkbox', {name: 'コミットに含める: project.source.json', exact: true});
    await expect(projectFile).toHaveAttribute('aria-checked', 'mixed');
    const newAsset = panel.getByRole('checkbox', {name: 'コミットに含める: assets/new.svg', exact: true});
    await expect(newAsset).toBeDisabled();
    await projectFile.check();
    await expect(settings.getByRole('checkbox')).toBeChecked();
    await expect(costume.getByRole('checkbox')).toHaveAttribute('aria-checked', 'mixed');
    await expect(costume).toContainText('一部をコミットに含める');
    await expect(panel.locator('.twgit-partial')).toHaveCount(0);
    await projectFile.uncheck();
    await expect(code.getByRole('checkbox')).not.toBeChecked();
    await expect(settings.getByRole('checkbox')).not.toBeChecked();
    await expect(code).toContainText('Git のインデックスに未追加');
    await expect(costume.getByRole('checkbox')).not.toBeChecked();
    await costume.getByRole('checkbox').check();
    await expect(code.getByRole('checkbox')).not.toBeChecked();
    await expect(newAsset).toBeChecked();
    // Every row together is the project as it is.
    await code.getByRole('checkbox').check();
    await settings.getByRole('checkbox').check();
    await expect(projectFile).toHaveAttribute('aria-checked', 'true');
    await expect(newAsset).toBeEnabled();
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
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('コミット「Select the project and its new costume」を履歴に追加しました。');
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
    await expect(panel.locator('[data-git-snackbar]').getByText('Added commit “Record the code” to the history.', {exact: true})).toBeVisible();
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


test('sending to GitHub is a separate step with a shared timeline and a primary push action', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: '接続確認用の作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await expect(workflow.getByRole('button')).toHaveText(['ファイルの保存0', 'コミット3', 'GitHubへ送る', 'PRを作成', 'マージ']);
    const steps = await workflow.getByRole('button').all();
    const first = await steps[0].boundingBox();
    for (const step of steps) assert.equal((await step.boundingBox()).y, first.y);
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const region = panel.getByRole('region', {name: 'GitHubへ送る', exact: true});
    await expect(region.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true})).toBeVisible();
    await expect(region.getByRole('complementary', {name: '未送信コミット', exact: true})).toBeVisible();
    await expect(region.getByRole('button', {name: 'GitHubへ送る（push）', exact: true})).toHaveClass(/twgit-primary/);
    const receive = region.locator('.twgit-timeline-remote').getByRole('group', {name: 'GitHubから取得・取り込み', exact: true});
    await expect(receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true})).toBeEnabled();
    await expect(receive.getByRole('button', {name: '変更を取り込む（pull）', exact: true})).toBeDisabled();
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


test('PR commit rows preview full logs without changing the branch scope', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'ログ表示の検証作品'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を変更\n\n10歩から20歩へ変更。\n緑の旗で確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]')).toContainText('歩数を変更');
    await page.evaluate(() => openPullRequestLog());
    const selection = page.getByRole('region', {name: 'PRの対象コミット', exact: true});
    const list = selection.getByRole('complementary', {name: 'PRの対象コミット', exact: true});
    await expect(list.getByRole('button')).toHaveCount(1);
    await list.getByRole('button', {name: /歩数を変更/}).click();
    const center = selection.getByRole('main', {name: 'コミットのログ・差分', exact: true});
    await expect(center.locator('.twgit-commit-message')).toHaveText('歩数を変更\n\n10歩から20歩へ変更。\n緑の旗で確認する。');
    await expect(selection.getByRole('checkbox')).toHaveCount(0);
    await selection.getByLabel('PRのタイトル', {exact: true}).fill('歩数の更新');
    await expect(selection.getByRole('button', {name: 'PRの内容を確認', exact: true})).toBeEnabled();
    assert.equal((await page.evaluate(() => publicationCalls)).filter(call => call[0] !== 'read-refs').length, 0);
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


test('the commit timeline grows after a commit, zooms and previews history without changing the working draft', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'タイムラインの検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const region = panel.getByRole('region', {name: 'コミット', exact: true});
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    const initial = await page.evaluate(() => inspectCommitSelection());
    const timeBounds = await timeline.boundingBox(), regionBounds = await region.boundingBox();
    assert.ok(timeBounds.height / regionBounds.height > .28 && timeBounds.height / regionBounds.height < .38);
    const point = timeline.locator('[data-timeline-oid]').first();
    const subjectBounds = await point.locator('.twgit-timeline-subject').boundingBox();
    const dotBounds = await point.locator('.twgit-timeline-dot').boundingBox();
    const dateBounds = await timeline.locator('.twgit-timeline-date').first().boundingBox();
    // The rotated caption starts at the dot and rises to its right.
    assert.ok(subjectBounds.y < dotBounds.y && subjectBounds.x >= dotBounds.x - 1 && subjectBounds.x + subjectBounds.width > dotBounds.x + dotBounds.width);
    assert.ok(dateBounds.y > dotBounds.y);
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を20歩へ変更\n\n追加された履歴をタイムラインで確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]').getByText('コミット「歩数を20歩へ変更」を履歴に追加しました。', {exact: true})).toBeVisible();
    const committed = await page.evaluate(() => inspectCommitSelection());
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(2);
    const fresh = timeline.locator(`[data-timeline-oid="${committed.head}"]`);
    await expect(fresh).toHaveAttribute('data-new-commit', 'true');
    await expect(timeline).not.toContainText('履歴に追加しました');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-after-commit.png'});
    }
    const zoom = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
    const originalPositions = await timeline.locator('[data-timeline-oid]').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().x));
    await zoom.getByRole('button', {name: '拡大', exact: true}).click();
    await expect(zoom.locator('output')).toHaveText('125%');
    const positions = await timeline.locator('[data-timeline-oid]').evaluateAll(elements => elements.map(el => el.getBoundingClientRect().x));
    assert.ok(positions[1] - positions[0] > originalPositions[1] - originalPositions[0]);
    const controlsBounds = await zoom.boundingBox();
    const chartBounds = await timeline.locator('.twgit-timeline-chart').boundingBox();
    assert.ok(controlsBounds.x + controlsBounds.width > chartBounds.x + chartBounds.width - 20);
    assert.ok(controlsBounds.y + controlsBounds.height > timeBounds.y + timeBounds.height - 20);
    await zoom.getByRole('button', {name: '縮小', exact: true}).click();
    await expect(zoom.locator('output')).toHaveText('100%');
    const draft = panel.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true});
    await draft.check();await panel.getByLabel('コミットメッセージ').fill('次のコミットの下書き');
    await fresh.focus();await page.keyboard.press('Home');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.timelineOid), initial.initialHead);
    await timeline.locator(`[data-timeline-oid="${initial.initialHead}"]`).click();
    await expect(timeline.locator(`[data-timeline-oid="${initial.initialHead}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('.twgit-timeline-preview-changes')).toBeVisible();
    await expect(panel.locator('.twgit-diff-content')).toContainText('project.source.json');
    await expect.poll(() => panel.locator('aside').evaluate(element => element.scrollTop)).toBe(0);
    await expect(panel.locator('aside .twgit-commit-log').getByRole('heading', {name: 'コミットログ', exact: true})).toBeInViewport();
    await expect(panel.locator('.twgit-branches')).toHaveCount(0);
    await expect(panel.getByRole('button', {name: 'コミットの実行', exact: true})).toHaveCount(0);
    const afterPreview = await page.evaluate(() => inspectCommitSelection());
    assert.equal(afterPreview.head, committed.head);
    assert.deepEqual(afterPreview.index, committed.index);
    assert.deepEqual(afterPreview.changes, committed.changes);
    if (process.env.TWGIT_SCREENSHOTS)
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-past-commit.png'});
    await timeline.getByRole('button', {name: '作業中の変更へ戻る', exact: true}).click();
    await expect(draft).toBeChecked();
    await expect(panel.getByLabel('コミットメッセージ')).toHaveValue('次のコミットの下書き');
    while (await zoom.getByRole('button', {name: '縮小', exact: true}).isEnabled())
        await zoom.getByRole('button', {name: '縮小', exact: true}).click();
    await expect(zoom.locator('output')).toHaveText('50%');
    while (await zoom.getByRole('button', {name: '拡大', exact: true}).isEnabled())
        await zoom.getByRole('button', {name: '拡大', exact: true}).click();
    await expect(zoom.locator('output')).toHaveText('300%');
    await page.setViewportSize({width: 520, height: 420});
    await zoom.getByRole('button', {name: '縮小', exact: true}).scrollIntoViewIfNeeded();
    await expect(zoom.getByRole('button', {name: '縮小', exact: true})).toBeInViewport();
    await zoom.getByRole('button', {name: '縮小', exact: true}).click();
    await expect(zoom.locator('output')).toHaveText('275%');
});

test('the commit splitter resizes with dragging and keyboard, preserves the draft and bounds both panes', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: '分割サイズの検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    const splitter = panel.getByRole('separator', {name: 'コミット履歴と編集領域のサイズ変更', exact: true});
    await expect(splitter).toHaveAttribute('aria-orientation', 'horizontal');
    assert.equal(await splitter.getAttribute('aria-controls'), await timeline.getAttribute('id'));
    const draft = panel.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true});
    await draft.check();
    await panel.getByLabel('コミットメッセージ').fill('サイズ調整後も残す下書き');
    const before = await page.evaluate(() => inspectCommitSelection());
    const original = await timeline.boundingBox(), handle = await splitter.boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 90, {steps: 6});
    await page.mouse.up();
    const expanded = await timeline.boundingBox();
    assert.ok(Math.abs(expanded.height - original.height - 90) < 3, 'drag changes timeline height by the pointer distance');
    const resized = Number(await splitter.getAttribute('aria-valuenow'));
    await page.mouse.move(20, 20);
    assert.ok(Math.abs((await timeline.boundingBox()).height - expanded.height) < 1, 'release stops resizing');
    await splitter.focus();await page.keyboard.press('ArrowUp');
    assert.ok(Math.abs(Number(await splitter.getAttribute('aria-valuenow')) - resized + 5) <= 1);
    await page.keyboard.press('ArrowDown');
    await expect(splitter).toHaveAttribute('aria-valuenow', String(resized));
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/commit-splitter-resized.png'});
    }
    await timeline.locator('[data-timeline-oid]').first().click();
    await expect(panel.locator('.twgit-timeline-preview-changes')).toBeVisible();
    await expect(splitter).toHaveAttribute('aria-valuenow', String(resized));
    await timeline.getByRole('button', {name: '作業中の変更へ戻る', exact: true}).click();
    await expect(draft).toBeChecked();
    await expect(panel.getByLabel('コミットメッセージ')).toHaveValue('サイズ調整後も残す下書き');
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    await expect(splitter).toHaveAttribute('aria-valuenow', String(resized));
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await expect(splitter).toHaveAttribute('aria-valuenow', String(resized));
    await splitter.focus();await page.keyboard.press('Home');
    await expect(splitter).toHaveAttribute('aria-valuenow', await splitter.getAttribute('aria-valuemin'));
    assert.ok((await timeline.boundingBox()).height >= 179);
    await page.keyboard.press('ArrowUp');
    await expect(splitter).toHaveAttribute('aria-valuenow', await splitter.getAttribute('aria-valuemin'));
    await page.keyboard.press('End');
    await expect(splitter).toHaveAttribute('aria-valuenow', await splitter.getAttribute('aria-valuemax'));
    assert.ok((await panel.locator('.twgit-content').boundingBox()).height >= 259);
    await splitter.dblclick();
    await expect(splitter).toHaveAttribute('aria-valuenow', '33');
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);
    assert.deepEqual(after.index, before.index);
    assert.deepEqual(after.changes, before.changes);
    await page.setViewportSize({width: 520, height: 420});
    await splitter.scrollIntoViewIfNeeded();
    await expect(splitter).toBeInViewport();
    assert.ok((await timeline.boundingBox()).height >= 179);
    assert.ok((await panel.locator('.twgit-content').boundingBox()).height >= 259);
});

test('commit results use one dismissible snackbar while the current branch stays above the timeline', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'コミット通知の検証作品'});
    await page.clock.install();
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const branch = panel.getByRole('group', {name: 'ブランチ', exact: true});
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    await expect(branch).toContainText('main');
    await expect(branch.locator('svg')).toHaveCount(1);
    const originalTop = (await timeline.boundingBox()).y;
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を20歩に変更\n\n本文は通知に重複表示しない。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    const snack = panel.locator('[data-git-snackbar]');
    await expect(snack).toHaveCount(1);
    await expect(snack.getByRole('status')).toHaveText('コミット「歩数を20歩に変更」を履歴に追加しました。');
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(2);
    await expect(branch).toContainText('main');
    await expect(branch).not.toContainText('履歴に追加しました');
    await expect(timeline).not.toContainText('履歴に追加しました');
    assert.equal((await timeline.boundingBox()).y, originalTop, 'notification does not shift the timeline');
    const box = await snack.boundingBox();
    assert.ok(box.y > 700 && box.y + box.height <= 900, 'snackbar appears at the bottom of the viewport');
    assert.notEqual(await page.evaluate(() => document.activeElement?.closest('[data-git-snackbar]') !== null), true);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/commit-snackbar-ja.png'});
    }
    await page.setViewportSize({width: 520, height: 420});
    await expect(snack).toBeInViewport();
    const compact = await snack.boundingBox();
    assert.ok(compact.x >= 0 && compact.x + compact.width <= 520 && compact.y + compact.height <= 420);
    await page.setViewportSize({width: 1280, height: 900});
    await snack.hover();await page.clock.runFor(6500);
    await expect(snack).toBeVisible();
    await page.mouse.move(20, 20);await page.clock.runFor(6100);
    await expect(snack).toHaveCount(0);
    await expect(branch).toContainText('main');
    await panel.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true}).check();
    await panel.getByLabel('コミットメッセージ').fill('メモを更新');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(snack.getByRole('status')).toHaveText('コミット「メモを更新」を履歴に追加しました。');
    const close = snack.getByRole('button', {name: '通知を閉じる', exact: true});
    await close.focus();await page.clock.runFor(6500);
    await expect(snack).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(snack).toHaveCount(0);
    await expect(panel).toBeVisible();
    // Focus returns to the panel content inside the dialog frame.
    assert.equal(await panel.evaluate(element => document.activeElement?.classList.contains('twgit-panel-embedded') && element.contains(document.activeElement)), true);
    await expect(branch).toContainText('main');
});

test('the commit editor puts selection, diff and commit form in three columns and reflows on small screens', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: '3カラムの検証作品'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const code = panel.locator('[data-git-element="code"]').locator('..');
    await code.locator('button.twgit-file').click();
    await code.getByRole('checkbox').check();
    const message = panel.getByLabel('コミットメッセージ');
    await message.fill('右カラムからコミットする');
    const content = panel.locator('.twgit-content');
    const selection = content.locator(':scope > aside');
    const diff = content.locator(':scope > main');
    const form = content.locator(':scope > footer');
    const selectedBounds = await selection.boundingBox(), diffBounds = await diff.boundingBox(), formBounds = await form.boundingBox();
    assert.ok(selectedBounds.x + selectedBounds.width <= diffBounds.x + 1);
    assert.ok(diffBounds.x + diffBounds.width <= formBounds.x + 1);
    assert.equal(selectedBounds.y, diffBounds.y);
    assert.equal(diffBounds.y, formBounds.y);
    await expect(form.getByRole('status')).toHaveText('選択したファイル 1 件');
    const execute = form.getByRole('button', {name: 'コミットの実行', exact: true});
    await expect(execute).toBeEnabled();
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/commit-three-columns.png'});
    }
    for (const size of [{width: 870, height: 700}, {width: 520, height: 420}, {width: 400, height: 640}]) {
        await page.setViewportSize(size);
        await execute.scrollIntoViewIfNeeded();
        await expect(execute).toBeInViewport();
        await expect(message).toHaveValue('右カラムからコミットする');
        await expect(code.getByRole('checkbox')).toBeChecked();
        const bounds = await form.boundingBox(), container = await content.boundingBox();
        assert.ok(bounds.x >= container.x - 1 && bounds.x + bounds.width <= container.x + container.width + 1);
        const files = await selection.boundingBox(), preview = await diff.boundingBox();
        assert.ok(bounds.y >= Math.max(files.y + files.height, preview.y + preview.height) - 1,
            'the form moves below the file selection and diff on small screens');
    }
    if (process.env.TWGIT_SCREENSHOTS)
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/commit-three-columns-compact.png'});
});

test('the selected-files filter toggles without changing selection and commits only the displayed selected files', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: '選択済みフィルターの検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const left = panel.locator('.twgit-commit-changes');
    const filter = left.getByRole('button', {name: '選択したファイルのみを表示', exact: true});
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    const offIcon = await filter.locator('path').getAttribute('d');
    const heading = await left.getByRole('heading', {name: '変更されているもの', exact: true}).boundingBox();
    const icon = await filter.boundingBox();
    assert.ok(icon.x >= heading.x + heading.width && Math.abs(icon.y - heading.y) < 10);
    const before = await page.evaluate(() => inspectCommitSelection());
    const message = panel.getByLabel('コミットメッセージ');
    await message.fill('コードだけをコミット');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/selected-files-filter-off.png'});
    }
    await filter.click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    assert.notEqual(await filter.locator('path').getAttribute('d'), offIcon);
    await expect(left.getByRole('status')).toHaveText('選択したファイルはありません。');
    await expect(left.getByRole('checkbox')).toHaveCount(0);
    await filter.focus();await page.keyboard.press('Space');
    await expect(filter).toHaveAttribute('aria-pressed', 'false');
    const notes = left.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true});
    await notes.check();await filter.click();
    await expect(notes).toBeChecked();
    await expect(left.locator('[data-git-element]')).toHaveCount(0);
    await notes.click(); // Filtering removes the row before uncheck's postcondition could inspect it.
    await expect(left.getByRole('status')).toHaveText('選択したファイルはありません。');
    await filter.click();
    const code = left.locator('[data-git-element="code"]').locator('..');
    await code.getByRole('checkbox').check();await filter.click();
    await expect(code.getByRole('checkbox')).toBeChecked();
    await expect(notes).toHaveCount(0);
    // The other rows of project.source.json are not recorded, so they stay out as well.
    await expect(left.locator('[data-git-element]')).toHaveCount(1);
    await left.locator('.twgit-file-list > summary').click();
    await expect(left.locator('.twgit-file-list')).toContainText('project.source.json');
    await expect(left.locator('.twgit-file-list')).not.toContainText('assets/new.svg');
    await expect(message).toHaveValue('コードだけをコミット');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/selected-files-filter-on.png'});
    }
    const afterFilter = await page.evaluate(() => inspectCommitSelection());
    assert.equal(afterFilter.head, before.head);
    assert.deepEqual(afterFilter.index, before.index);
    assert.deepEqual(afterFilter.changes, before.changes);
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    await expect(panel.getByRole('button', {name: '選択したファイルのみを表示', exact: true})).toHaveCount(0);
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await expect(filter).toHaveAttribute('aria-pressed', 'true');
    await expect(code.getByRole('checkbox')).toBeChecked();
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('コミット「コードだけをコミット」を履歴に追加しました。');
    const committed = await page.evaluate(() => inspectCommitSelection());
    assert.deepEqual(committed.committedPaths, ['project.source.json']);
    await expect(left.getByRole('status')).toHaveText('選択したファイルはありません。');
    await filter.click();
    await expect(filter.locator('path')).toHaveAttribute('d', offIcon);
    await expect(notes).not.toBeChecked();
});

test('timeline points distinguish observed pushed commits, local commits and unknown remote state', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'push状態の検証作品'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    const initial = await page.evaluate(() => inspectCommitSelection());
    const old = timeline.locator(`[data-timeline-oid="${initial.head}"]`);
    await expect(old).toHaveAttribute('data-push-state', 'unknown');
    await expect(old.locator('.twgit-timeline-push-state')).toHaveText('未確認');
    const legend = timeline.getByRole('group', {name: 'GitHubへの反映状況', exact: true});
    await expect(legend).toHaveAttribute('title', /fetchで確認/);
    await page.evaluate(() => observeRemoteCommit());
    await expect(old).toHaveAttribute('data-push-state', 'pushed');
    await expect(legend).toHaveAttribute('title', /origin\/main/);
    await expect(legend).toHaveAccessibleDescription(/2026\/11\/29/);
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を20歩に変更\n\n未pushの状態を確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toContainText('歩数を20歩に変更');
    const committed = await page.evaluate(() => inspectCommitSelection());
    const fresh = timeline.locator(`[data-timeline-oid="${committed.head}"]`);
    await expect(fresh).toHaveAttribute('data-push-state', 'unpushed');
    await expect(fresh.locator('.twgit-timeline-push-state')).toHaveText('未push');
    await expect(fresh).toHaveAttribute('aria-label', /未push/);
    await expect(old.locator('.twgit-timeline-push-state')).toHaveText('push済み');
    const dotColor = locator => locator.locator('.twgit-timeline-dot').evaluate(element => getComputedStyle(element).borderColor);
    assert.notEqual(await dotColor(fresh), await dotColor(old), 'the new-commit animation does not override publication colors');
    await expect(timeline.getByRole('group', {name: 'GitHubへの反映状況', exact: true})).toHaveText('未pushpush済み未確認');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-pushed-and-unpushed.png'});
    }
    await page.evaluate(oid => observeRemoteCommit({oid}), committed.head);
    await expect(fresh).toHaveAttribute('data-push-state', 'pushed');
    await expect(old).toHaveAttribute('data-push-state', 'pushed');
    const afterObservation = await page.evaluate(() => inspectCommitSelection());
    assert.equal(afterObservation.head, committed.head);
    assert.deepEqual(afterObservation.index, committed.index);
    assert.deepEqual(afterObservation.changes, committed.changes);
    await page.evaluate(oid => observeRemoteCommit({oid, repository: 'example/another-repository'}), committed.head);
    await expect(fresh).toHaveAttribute('data-push-state', 'unknown');
    await expect(old).toHaveAttribute('data-push-state', 'unknown');
    await page.setViewportSize({width: 520, height: 420});
    const zoom = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
    await zoom.scrollIntoViewIfNeeded();
    await expect(zoom.getByRole('button', {name: '拡大', exact: true})).toBeInViewport();
});

test('send preview shares timeline state, inspects outgoing commits and routes push and fetch without changing the draft', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: 'GitHubへ送るUIの検証作品'});
    await page.evaluate(() => configureSendPreview({kind: 'same'}));
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を20歩に変更\n\n送信前に差分を確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]')).toContainText('歩数を20歩に変更');
    await panel.getByLabel('コミットメッセージ').fill('次の作業の下書き');
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    const receive = timeline.getByRole('group', {name: 'GitHubから取得・取り込み', exact: true});
    await expect(receive.locator('[data-send-count="ahead"]')).toHaveText('未送信1件');
    await expect(receive.locator('[data-send-count="behind"]')).toHaveText('取り込み可能0件');
    await timeline.getByRole('button', {name: '拡大', exact: true}).click();
    await expect(timeline.locator('output')).toHaveText('125%');
    const splitter = panel.getByRole('separator');
    await splitter.focus();await page.keyboard.press('ArrowDown');
    const ratio = await splitter.getAttribute('aria-valuenow');
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const region = panel.getByRole('region', {name: 'GitHubへ送る', exact: true});
    await expect(timeline.locator('output')).toHaveText('125%');
    await expect(splitter).toHaveAttribute('aria-valuenow', ratio);
    const list = region.getByRole('complementary', {name: '未送信コミット', exact: true});
    const center = region.getByRole('main', {name: 'コミットのログ・差分', exact: true});
    const destination = region.getByRole('complementary', {name: '送信先と実行', exact: true});
    await expect(list.getByRole('button')).toHaveCount(1);
    await list.getByRole('button', {name: /歩数を20歩に変更/}).click();
    await expect(center.getByRole('region', {name: 'コミットログ', exact: true})).toContainText('送信前に差分を確認する。');
    await expect(center.getByRole('list', {name: '変更ファイル', exact: true})).toContainText('project.source.json');
    await expect(region.getByRole('checkbox')).toHaveCount(0);
    await expect(destination.getByRole('link')).toHaveAttribute('href', 'https://github.com/example/commit-selection');
    await expect(destination).toContainText('送信先ブランチ: main');
    const leftBox = await list.boundingBox(), middleBox = await center.boundingBox(), rightBox = await destination.boundingBox();
    assert.ok(leftBox.x + leftBox.width <= middleBox.x + 1 && middleBox.x + middleBox.width <= rightBox.x + 1);
    assert.equal(leftBox.y, middleBox.y);assert.equal(middleBox.y, rightBox.y);
    const before = await page.evaluate(() => inspectCommitSelection());
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await splitter.dblclick();
        await timeline.getByRole('button', {name: '縮小', exact: true}).click();
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/send-three-columns.png'});
    }
    const push = destination.getByRole('button', {name: 'GitHubへ送る（push）', exact: true});
    await expect(push).toBeEnabled();
    await page.setViewportSize({width: 520, height: 420});
    await push.scrollIntoViewIfNeeded();
    await expect(push).toBeInViewport();
    const compact = await destination.boundingBox(), bounds = await region.boundingBox();
    assert.ok(compact.x >= bounds.x && compact.x + compact.width <= bounds.x + bounds.width);
    if (process.env.TWGIT_SCREENSHOTS)
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/send-three-columns-compact.png'});
    await page.setViewportSize({width: 1280, height: 900});
    await push.click();
    await page.getByRole('dialog', {name: 'GitHub に送る', exact: true}).getByRole('button', {name: '送る（push）', exact: true}).click();
    await expect.poll(() => page.evaluate(() => remoteCalls.at(-1)?.write)).toBe(true);
    await expect(panel.getByRole('alert')).toBeVisible();
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);assert.deepEqual(after.index, before.index);assert.deepEqual(after.changes, before.changes);
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await expect(panel.getByLabel('コミットメッセージ')).toHaveValue('次の作業の下書き');
    await receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true}).click();
    await expect.poll(() => page.evaluate(() => remoteCalls.at(-1)?.write)).toBe(false);
    await page.setViewportSize({width: 520, height: 420});
    await receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true}).scrollIntoViewIfNeeded();
    await expect(receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true})).toBeInViewport();
});

test('receive controls distinguish unknown and incoming counts, preserve pull guards and expose the sent state', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: '取り込み状態の検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const receive = panel.locator('.twgit-timeline-remote').getByRole('group', {name: 'GitHubから取得・取り込み', exact: true});
    await expect(receive.locator('[data-send-count="ahead"]')).toHaveText('未送信未確認');
    await page.evaluate(() => configureSendPreview({kind: 'behind'}));
    await expect(receive.locator('[data-send-count="behind"]')).toHaveText('取り込み可能1件');
    await expect(receive.getByRole('button', {name: '変更を取り込む（pull）', exact: true})).toBeDisabled();
    await page.evaluate(() => configureSendPreview({kind: 'behind', clean: true}));
    const pull = receive.getByRole('button', {name: '変更を取り込む（pull）', exact: true});
    await expect(pull).toBeEnabled();
    const before = await page.evaluate(() => inspectCommitSelection());
    await pull.click();
    await expect.poll(() => page.evaluate(() => remoteCalls.length)).toBe(1);
    assert.equal(await page.evaluate(() => remoteCalls[0].write), false);
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);assert.deepEqual(after.index, before.index);
    await page.evaluate(() => configureSendPreview({kind: 'same', clean: true}));
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const destination = panel.getByRole('complementary', {name: '送信先と実行', exact: true});
    await expect(destination).toContainText('コミットはすべてGitHubに送信済みです。');
    await expect(destination.getByRole('button', {name: 'GitHubへ送る（push）', exact: true})).toBeDisabled();
    await destination.getByRole('button', {name: 'PRを作成へ進む', exact: true}).click();
    await expect(panel.getByRole('region', {name: 'PRを作成', exact: true})).toBeVisible();
    await page.evaluate(() => configureSendPreview({kind: 'same', connected: false}));
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    // Without a connection the button asks to sign in instead of being disabled.
    await expect(receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true})).toBeEnabled();
});

test('an operation asks to sign in and continues once GitHub is connected', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, displayName: 'ログインの検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await page.evaluate(() => configureSendPreview({kind: 'unknown', clean: true, connected: false}));
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const destination = panel.getByRole('complementary', {name: '送信先と実行', exact: true});
    await expect(destination).toContainText('GitHub にログインしていません。');
    const push = destination.getByRole('button', {name: 'GitHubへ送る（push）', exact: true});
    const connection = page.getByRole('dialog', {name: 'リポジトリの GitHub 接続'});
    const confirm = page.getByRole('dialog', {name: 'GitHub に送る', exact: true});

    // Closing the dialog gives the operation up.
    await push.click();
    await expect(connection).toContainText('続けるには GitHub にログインしてください。');
    await connection.getByRole('button', {name: '閉じる', exact: true}).click();
    await expect(connection).toHaveCount(0);
    await expect(confirm).toHaveCount(0);
    assert.equal(await page.evaluate(() => remoteCalls.length), 0);

    // A refused sign-in keeps the dialog; the push follows the one that succeeds, after its usual confirmation.
    await page.evaluate(() => failNextSignIn());
    await push.click();
    await connection.getByRole('button', {name: 'GitHub に接続', exact: true}).click();
    await expect(connection.getByRole('alert')).toBeVisible();
    await expect(confirm).toHaveCount(0);
    await connection.getByRole('button', {name: 'GitHub に接続', exact: true}).click();
    await expect(connection).toHaveCount(0);
    // The host reads the repository again after a sign-in; the confirmed push waits for it.
    await page.evaluate(() => startHeldGitRefresh());
    await confirm.getByRole('button', {name: '送る（push）', exact: true}).click();
    await page.evaluate(() => releaseHeldGitRefresh());
    await expect.poll(() => page.evaluate(() => remoteCalls.at(-1)?.write)).toBe(true);

    // Fetching goes on without another click.
    await page.evaluate(() => {remoteCalls.length = 0; configureSendPreview({kind: 'unknown', clean: true, connected: false});});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('.twgit-timeline-remote').getByRole('button', {name: '最新情報を取得（fetch）', exact: true}).click();
    await connection.getByRole('button', {name: 'GitHub に接続', exact: true}).click();
    await expect.poll(() => page.evaluate(() => remoteCalls.at(-1)?.write)).toBe(false);
    await expect(connection).toHaveCount(0);
});

test('PR creation asks to sign in and then reads the branches with the draft kept', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, pr: true, displayName: 'PRのログイン検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await page.evaluate(() => configurePRFixture());
    await page.evaluate(() => disconnectTestAccount());
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    const form = panel.getByRole('complementary', {name: 'PRの送信先と内容', exact: true});
    await form.getByLabel('PRのタイトル', {exact: true}).fill('下書き');
    await form.getByRole('button', {name: 'GitHub にログインして続ける', exact: true}).click();
    await page.getByRole('dialog', {name: 'リポジトリの GitHub 接続'}).getByRole('button', {name: 'GitHub に接続', exact: true}).click();
    await expect(form.getByLabel('取り込み先ブランチ', {exact: true})).toHaveValue('main');
    await expect(form.getByLabel('PRのタイトル', {exact: true})).toHaveValue('下書き');
    await expect(form.getByRole('button', {name: 'PRの内容を確認', exact: true})).toBeVisible();
});

test('receive controls respect a read-only host and push respects the connection write grant', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, writable: false});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await page.evaluate(() => configureSendPreview({kind: 'behind', clean: true}));
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const receive = panel.locator('.twgit-timeline-remote');
    await expect(receive.locator('[data-send-count="behind"]')).toHaveText('取り込み可能1件');
    await expect(receive.getByRole('button', {name: '最新情報を取得（fetch）', exact: true})).toBeEnabled();
    await expect(receive.getByRole('button', {name: '変更を取り込む（pull）', exact: true})).toBeDisabled();
    await page.evaluate(() => configureSendPreview({kind: 'unknown', write: false}));
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const push = panel.getByRole('button', {name: 'GitHubへ送る（push）', exact: true});
    await expect(push).toBeDisabled();
    await page.evaluate(() => configureSendPreview({kind: 'unknown', write: true}));
    await expect(push).toBeEnabled();
});

test('PR creation uses the shared timeline and three columns, preserves its draft and publishes the entire source head', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, pr: true, displayName: 'PR作成3カラムの検証作品'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('歩数を20歩に変更\n\n差分と全文ログを確認する。');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]')).toContainText('歩数を20歩に変更');
    await panel.getByRole('checkbox', {name: 'コミットに含める: notes.txt', exact: true}).check();
    await panel.getByLabel('コミットメッセージ').fill('メモを更新');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]')).toContainText('メモを更新');
    await page.evaluate(() => configurePRFixture());
    const before = await page.evaluate(() => inspectCommitSelection());
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    await timeline.getByRole('button', {name: '拡大', exact: true}).click();
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    await expect(timeline.locator('output')).toHaveText('125%');
    const region = panel.getByRole('region', {name: 'PRを作成', exact: true});
    const list = region.getByRole('complementary', {name: 'PRの対象コミット', exact: true});
    const center = region.getByRole('main', {name: 'コミットのログ・差分', exact: true});
    const form = region.getByRole('complementary', {name: 'PRの送信先と内容', exact: true});
    await expect(list.getByRole('button')).toHaveCount(2);
    await list.getByRole('button', {name: /歩数を20歩に変更/}).click();
    await expect(center.locator('.twgit-commit-message')).toContainText('差分と全文ログを確認する。');
    await expect(center.getByRole('list', {name: '変更ファイル', exact: true})).toContainText('project.source.json');
    await expect(region.getByRole('checkbox')).toHaveCount(0);
    await timeline.locator(`[data-timeline-oid="${before.initialHead}"]`).click();
    await expect(center).toContainText('このコミットは現在のPR対象に含まれません');
    await expect(list.getByRole('button')).toHaveCount(2);
    await list.getByRole('button', {name: /歩数を20歩に変更/}).click();
    await expect(form.getByLabel('取り込み先ブランチ', {exact: true})).toHaveValue('main');
    await form.getByLabel('PRのタイトル', {exact: true}).fill('歩数とメモを更新');
    await form.getByLabel('PRの説明', {exact: true}).fill('20歩への変更とメモの更新です。');
    const boxes = await Promise.all([list, center, form].map(element => element.boundingBox()));
    assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x + 1 && boxes[1].x + boxes[1].width <= boxes[2].x + 1);
    assert.equal(boxes[0].y, boxes[1].y);assert.equal(boxes[1].y, boxes[2].y);
    await workflow.getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    await expect(form.getByLabel('PRのタイトル', {exact: true})).toHaveValue('歩数とメモを更新');
    await expect(form.getByLabel('PRの説明', {exact: true})).toHaveValue('20歩への変更とメモの更新です。');
    await form.getByLabel('取り込み先ブランチ', {exact: true}).selectOption('feature');
    await expect(list.getByRole('button')).toHaveCount(0);
    await expect(form.getByRole('button', {name: 'PRの内容を確認', exact: true})).toBeDisabled();
    await form.getByLabel('取り込み先ブランチ', {exact: true}).selectOption('main');
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(form.getByLabel('PRの説明', {exact: true})).toHaveValue('20歩への変更とメモの更新です。');
    await timeline.getByRole('button', {name: '縮小', exact: true}).click();
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/pr-three-columns.png'});
    }
    await page.setViewportSize({width: 520, height: 420});
    const prepare = form.getByRole('button', {name: 'PRの内容を確認', exact: true});
    await prepare.scrollIntoViewIfNeeded();await expect(prepare).toBeInViewport();
    await page.setViewportSize({width: 1280, height: 900});
    await prepare.click();
    await expect(form).toContainText('PRの送信元ブランチ: tw-plus/pr-fixture');
    assert.equal((await page.evaluate(() => publicationCalls.find(call => call[0] === 'prepare')))[1], before.head);
    const afterPrepare = await page.evaluate(() => inspectCommitSelection());
    assert.equal(afterPrepare.head, before.head);assert.deepEqual(afterPrepare.index, before.index);assert.deepEqual(afterPrepare.changes, before.changes);
    await form.getByRole('button', {name: 'PRを作成', exact: true}).click();
    await expect(form.getByRole('link', {name: 'GitHubでPR #7を開く', exact: true})).toHaveAttribute('href', 'https://github.com/example/commit-selection/pull/7');
    const submits = await page.evaluate(() => publicationCalls.filter(call => call[0] === 'submit'));
    assert.equal(submits.length, 1);
    assert.deepEqual(submits[0][1], {base: 'main', title: '歩数とメモを更新', body: '20歩への変更とメモの更新です。', goal: 'pr'});
});

test('PR creation blocks unsent source commits, refreshes after sending and rechecks the source before preparing', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true, pr: true});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    await panel.locator('[data-git-element="code"]').locator('..').getByRole('checkbox').check();
    await panel.getByLabel('コミットメッセージ').fill('未送信の変更');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]')).toContainText('未送信の変更');
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    const form = panel.getByRole('complementary', {name: 'PRの送信先と内容', exact: true});
    await form.getByLabel('PRのタイトル', {exact: true}).fill('PRの下書き');
    const prepare = form.getByRole('button', {name: 'PRの内容を確認', exact: true});
    await expect(form).toContainText('この作業ブランチをGitHubへ送ってください');
    await expect(prepare).toBeDisabled();
    await form.getByRole('button', {name: 'GitHubへ送る画面へ', exact: true}).click();
    await page.evaluate(() => configurePRFixture());
    await workflow.getByRole('button', {name: 'PRを作成', exact: true}).click();
    await expect(form.getByLabel('PRのタイトル', {exact: true})).toHaveValue('PRの下書き');
    await expect(prepare).toBeEnabled();
    await page.evaluate(() => changeAdvertisedPRSource(false));
    await prepare.click();
    await expect(form.getByRole('alert')).toContainText('ブランチが変更されました');
    assert.equal((await page.evaluate(() => publicationCalls.filter(call => call[0] === 'prepare'))).length, 0);
    await page.evaluate(() => configurePRFixture());
    await page.evaluate(() => configureSendPreview({write: false}));
    await expect(prepare).toBeDisabled();
    await expect(form).toContainText('書き込みを許可してGitHubに接続してください');
});

test('post-merge reload records the project opened, independently of later checkout changes', async t => {
    const {page, panel} = await open(t, {locale: 'ja', merged: true});
    await panel.getByRole('button', {name: 'マージ', exact: true}).click();
    await panel.getByRole('complementary', {name: 'PR一覧', exact: true}).getByRole('button', {name: /#9/}).click();
    const status = panel.getByRole('region', {name: 'マージ後の反映'});
    const local = status.locator('dl > div').filter({has: page.getByText('手元のブランチ', {exact: true})});
    const opened = status.locator('dl > div').filter({has: page.getByText('Plus Editor で開いた版', {exact: true})});
    const reload = status.getByRole('button', {name: '作品を再読込'});
    const mergeOid = await page.evaluate(() => mergeCheckout.mergeOid);
    await expect(opened).toContainText('未照合');
    assert.equal(await page.evaluate(() => mergeCheckout.loadedSteps), '10');
    await reload.click();
    await expect(opened.locator('small')).toHaveAttribute('title', mergeOid);
    await expect(opened).toContainText('マージコミットと同じ版');
    assert.equal(await page.evaluate(() => mergeCheckout.loadedSteps), '20');
    await page.evaluate(() => rebindMergeCheckout());
    await expect(opened.locator('small')).toHaveAttribute('title', mergeOid);

    const later = await page.evaluate(() => advanceMergeCheckout());
    await expect(local.locator('small')).toHaveAttribute('title', later);
    await expect(opened.locator('small')).toHaveAttribute('title', mergeOid);
    await page.evaluate(() => {mergeCheckout.cancel = true;});
    await reload.click();
    await expect(reload).toBeEnabled();
    await expect(opened.locator('small')).toHaveAttribute('title', mergeOid);
    assert.equal(await page.evaluate(() => mergeCheckout.loadedSteps), '20');

    await page.evaluate(() => {mergeCheckout.cancel = false;});
    await reload.click();
    await expect(opened.locator('small')).toHaveAttribute('title', later);
    await expect(opened).toContainText('マージを含む後続版');
    assert.equal(await page.evaluate(() => mergeCheckout.loadedSteps), '30');
    await status.getByText('ブランチを整理する', {exact: true}).click();
    await expect(status.getByRole('link', {name: 'GitHubでPR用ブランチを確認'})).toHaveAttribute(
        'href', 'https://github.com/example/commit-selection/pull/9');
    await expect(status.getByText(/確認用ブランチ pr\/9/)).toBeVisible();
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await status.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/opened-version.png'});
    }
    await page.evaluate(() => notifyAnotherProjectLoad());
    await expect(opened).toContainText('未照合');
});

test('merge step shares the timeline and splitter, and history selection opens a read-only commit preview', async t => {
    const {page, panel} = await open(t, {locale: 'ja', displayName: 'マージ画面の共通履歴検証'});
    const workflow = panel.getByRole('list', {name: 'ローカル Git の表示'});
    await workflow.getByRole('button', {name: 'コミット', exact: true}).click();
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    await timeline.getByRole('button', {name: '拡大', exact: true}).click();
    const splitter = panel.getByRole('separator');
    await splitter.focus();await page.keyboard.press('ArrowDown');
    const ratio = await splitter.getAttribute('aria-valuenow');
    const before = await page.evaluate(() => inspectCommitSelection());
    await workflow.getByRole('button', {name: 'マージ', exact: true}).click();
    const region = panel.getByRole('region', {name: 'マージ', exact: true});
    await expect(timeline.locator('output')).toHaveText('125%');
    await expect(splitter).toHaveAttribute('aria-valuenow', ratio);
    await expect(region.getByRole('complementary', {name: 'PR一覧', exact: true})).toBeVisible();
    await expect(region.getByRole('complementary', {name: 'マージ条件と実行', exact: true})).toBeVisible();
    await expect(region.getByRole('button', {name: 'スカッシュしてマージ', exact: true})).toHaveCount(0);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/merge-common-timeline.png'});
    }
    await timeline.locator('[data-timeline-oid]').first().click();
    await expect(workflow.locator('[aria-current="step"]')).toContainText('コミット');
    await expect(panel.locator('.twgit-timeline-preview-changes')).toBeVisible();
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);assert.deepEqual(after.index, before.index);assert.deepEqual(after.changes, before.changes);
});

test('commits the code of one sprite and leaves the other changes of the project file uncommitted', async t => {
    const {page, panel} = await open(t, {locale: 'ja', twoSprites: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const row = name => panel.getByRole('checkbox', {name, exact: true});
    const state = row('コミットに含める: Cat: 状態: X 座標');
    await expect(state).toHaveAttribute('title', /実行しただけでも変わります/);
    await row('コミットに含める: Cat: コード: 1 か所').check();
    await expect(row('コミットに含める: Dog: コード: 1 か所')).not.toBeChecked();
    await expect(state).not.toBeChecked();
    if (process.env.TWGIT_SCREENSHOTS) {
        await panel.locator('[data-git-element="code"]').first().click();
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/partial-commit-ja.png'});
    }
    const working = await page.evaluate(() => readWorkingProject());
    await panel.getByLabel('コミットメッセージ').fill('ネコだけ');
    await panel.getByRole('button', {name: 'コミットの実行', exact: true}).click();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('コミット「ネコだけ」を履歴に追加しました。');
    const recorded = await page.evaluate(() => readRecordedProject());
    const steps = project => project.targets.slice(1).map(target => target.blocks.move.inputs.STEPS[1][1]);
    assert.deepEqual(steps(recorded), ['20', '10']);
    assert.equal(recorded.targets[1].x, 0);
    assert.equal(recorded.targets[1].costumes[0].md5ext, 'old.svg');
    assert.deepEqual(await page.evaluate(() => readWorkingProject()), working);
    await expect(row('コミットに含める: Cat: コード: 1 か所')).toHaveCount(0);
    await expect(row('コミットに含める: Dog: コード: 1 か所')).not.toBeChecked();
    assert.deepEqual((await page.evaluate(() => inspectCommitSelection())).committedPaths, ['project.source.json']);
});

test('plays the sound before and after a change, one at a time, and reads nothing before that', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sounds: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const sound = name => panel.locator('[data-git-element="sounds"]').filter({hasText: name});
    const button = name => panel.getByRole('button', {name, exact: true});
    const playing = () => page.evaluate(() => players.filter(player => !player.paused).length);
    await sound('Meow').click();
    await expect(panel.locator('[data-sound-version="before"]')).toContainText('30.0 秒');
    assert.deepEqual(await page.evaluate(() => [soundUrls.created, players.length]), [0, 0]);
    await button('再生: 変更前').focus();
    await page.keyboard.press('Enter');
    await expect(button('停止: 変更前')).toBeVisible();
    await expect.poll(playing).toBe(1);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/sound-comparison-ja.png'});
    }
    await button('再生: 変更後').click();
    await expect(button('再生: 変更前')).toBeVisible();
    await expect.poll(playing).toBe(1);
    // It ends by itself.
    await expect(button('再生: 変更後')).toBeVisible();
    await button('再生: 変更前').click();
    await expect(button('停止: 変更前')).toBeVisible();
    await button('停止: 変更前').click();
    await expect.poll(playing).toBe(0);
    await button('再生: 変更前').click();
    await expect(button('停止: 変更前')).toBeVisible();
    await sound('Gone').click();
    await expect.poll(playing).toBe(0);
    await expect(button('再生: 変更前')).toBeVisible();
    await expect(panel.locator('[data-sound-version="after"]')).toContainText('この版にはありません');
    await sound('Broken').click();
    await button('再生: 変更後').click();
    await expect(panel.locator('[data-sound-version="after"]').getByRole('alert')).toHaveText('このブラウザーでは、この音を再生できません。');
    await expect(panel.locator('.twgit-element-values')).toBeVisible();
    assert.deepEqual(await page.evaluate(() => soundUrls.created - soundUrls.revoked), 0);
});

for (const otherCommits of [2, 60]) test(`the timeline has the current branch only (${otherCommits} newer commits on another branch)`, async t => {
    const {page, panel} = await open(t, {locale: 'ja', otherCommits});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    // With 60, the first page of the history has no commit of the current branch.
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    await expect(timeline.locator('[data-current-head]')).toHaveCount(1);
    await expect(timeline.getByRole('button', {name: '以前のコミットを表示', exact: true})).toHaveCount(0);
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-timeline-oid][aria-label^="other"]').length), 0);
});

test('deleting a branch names only the branches that have its commits', async t => {
    const {page} = await open(t, {locale: 'ja', tabs: true, otherCommits: 1});
    await page.locator('#test-branch-menu').getByRole('button').click();
    await page.getByRole('menuitem', {name: 'ブランチを削除…', exact: true}).click();
    await page.getByRole('menuitem', {name: 'other を削除…', exact: true}).click();
    await expect(page.getByRole('dialog', {name: 'ブランチを削除'}))
        .toContainText('コミットはすべて origin/other に入っていますが、main には取り込まれていません。');
});

test('the history starts folded to one line, and unfolding it is remembered', async t => {
    const {page, panel} = await open(t, {locale: 'ja', timeline: false});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const timeline = panel.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    const toggle = timeline.getByRole('button', {name: '履歴', exact: true});
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(0);
    await expect(timeline.locator('.twgit-timeline-latest strong')).not.toBeEmpty();
    assert.ok((await timeline.boundingBox()).height < 50);
    await expect(panel.getByRole('separator')).toHaveCount(0);
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/panel-folded.png'});
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    assert.equal(await page.evaluate(() => localStorage.getItem('turbowarp-plus-git:timeline-open')), '1');
});

test('a project that finishes loading while the repository is read does not unbind it', async t => {
    const {page, panel} = await open(t, {locale: 'ja', merged: true});
    const unbound = panel.getByText('既存の Git リポジトリを選び', {exact: false});
    await page.evaluate(() => clearGitTestRepository());
    await expect(unbound).toBeVisible();
    // Opening the project of a second tab loads it again, after the folder was already handed to the panel.
    await page.evaluate(() => startHeldGitBinding());
    await page.evaluate(() => {notifyAnotherProjectLoad(); releaseHeldGitRefresh();});
    assert.equal(await page.evaluate(() => heldGitBinding), true);
    await expect(unbound).toHaveCount(0);

    // A repository that the host left meanwhile stays unbound.
    await page.evaluate(() => clearGitTestRepository());
    await page.evaluate(() => startHeldGitBinding());
    await page.evaluate(() => {notifyAnotherProjectLoad(); clearGitTestRepository(); releaseHeldGitRefresh();});
    assert.equal(await page.evaluate(() => heldGitBinding), false);
    await expect(unbound).toBeVisible();
});

test('marks each change as modified, added, untracked or deleted, by letter and color', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sounds: true});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const mark = row => row.locator('.twgit-change-mark');
    const sound = name => panel.locator('[data-git-element="sounds"]').filter({hasText: name});
    const rows = [[panel.locator('[data-git-element="code"]'), 'M', '変更'], [sound('Meow'), 'M', '変更'],
        [sound('Broken'), 'A', '追加'], [sound('Gone'), 'D', '削除'], [panel.locator('.twgit-file-entry').filter({hasText: 'notes.txt'}).first(), 'M', '変更']];
    const colors = {};
    for (const [row, letter, title] of rows) {
        await expect(mark(row)).toHaveText(letter);
        await expect(mark(row)).toHaveAttribute('title', title);
        const color = await mark(row).evaluate(node => getComputedStyle(node).backgroundColor);
        assert.equal(colors[letter] ??= color, color);
        assert.deepEqual(await mark(row).evaluate(node => [node.offsetWidth, node.offsetHeight]), [20, 20]);
    }
    assert.equal(new Set(Object.values(colors)).size, 3);
    // The letter is for the eye; the row keeps its name for screen readers.
    await expect(panel.getByRole('button', {name: /^コード: 1 か所/})).toBeVisible();
    await panel.getByText('ファイル単位の一覧', {exact: true}).click();
    await expect(mark(panel.locator('.twgit-file-entry').filter({hasText: 'assets/broken.wav'}))).toHaveText('U');
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/change-marks-ja.png'});
});

test('the branch, the chosen point, its list and the chosen row read as parts of one another', async t => {
    const {page, panel} = await open(t, {locale: 'ja'});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const path = panel.getByRole('navigation', {name: '表示している変更の位置'}).getByRole('listitem');
    const color = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);
    const timeline = panel.locator('.twgit-timeline'), working = timeline.getByRole('button', {name: '未コミットの変更: 3', exact: true});
    await expect(timeline.getByRole('group', {name: 'ブランチ', exact: true})).toContainText('main');
    await expect(path).toHaveText(['main', '未コミットの変更（3件）']);
    await expect(working).toHaveAttribute('aria-pressed', 'true');
    // The chosen point opens into the list below, and stands over it.
    const stem = await timeline.locator('.twgit-timeline-stem').boundingBox(), dot = await working.boundingBox();
    assert.ok(Math.abs(stem.x + stem.width / 2 - dot.x - dot.width / 2) < 2);
    assert.ok(Math.abs(stem.y + stem.height - (await timeline.boundingBox()).y - (await timeline.boundingBox()).height) < 2);
    assert.equal(await color(timeline.locator('.twgit-timeline-stem')), await color(panel.locator('.twgit-content > aside')));
    // The chosen row has the color of its details and reaches them.
    const row = panel.locator('[data-git-element="code"]').locator('..'), main = panel.locator('.twgit-content > main');
    await row.locator('.twgit-file').click();
    await expect(path).toHaveText(['main', '未コミットの変更（3件）', 'Cat: コード: 1 か所']);
    assert.equal(await color(row), await color(main));
    assert.notEqual(await color(main), await color(panel.locator('.twgit-content > aside')));
    const rowBox = await row.boundingBox(), mainBox = await main.boundingBox();
    assert.ok(Math.abs(rowBox.x + rowBox.width - mainBox.x) < 1.5);
    await working.press('ArrowLeft');
    await page.keyboard.press('Enter');
    await expect(path.nth(1)).toContainText('Import project');
    await expect(working).toHaveAttribute('aria-pressed', 'false');
    await working.click();
    await expect(path.nth(1)).toHaveText('未コミットの変更（3件）');
});

test('discarding is offered beside the change, away from the list and from the button used all the time', async t => {
    const {page, panel} = await open(t, {locale: 'ja', timeline: false});
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'コミット', exact: true}).click();
    const list = panel.locator('.twgit-commit-changes'), actions = panel.locator('.twgit-diff-actions');
    // Nothing in the list discards; the ways for several changes stay folded below it.
    await expect(list.getByRole('button', {name: /破棄/u})).toHaveCount(0);
    await list.locator('.twgit-file-entry').filter({hasText: 'notes.txt'}).first().click();
    const discard = actions.getByRole('button', {name: '変更を破棄…'}), include = actions.getByRole('button', {name: 'コミットに含める'});
    await expect(discard).toBeEnabled();
    const [away, near] = [await discard.boundingBox(), await include.boundingBox()];
    assert.ok(near.x - away.x - away.width > 60, `${JSON.stringify(away)} ${JSON.stringify(near)}`);
    if (process.env.TWGIT_SCREENSHOTS) await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/discard-place-ja.png'});
    await discard.click();
    const dialog = page.getByRole('dialog', {name: '変更を破棄', exact: true});
    await expect(dialog).toContainText('notes.txt');
    await dialog.getByRole('button', {name: 'キャンセル', exact: true}).click();
    await expect(list.getByText('notes.txt')).toHaveCount(1);
});

for (const otherCommits of [2, 60]) test(`a commit chosen in the side history or on the timeline is chosen in both (${otherCommits} commits on another branch)`, async t => {
    const {page} = await open(t, {locale: 'ja', sideHistory: true, tabs: true, otherCommits});
    const side = page.locator('.twgit-history-view');
    const timeline = page.getByRole('region', {name: 'コミット履歴のタイムライン', exact: true});
    const row = text => side.locator('.twgit-graph-commit').filter({hasText: text});
    const pressed = side.locator('.twgit-graph-commit[aria-pressed="true"]');
    const path = page.locator('.twgit-scope-path');
    await expect(row(`other ${otherCommits}`).first()).toBeVisible();
    await expect(pressed).toHaveCount(0);

    // A commit of another branch brings that branch's timeline, and says that it is only shown.
    await row(`other ${otherCommits}`).first().click();
    await expect(timeline.locator('.twgit-current-branch[data-viewed] code')).toHaveText('other');
    await expect(timeline.locator('.twgit-viewed-note')).toHaveText('表示中（作業中は main）');
    await expect(timeline.locator('[data-timeline-oid][aria-pressed="true"]')).toHaveAttribute('aria-label', new RegExp(`^other ${otherCommits},`));
    await expect(timeline.locator('[data-working-changes]')).toHaveCount(0);
    await expect(path.locator('[data-scope="branch"]')).toHaveText('other');
    await expect(pressed).toHaveAttribute('aria-label', new RegExp(`^other ${otherCommits},`));

    // The timeline moves the row chosen at the side, without unfolding its log.
    await timeline.locator('[data-timeline-oid][aria-label^="other 1,"]').click();
    await expect(pressed).toHaveCount(1);
    await expect(pressed).toHaveAttribute('aria-label', /^other 1,/);
    await expect(pressed).toHaveAttribute('aria-expanded', 'false');
    await expect(pressed).toBeInViewport();
    const mark = rows => rows.first().evaluate(row => getComputedStyle(row).backgroundColor);
    assert.notEqual(await mark(pressed), await mark(side.locator('.twgit-graph-commit[aria-pressed="false"]')));

    // The commit that both branches have stays on the branch being looked at.
    const shared = await page.evaluate(() => sharedCommit);
    await timeline.locator(`[data-timeline-oid="${shared}"]`).click();
    await expect(pressed).toHaveAttribute('data-oid', shared);
    await expect(timeline.locator('.twgit-current-branch[data-viewed] code')).toHaveText('other');

    // Going back to the uncommitted changes brings the current branch and leaves nothing chosen at the side.
    await timeline.getByRole('button', {name: '作業中の変更へ戻る', exact: true}).click();
    await expect(timeline.locator('.twgit-current-branch code')).toHaveText('main');
    await expect(timeline.locator('.twgit-viewed-note')).toHaveCount(0);
    await expect(timeline.locator('[data-working-changes] button')).toHaveAttribute('aria-pressed', 'true');
    await expect(pressed).toHaveCount(0);
    // Chosen at the side, it is on the current branch.
    await side.locator(`[data-oid="${shared}"]`).click();
    await expect(path.locator('[data-scope="branch"]')).toHaveText('main');
    await expect(timeline.locator(`[data-timeline-oid="${shared}"]`)).toHaveAttribute('aria-pressed', 'true');
});

test('the GitHub destination is set, changed and detached in the send view', async t => {
    const {page, panel} = await open(t, {locale: 'ja', sync: true});
    const shot = async name => {
        if (!process.env.TWGIT_SCREENSHOTS) return;
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/${name}.png`});
    };
    await page.evaluate(() => forgetOrigin());
    const before = await page.evaluate(() => inspectCommitSelection());
    await panel.getByRole('list', {name: 'ローカル Git の表示'}).getByRole('button', {name: 'GitHubへ送る', exact: true}).click();
    const destination = panel.getByRole('complementary', {name: '送信先と実行', exact: true});
    const push = destination.getByRole('button', {name: 'GitHubへ送る（push）', exact: true});
    await expect(destination).toContainText('まだ GitHub の送信先がありません');
    await expect(push).toHaveCount(0);
    await shot('origin-none');
    // With no commit chosen, the middle column is on the same ground as those beside it.
    const grounds = await panel.locator('.twgit-send-layout > *').evaluateAll(columns => columns.map(column => getComputedStyle(column).backgroundColor));
    assert.equal(grounds.length, 3);
    assert.equal(new Set(grounds).size, 1, grounds.join());
    await destination.getByRole('button', {name: '送信先を設定…', exact: true}).click();
    const dialog = page.getByRole('dialog', {name: 'GitHub の送信先を設定', exact: true});
    const url = dialog.getByLabel('GitHub のリポジトリの URL');
    await expect(url).toBeFocused();
    const set = dialog.getByRole('button', {name: '送信先に設定', exact: true});
    await expect(set).toBeDisabled();
    await expect(dialog.getByRole('link', {name: 'GitHub で新しいリポジトリを作る'})).toHaveAttribute('href', 'https://github.com/new');
    await url.fill('git@github.com:example/next.git');
    await expect(dialog.getByRole('status')).toContainText('https://github.com/');
    await expect(set).toBeDisabled();
    await url.fill('https://github.com/example/next');
    await expect(dialog.getByRole('status')).toBeEmpty();
    await shot('origin-set');
    await url.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(destination.getByRole('link', {name: 'example/next'})).toBeVisible();
    await expect(panel.locator('[data-git-snackbar]').getByRole('status')).toHaveText('GitHub の送信先を example/next に設定しました。');
    await expect(push).toBeVisible();
    await expect(destination.locator('[data-send-count="ahead"] dd').first()).toHaveText('未確認');

    // Changing shows both places, and is refused for the present one.
    await destination.getByRole('button', {name: '送信先の設定', exact: true}).click();
    await destination.getByRole('button', {name: '送信先を変更…', exact: true}).click();
    const change = page.getByRole('dialog', {name: 'GitHub の送信先を変更', exact: true});
    await change.getByLabel('GitHub のリポジトリの URL').fill('https://github.com/Example/Next.git');
    await expect(change.getByRole('status')).toHaveText('今の送信先と同じです。');
    await expect(change.getByRole('button', {name: '変更する', exact: true})).toBeDisabled();
    await change.getByLabel('GitHub のリポジトリの URL').fill('https://github.com/example/moved');
    await expect(change.locator('.twgit-origin-change dd')).toHaveText(['example/next', 'example/moved']);
    await shot('origin-change');
    await change.getByRole('button', {name: '変更する', exact: true}).click();
    await expect(destination.getByRole('link', {name: 'example/moved'})).toBeVisible();

    // Detaching asks first, and touches neither the commits nor the changes.
    await destination.getByRole('button', {name: '送信先の設定', exact: true}).click();
    const detach = destination.getByRole('button', {name: 'GitHub から切り離す…', exact: true});
    await detach.click();
    const ask = page.getByRole('dialog', {name: 'この作品を GitHub から切り離す', exact: true});
    await expect(ask).toContainText('example/moved');
    await shot('origin-detach');
    await ask.getByRole('button', {name: 'キャンセル', exact: true}).click();
    await expect(destination.getByRole('link', {name: 'example/moved'})).toBeVisible();
    await detach.click();
    await ask.getByRole('button', {name: '切り離す', exact: true}).click();
    await expect(destination).toContainText('まだ GitHub の送信先がありません');
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.deepEqual([after.head, after.changes, after.index], [before.head, before.changes, before.index]);
});
