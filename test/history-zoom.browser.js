import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function open(t, locale = 'ja') {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./commit-selection-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 780, height: 620}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(server.url);
    await page.evaluate(locale => mountCommitSelection({locale, sideHistory: true, displayName: '履歴ズームの検証作品'}), locale);
    const side = page.locator('#external-history');
    return {page, side};
}

test('external history zoom scales rows and lanes, keeps the visible commit anchored and respects limits', async t => {
    const {page, side} = await open(t);
    await page.evaluate(() => populateHistory());
    const rows = side.locator('.twgit-graph-commit');
    await expect(rows).toHaveCount(50);
    const controls = side.getByRole('group', {name: '履歴の拡大率', exact: true});
    const plus = controls.getByRole('button', {name: '履歴を拡大', exact: true});
    const minus = controls.getByRole('button', {name: '履歴を縮小', exact: true});
    await expect(controls.locator('output')).toHaveText('100%');
    const before = await page.evaluate(() => inspectCommitSelection());
    const originalRow = await rows.first().boundingBox(), originalLane = await side.locator('.twgit-graph-lanes').first().boundingBox();
    await side.evaluate(element => {element.scrollTop = 500;});
    const anchor = await side.evaluate(element => {
        const top = element.getBoundingClientRect().top;
        const bottom = element.getBoundingClientRect().bottom;
        const row = [...element.querySelectorAll('[data-oid]')].find(row => {
            const box = row.getBoundingClientRect();return box.bottom > top && box.top < bottom;
        });
        return {oid: row.dataset.oid, top: row.getBoundingClientRect().top};
    });
    await plus.click();
    await expect(controls.locator('output')).toHaveText('125%');
    const textHeight = () => rows.first().locator('.twgit-graph-subject').evaluate(element => {
        const text = [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
        const range = document.createRange();range.selectNode(text);
        return range.getBoundingClientRect().height;
    });
    const maximumTextHeight = await textHeight();
    assert.ok(Math.abs((await rows.first().boundingBox()).height / originalRow.height - 1.25) < .02);
    assert.ok(Math.abs((await side.locator('.twgit-graph-lanes').first().boundingBox()).height / originalLane.height - 1.25) < .02);
    assert.ok(Math.abs((await side.locator(`[data-oid="${anchor.oid}"]`).boundingBox()).y - anchor.top) < 3);
    await expect(plus).toBeInViewport();
    assert.equal(await plus.evaluate(element => element === document.activeElement), true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await minus.focus();await page.keyboard.press('Enter');
    await expect(controls.locator('output')).toHaveText('100%');
    while (await minus.isEnabled()) await minus.click();
    await expect(controls.locator('output')).toHaveText('50%');
    while (await plus.isEnabled()) await plus.click();
    await expect(controls.locator('output')).toHaveText('300%');
    assert.ok(await textHeight() <= maximumTextHeight + 1, 'history text stops growing above 125%');
    assert.ok(Math.abs((await side.locator('.twgit-graph-lanes').first().boundingBox()).height / originalLane.height - 3) < .02);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await side.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/external-history-capped-text-300.png'});
    }
    await expect(minus).toBeInViewport();
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);assert.deepEqual(after.index, before.index);assert.deepEqual(after.changes, before.changes);
});

test('external history zoom preserves expanded logs, selection, search and pagination and remains keyboard usable', async t => {
    const {page, side} = await open(t, 'en');
    await page.evaluate(() => populateHistory());
    const rows = side.locator('.twgit-graph-commit');
    await expect(rows).toHaveCount(50);
    await rows.first().click();
    const panel = page.getByRole('dialog', {name: 'Local Git', exact: true});
    await expect(panel).toBeVisible();
    await panel.locator(':scope > header').getByRole('button', {name: 'Close', exact: true}).click();
    const first = rows.first();
    const oid = await first.getAttribute('data-oid');
    const controls = side.getByRole('group', {name: 'History zoom', exact: true});
    const plus = controls.getByRole('button', {name: 'Zoom history in', exact: true});
    await plus.focus();await page.keyboard.press('Space');
    await expect(controls.locator('output')).toHaveText('125%');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toHaveAttribute('aria-expanded', 'true');
    await expect(side.locator('.twgit-graph-record .twgit-commit-message').first()).toContainText('全文ログ 60');
    await page.evaluate(() => renderSideHistory('履歴ズーム 60'));
    await expect(rows).toHaveCount(1);
    await expect(controls.locator('output')).toHaveText('125%');
    await expect(rows.first()).toHaveAttribute('data-oid', oid);
    await page.evaluate(() => renderSideHistory());
    await side.locator('.twgit-graph-more').click();
    await expect(rows).toHaveCount(61);
    await expect(controls.locator('output')).toHaveText('125%');
    await side.evaluate(element => {element.scrollTop = 0;});
    await side.locator('.twgit-graph-menu-button').first().click();
    await expect(side.getByRole('menu')).toBeVisible();
    await expect(side.getByRole('menu').locator('[role="menuitem"]:not(:disabled):focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(side.getByRole('menu')).toHaveCount(0);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await side.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/external-history-zoom-125.png'});
    }
    await side.evaluate(element => {element.style.width = '220px';});
    await expect(plus).toBeInViewport();
    await controls.getByRole('button', {name: 'Zoom history out', exact: true}).click();
    await expect(controls.locator('output')).toHaveText('100%');
});

test('the zoom controls show in the corner only with the pointer or the focus, and Ctrl+wheel zooms', async t => {
    const {page, side} = await open(t);
    await page.evaluate(() => populateHistory());
    await expect(side.locator('.twgit-graph-commit')).toHaveCount(50);
    const controls = side.getByRole('group', {name: '履歴の拡大率', exact: true});
    const plus = controls.getByRole('button', {name: '履歴を拡大', exact: true});
    await page.mouse.move(770, 610);
    await expect(controls).toHaveCSS('opacity', '0');
    const box = await side.boundingBox();
    await page.mouse.move(box.x + 100, box.y + 200);
    await expect(controls).toHaveCSS('opacity', '1');
    const corner = await controls.boundingBox();
    assert.ok(box.x + box.width - corner.x - corner.width < 32 && box.y + box.height - corner.y - corner.height < 24, JSON.stringify({box, corner}));
    // The row under the pointer stays there. A wheel without Ctrl scrolls.
    await side.evaluate(element => {element.scrollTop = 500;});
    const under = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest('.twgit-graph-row').querySelector('[data-oid]').dataset.oid, [box.x + 100, box.y + 200]);
    const oid = await under();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -20);
    await page.keyboard.up('Control');
    await expect(controls.locator('output')).toHaveText('122%');
    assert.equal(await under(), oid);
    await page.mouse.wheel(0, 40);
    await expect(controls.locator('output')).toHaveText('122%');
    // Away from the history, only the zoom is told.
    await page.mouse.move(770, 610);
    await expect(controls).toHaveCSS('opacity', '0.8');
    await expect(plus).toHaveCSS('opacity', '0');
    await plus.focus();
    await expect(controls).toHaveCSS('opacity', '1');
    await expect(plus).toHaveCSS('opacity', '1');
    // At the end, the controls are below the last row and cover nothing.
    await side.evaluate(element => {element.scrollTop = element.scrollHeight;});
    const last = await side.locator('.twgit-graph-more').boundingBox();
    assert.ok(last.y + last.height <= (await controls.boundingBox()).y + 1);
});

test('many parallel branches scroll sideways and leave the messages readable', async t => {
    const {page, side} = await open(t);
    const first = side.locator('.twgit-graph-commit').first();
    await expect(first).toBeVisible();
    assert.equal(await side.evaluate(element => element.scrollWidth - element.clientWidth), 0);
    await page.evaluate(() => populateParallelBranches(16));
    await expect(side.locator('.twgit-graph-commit')).toHaveCount(17);
    assert.ok((await first.boundingBox()).width >= 165, String((await first.boundingBox()).width));
    assert.ok(await side.evaluate(element => element.scrollWidth - element.clientWidth) > 80);
    const badge = await side.locator('.twgit-graph-ref').first().boundingBox();
    assert.ok(badge.width < (await first.boundingBox()).width - 30);
    const box = await side.boundingBox();
    await page.mouse.move(box.x + 100, box.y + 200);
    const controls = side.getByRole('group', {name: '履歴の拡大率', exact: true});
    for (const left of [0, 1000]) {
        await side.evaluate((element, left) => {element.scrollLeft = left;}, left);
        await expect(controls).toBeInViewport({ratio: 1});
        const corner = await controls.boundingBox();
        assert.ok(box.x + box.width - corner.x - corner.width < 32, JSON.stringify({left, box, corner}));
    }
    await side.locator('.twgit-graph-menu-button').first().click();
    await expect(side.getByRole('menu')).toBeInViewport({ratio: 1});
});
