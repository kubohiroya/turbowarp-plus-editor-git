import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

async function open(t, options = {}) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./commit-selection-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close();await server.close();});
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    await page.goto(server.url);
    await page.evaluate(() => localStorage.setItem('turbowarp-plus-git:timeline-open', '1'));
    await page.evaluate(options => mountCommitSelection({locale: 'ja', sync: true, ...options}), options);
    const timeline = page.locator('.twgit-timeline:visible');
    const controls = timeline.getByRole('group', {name: 'タイムラインの拡大率', exact: true});
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(1);
    return {page, timeline, controls, viewport: timeline.locator('.twgit-timeline-viewport')};
}

test('timeline buttons visibly scale a single commit, its caption and date while keeping controls and Git state unchanged', async t => {
    const {page, timeline, controls} = await open(t);
    const before = await page.evaluate(() => inspectCommitSelection());
    const point = timeline.locator('[data-timeline-oid]');
    const date = timeline.locator('.twgit-timeline-event:not([data-working-changes]) .twgit-timeline-date');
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
    const labelBounds = await timeline.locator('[data-timeline-oid] .twgit-timeline-subject').boundingBox();
    const viewportBounds = await viewport.boundingBox();
    assert.ok(labelBounds.y >= viewportBounds.y - 1, 'the diagonal caption remains inside the chart at maximum zoom');
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await timeline.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-' + kind + '-zoom-300.png'});
    }
});

test('the axis ends at the first and last commit, and a break mark shows commits out of view on that side', async t => {
    const {page, timeline, controls, viewport} = await open(t);
    const breaks = timeline.locator('.twgit-timeline-axis-break');
    const sides = () => breaks.evaluateAll(elements => elements.map(element => element.dataset.side));
    const ends = () => timeline.evaluate(element => {
        const box = selector => [...element.querySelectorAll(selector)].map(item => item.getBoundingClientRect());
        const dots = box('[data-timeline-oid] .twgit-timeline-dot').map(rect => rect.x + rect.width / 2);
        const axis = box('.twgit-timeline-axis')[0], view = box('.twgit-timeline-viewport')[0];
        return {left: axis.left - Math.min(...dots), right: axis.right - Math.max(...dots), beforeView: axis.left - view.left};
    });
    const shot = async name => {
        if (!process.env.TWGIT_SCREENSHOTS) return;
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await timeline.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/timeline-ends-${name}.png`});
    };
    const scroll = left => viewport.evaluate((element, left) => {element.scrollLeft = left;}, left);
    // One commit: no line to either side.
    await expect(breaks).toHaveCount(0);
    let axis = await ends();
    assert.ok(Math.abs(axis.left) < 1 && Math.abs(axis.right) < 1, JSON.stringify(axis));

    await page.evaluate(async () => {await populateHistory(20);});
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(21);
    await expect(timeline.getByRole('button', {name: '以前のコミットを表示', exact: true})).toHaveCount(0);
    axis = await ends();
    assert.ok(Math.abs(axis.left) < 1 && Math.abs(axis.right) < 1, JSON.stringify(axis));
    await scroll(1e6);
    await expect.poll(sides).toEqual(['left']);
    await shot('head');
    await scroll(0);
    await expect.poll(sides).toEqual(['right']);
    await shot('first');
    await scroll(700);
    await expect.poll(sides).toEqual(['left', 'right']);
    const view = await viewport.boundingBox();
    const left = await breaks.first().boundingBox(), right = await breaks.last().boundingBox();
    assert.ok(Math.abs(left.x - view.x) < 1, 'the left mark sits on the left edge of the view');
    assert.ok(Math.abs(right.x + right.width - view.x - view.width) < 1, 'the right mark sits on the right edge of the view');
    const line = await timeline.locator('.twgit-timeline-axis').boundingBox();
    assert.ok(Math.abs(left.y + left.height / 2 - line.y - line.height / 2) < 1, 'the marks are centred on the line');
    await shot('middle');
    await controls.getByRole('button', {name: '拡大', exact: true}).click();
    await expect.poll(sides).toEqual(['left', 'right']);

    // Earlier commits not read yet are beyond the left edge even when scrolled to it.
    await page.evaluate(async () => {await populateHistory(120);});
    await expect(timeline.getByRole('button', {name: '以前のコミットを表示', exact: true})).toBeVisible();
    await scroll(0);
    await expect.poll(sides).toEqual(['left', 'right']);
    assert.ok(Math.abs((await ends()).beforeView) < 1, 'the line reaches the left edge of the view');
    await shot('unread');
});

test('both lines of the date stay inside the timeline at its default height, zoomed and with a commit selected', async t => {
    const {page, timeline, controls, viewport} = await open(t);
    await page.evaluate(() => populateHistory(20));
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(21);
    const check = async name => {
        const sizes = await viewport.evaluate(element => {
            const view = element.getBoundingClientRect();
            const bounds = selector => [...element.querySelectorAll(selector)].map(item => item.getBoundingClientRect());
            return {top: view.top, bottom: view.top + element.clientHeight, height: element.clientHeight, scroll: element.scrollHeight,
                times: Math.max(...bounds('.twgit-timeline-date > span:last-child').map(rect => rect.bottom)),
                subjects: Math.min(...bounds('.twgit-timeline-subject').map(rect => rect.top))};
        });
        if (process.env.TWGIT_SCREENSHOTS) {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await timeline.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/timeline-dates-${name}.png`});
        }
        t.diagnostic(name + ' ' + JSON.stringify(sizes));
        assert.ok(sizes.times <= sizes.bottom + .5, `${name}: the time is cut off ${JSON.stringify(sizes)}`);
        return sizes;
    };
    const sizes = await check('default');
    assert.ok(sizes.subjects >= sizes.top - .5, `the captions are cut off ${JSON.stringify(sizes)}`);
    await controls.getByRole('button', {name: '拡大', exact: true}).click();
    await expect(controls.locator('output')).toHaveText('125%');
    await check('zoomed');
    await controls.getByRole('button', {name: '縮小', exact: true}).click();
    await timeline.locator('[data-timeline-oid]').last().click();
    await expect(timeline.getByRole('button', {name: '作業中の変更へ戻る', exact: true})).toBeVisible();
    await check('selected');
    await page.setViewportSize({width: 1280, height: 600});
    await expect.poll(() => viewport.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeLessThan(1);
    await check('short');
});

test('the line and its break marks have the color of the current commit in the history graph', async t => {
    const {page, timeline} = await open(t, {sideHistory: true, openPanel: true});
    await page.evaluate(() => populateHistory(20));
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(21);
    await expect(timeline.locator('.twgit-timeline-axis-break')).not.toHaveCount(0);
    const line = await timeline.locator('.twgit-timeline-axis').evaluate(element => getComputedStyle(element).backgroundColor);
    const mark = await timeline.locator('.twgit-timeline-axis-break').first().evaluate(element => getComputedStyle(element).color);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await timeline.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/timeline-color.png'});
    }
    // The side history reads its own pages: wait for the same commits as in the timeline.
    const lanes = page.locator('#external-history .twgit-graph-lanes');
    await expect(lanes).toHaveCount(21);
    const graph = await lanes.first().locator('path').first().evaluate(element => getComputedStyle(element).stroke);
    assert.equal(line, graph);
    assert.equal(mark, graph);
});

test('the dots of the history graph have the push state colors of the timeline and follow a fetch', async t => {
    const {page, timeline} = await open(t, {sideHistory: true, openPanel: true});
    const {head} = await page.evaluate(() => inspectCommitSelection());
    await page.evaluate(() => populateHistory(3));
    await expect(timeline.locator('[data-timeline-oid]')).toHaveCount(4);
    const side = page.locator('#external-history');
    const states = () => side.locator('.twgit-graph-lanes circle').evaluateAll(dots => dots.map(dot => dot.dataset.pushState));
    const colors = async state => ({
        dot: await side.locator(`circle[data-push-state="${state}"]`).first().evaluate(element => getComputedStyle(element).fill),
        point: await timeline.locator(`[data-timeline-oid][data-push-state="${state}"] .twgit-timeline-dot`).first()
            .evaluate(element => getComputedStyle(element).borderTopColor)
    });
    await expect.poll(states).toEqual(['unknown', 'unknown', 'unknown', 'unknown']);
    await page.evaluate(oid => observeRemoteCommit({oid}), head);
    await expect.poll(states).toEqual(['unpushed', 'unpushed', 'unpushed', 'pushed']);
    for (const state of ['pushed', 'unpushed']) {
        await expect(timeline.locator(`[data-timeline-oid][data-push-state="${state}"]`)).not.toHaveCount(0);
        const {dot, point} = await colors(state);
        assert.equal(dot, point, state);
    }
    await expect(side.locator('.twgit-graph-commit').first()).toHaveAttribute('aria-label', /未push/);
    if (process.env.TWGIT_SCREENSHOTS) {
        await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
        await side.screenshot({path: process.env.TWGIT_SCREENSHOTS + '/graph-push-state.png'});
    }
    // The remote branch keeps its name and only moves, as after a push.
    const tip = await side.locator('.twgit-graph-commit').first().getAttribute('data-oid');
    await page.evaluate(oid => observeRemoteCommit({oid}), tip);
    await expect.poll(states).toEqual(['pushed', 'pushed', 'pushed', 'pushed']);
});
