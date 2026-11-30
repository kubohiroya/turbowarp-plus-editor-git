import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function open(t) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./commit-selection-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close();await server.close();});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    await page.goto(server.url);
    await page.evaluate(() => mountCommitSelection({locale: 'ja', sync: true}));
    const timeline = page.locator('.twgit-timeline:visible');
    const controls = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    return {page, timeline, controls, viewport: timeline.locator('.twgit-timeline-viewport')};
}

test('timeline buttons visibly scale a single commit, its caption and date while keeping controls and Git state unchanged', async t => {
    const {page, timeline, controls} = await open(t);
    const before = await page.evaluate(() => inspectCommitSelection());
    const point = timeline.locator('[data-timeline-oid]');
    const date = timeline.locator('.twgit-timeline-date');
    const dotWidth = (await point.locator('.twgit-timeline-dot').boundingBox()).width;
    const captionHeight = () => point.locator('.twgit-timeline-subject').evaluate(element => {
        const range = document.createRange();range.selectNodeContents(element);
        return range.getBoundingClientRect().height;
    });
    const originalCaptionHeight = await captionHeight();
    const dateWidth = (await date.boundingBox()).width;
    const controlsHeight = (await controls.boundingBox()).height;
    await controls.getByRole('button', {name: '拡大', exact: true}).click();
    await expect(controls.locator('output')).toHaveText('125%');
    assert.ok((await point.locator('.twgit-timeline-dot').boundingBox()).width > dotWidth * 1.2);
    assert.ok(await captionHeight() > originalCaptionHeight * 1.2);
    assert.ok((await date.boundingBox()).width > dateWidth * 1.2);
    assert.equal((await controls.boundingBox()).height, controlsHeight);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await timeline.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-zoom-125.png'});
    }
    await controls.getByRole('button', {name: '縮小', exact: true}).click();
    await expect(controls.locator('output')).toHaveText('100%');
    assert.ok(Math.abs((await date.boundingBox()).width - dateWidth) < 1);
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);
    assert.deepEqual(after.index, before.index);
    assert.deepEqual(after.changes, before.changes);
});

test('trackpad pinch zooms the timeline and leaves ordinary scrolling alone', async t => {
    const {page, timeline, controls, viewport} = await open(t);
    const before = await page.evaluate(() => inspectCommitSelection());
    const bounds = await viewport.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -40);
    await page.keyboard.up('Control');
    await expect(controls.locator('output')).not.toHaveText('100%');
    const value = await controls.locator('output').textContent();
    const prevented = await viewport.evaluate(element => {
        const event = new WheelEvent('wheel', {bubbles: true, cancelable: true, deltaY: 40});
        element.dispatchEvent(event);
        return event.defaultPrevented;
    });
    assert.equal(prevented, false);
    await expect(controls.locator('output')).toHaveText(value);
    assert.equal(await timeline.locator('[data-timeline-oid]').count(), 1);
    const after = await page.evaluate(() => inspectCommitSelection());
    assert.equal(after.head, before.head);
    assert.deepEqual(after.index, before.index);
});

for (const kind of ['touch', 'gesture']) test(`${kind} pinch changes the timeline scale and respects its limits`, async t => {
    const {timeline, controls, viewport} = await open(t);
    const pinch = scale => viewport.evaluate((element, {kind, scale}) => {
        const box = element.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        const send = (name, distance) => {
            let event;
            if (kind === 'touch') {
                const touches = [x - distance / 2, x + distance / 2].map((clientX, identifier) =>
                    new Touch({identifier, target: element, clientX, clientY: y}));
                event = new TouchEvent(name, {bubbles: true, cancelable: true, touches});
            } else event = Object.assign(new Event(name, {bubbles: true, cancelable: true}), {scale: distance / 100, clientX: x});
            element.dispatchEvent(event);
            return event.defaultPrevented;
        };
        send(kind === 'touch' ? 'touchstart' : 'gesturestart', 100);
        const prevented = send(kind === 'touch' ? 'touchmove' : 'gesturechange', scale * 100);
        element.dispatchEvent(new Event(kind === 'touch' ? 'touchend' : 'gestureend'));
        return prevented;
    }, {kind, scale});
    assert.equal(await pinch(2), true);
    await expect(controls.locator('output')).toHaveText('200%');
    await pinch(.01);
    await expect(controls.locator('output')).toHaveText('50%');
    await pinch(20);
    await expect(controls.locator('output')).toHaveText('300%');
    const labelBounds = await timeline.locator('.twgit-timeline-subject').boundingBox();
    const viewportBounds = await viewport.boundingBox();
    assert.ok(labelBounds.y >= viewportBounds.y - 1, 'the diagonal caption remains inside the chart at maximum zoom');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await timeline.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-' + kind + '-zoom-300.png'});
    }
});
