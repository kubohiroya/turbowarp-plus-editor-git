import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function open(t) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./merge-screen-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close();await server.close();});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    const errors = [];page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(server.url);await page.evaluate(() => mountMergeScreen());
    const picker = page.getByRole('complementary', {name: 'PR一覧', exact: true});
    const center = page.getByRole('main', {name: 'PRの変更内容', exact: true});
    const action = page.getByRole('complementary', {name: 'マージ条件と実行', exact: true});
    await expect(picker.getByRole('button')).toHaveCount(3);
    return {page, picker, center, action};
}

test('merge screen separates PR list, reviewed changes and guarded merge action into three columns', async t => {
    const {page, picker, center, action} = await open(t);
    await expect(action).toContainText('プルリクエストを選ぶ');
    await picker.getByRole('button', {name: /#7/}).click();
    await expect(center.locator('.twgit-merge-text-files')).toContainText('-{"steps":20}');
    await expect(center.locator('.twgit-merge-text-files')).toContainText('+{"steps":30}');
    await expect(action).toContainText('CI 成功');await expect(action).toContainText('承認済み');
    await expect(action).toContainText('feature-7');await expect(action).toContainText('main');
    const merge = action.getByRole('button', {name: 'スカッシュしてマージ', exact: true});
    await expect(merge).toBeVisible();
    const boxes = await Promise.all([picker, center, action].map(element => element.boundingBox()));
    assert.ok(boxes[0].x + boxes[0].width <= boxes[1].x + 1 && boxes[1].x + boxes[1].width <= boxes[2].x + 1);
    assert.equal(boxes[0].y, boxes[1].y);assert.equal(boxes[1].y, boxes[2].y);
    await expect(center.getByRole('button', {name: 'GitHubからPR情報を読み直す', exact: true})).toHaveCount(0);
    await center.getByRole('tab', {name: 'コミット', exact: true}).click();
    await center.locator('.twgit-commit-accordion > summary').click();
    await expect(center.locator('.twgit-commit-message')).toContainText('変更前20歩、変更後30歩。');
    await expect(merge).toBeVisible();
    await center.getByRole('tab', {name: /変更ファイル/}).click();
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await page.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/merge-three-columns.png'});
    }
    // The merge asks in the shared dialog frame; Cancel leaves the PR as it is.
    const ask = page.getByRole('dialog', {name: 'スカッシュしてマージ', exact: true});
    await merge.click();await ask.getByRole('button', {name: 'キャンセル', exact: true}).click();
    await expect(ask).toHaveCount(0);
    assert.equal(await page.evaluate(() => mergeFixture.mergeCalls.length), 0);
    await merge.click();
    await expect(ask).toContainText('feature-7 @ ' + 'b'.repeat(12));
    await ask.getByRole('button', {name: 'スカッシュしてマージ', exact: true}).click();await expect(action.getByRole('status')).toHaveText('マージ済み');
    const calls = await page.evaluate(() => mergeFixture.mergeCalls);
    assert.deepEqual(calls, [{remote: 'https://github.com/fixture/work.git', expected: {
        number: 7, head: 'feature-7', base: 'main', headOid: 'b'.repeat(40), baseOid: 'a'.repeat(40),
        diffDigest: 'c'.repeat(64), allowNoChecks: false}}]);
    await expect(merge).toHaveCount(0);
});

test('merge stays blocked for unverified or failing conditions and when source revisions do not match', async t => {
    const {page, picker, action} = await open(t);
    await picker.getByRole('button', {name: /#7/}).click();
    const merge = action.getByRole('button', {name: 'スカッシュしてマージ', exact: true});
    await expect(merge).toBeVisible();
    const refresh = action.getByRole('button', {name: 'GitHubからPR情報を読み直す', exact: true});
    for (const conditions of [{checks: 'failed'}, {checks: 'pending'}, {checks: 'unknown'},
        {checks: 'passed', review: 'required'}, {review: 'changesRequested'}, {review: 'approved', mergeable: 'conflicting'},
        {mergeable: 'ready', diffDigest: null}, {diffDigest: 'c'.repeat(64), downstackOpen: true},
        {downstackOpen: false, draft: true}, {draft: false, mismatch: true}, {mismatch: false, unavailable: true}]) {
        await page.evaluate(value => configureMergeScreen(value), conditions);await refresh.click();
        await expect(merge).toHaveCount(0);
    }
    await page.evaluate(() => configureMergeScreen({unavailable: false}));await refresh.click();
    await expect(merge).toBeVisible();
    await picker.getByRole('button', {name: /#8/}).click();
    await expect(action).toContainText('CI 失敗');await expect(merge).toHaveCount(0);
    await picker.getByRole('button', {name: /#9/}).click();
    await expect(action).toContainText('マージ済み');await expect(merge).toHaveCount(0);
    await picker.getByRole('button', {name: /#7/}).click();await expect(merge).toBeVisible();
    await page.evaluate(() => configureMergeScreen({write: false}));
    await expect(action).toContainText('書き込みの許可が必要');await expect(merge).toHaveCount(0);
    await page.evaluate(() => configureMergeScreen({connected: false}));
    await expect(merge).toHaveCount(0);
    assert.equal(await page.evaluate(() => mergeFixture.mergeCalls.length), 0);
});

test('no-check approval, uncertain results and compact layout keep the existing merge safeguards', async t => {
    const {page, picker, action} = await open(t);
    await picker.getByRole('button', {name: /#7/}).click();
    const refresh = action.getByRole('button', {name: 'GitHubからPR情報を読み直す', exact: true});
    await page.evaluate(() => configureMergeScreen({checks: 'absent', error: true}));await refresh.click();
    const merge = action.getByRole('button', {name: 'スカッシュしてマージ', exact: true});
    await expect(merge).toBeVisible();
    await page.setViewportSize({width: 520, height: 420});
    await merge.scrollIntoViewIfNeeded();await expect(merge).toBeInViewport();
    const ask = page.getByRole('dialog', {name: 'スカッシュしてマージ', exact: true});
    await merge.click();await expect(ask).toContainText('CI チェックなし');
    await ask.getByRole('button', {name: 'スカッシュしてマージ', exact: true}).click();await expect(action.getByRole('alert')).toContainText('マージ結果を確認できません');
    await expect(merge).toHaveCount(0);
    assert.equal((await page.evaluate(() => mergeFixture.mergeCalls))[0].expected.allowNoChecks, true);
    await page.evaluate(() => configureMergeScreen({error: false, response: 'accepted', checks: 'passed'}));await refresh.click();
    await expect(merge).toBeVisible();await merge.click();
    await ask.getByRole('button', {name: 'スカッシュしてマージ', exact: true}).click();
    await expect(action.getByRole('status')).toHaveText('マージをリクエストしました。');
    await expect(merge).toHaveCount(0);
});


test('a merged PR shows its target and compares the local version without modifying it', async t => {
    const {page, picker, action} = await open(t);
    await picker.getByRole('button', {name: /#9/}).click();
    const status = action.getByRole('region', {name: 'マージ後の反映'});
    await expect(status).toContainText('取り込み先main');
    await expect(status.locator('code[title]')).toHaveAttribute('title', '1'.repeat(40));
    await expect(status.getByRole('link')).toHaveAttribute('href', 'https://github.com/fixture/work/pull/9/checks');
    await expect(status.getByRole('status')).toContainText('まだマージコミットが含まれていません');
    const reload = status.getByRole('button', {name: '作品を再読込'});
    await expect(reload).toHaveCount(0);
    await page.evaluate(() => configureMergeScreen({localBranch: 'feature-9', localHead: '1'.repeat(40)}));
    await expect(status).toContainText('取り込み先のブランチに切り替えてください');
    await expect(reload).toHaveCount(0);
    await page.evaluate(() => configureMergeScreen({localBranch: 'main', dirty: true}));
    await expect(status.getByRole('status')).toHaveText('手元はマージコミットと同じ版です。');
    await expect(reload).toBeDisabled();
    await expect(status).toContainText('未保存・未コミットの変更を整理');
    await page.evaluate(() => configureMergeScreen({localHead: '2'.repeat(40), dirty: false}));
    await expect(status.getByRole('status')).toContainText('現在はその後の版です');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await status.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/post-merge-status.png'});
    }
    await reload.click();
    assert.equal(await page.evaluate(() => mergeFixture.reloads), 1);
    const refresh = action.getByRole('button', {name: 'GitHubからPR情報を読み直す', exact: true});
    await page.evaluate(() => configureMergeScreen({mergeOid: false}));
    await refresh.click();
    await expect(status).toContainText('マージコミットを取得できませんでした');
    await expect(reload).toHaveCount(0);
    await page.evaluate(() => configureMergeScreen({closed: true}));
    await picker.getByRole('button', {name: /#7/}).click();
    await expect(action).toContainText('クローズ済み');
    await expect(status).toHaveCount(0);
    assert.equal(await page.evaluate(() => mergeFixture.mergeCalls.length), 0);
});

test('viewing merge conditions and editing a draft require no review grant', async t => {
    const {page, picker, center} = await open(t);
    await picker.getByRole('button', {name: /#7/}).click();
    await center.locator('details:has([data-git-review-composer]) > summary').click({timeout: 6000});
    await center.getByRole('textbox', {name: '全体のコメント'}).fill('歩数を確認しました。');
    assert.deepEqual(await page.evaluate(() => mergeFixture.reviewRequests), []);
    await center.getByRole('button', {name: 'レビューを送信', exact: true}).click();
    assert.deepEqual(await page.evaluate(() => mergeFixture.reviewRequests), ['https://github.com/fixture/work.git']);
    assert.deepEqual(await page.evaluate(() => mergeFixture.mergeCalls), []);
});
