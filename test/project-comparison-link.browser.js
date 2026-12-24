import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium, devices, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

const project = steps => JSON.stringify({targets: [
    {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, costumes: [], sounds: []},
    {isStage: false, name: 'Cat', variables: {}, lists: {}, broadcasts: {}, comments: {}, costumes: [], sounds: [], blocks: {
        flag: {opcode: 'event_whenflagclicked', next: 'move', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
        move: {opcode: 'motion_movesteps', next: null, parent: 'flag', inputs: {STEPS: [1, [4, steps]]}, fields: {}, shadow: false, topLevel: false}
    }}
]});
const old = 'https://example.test/before.sb3';
const current = 'https://example.test/after.sb3';
const search = `?${new URLSearchParams({project_url: current, compare_url: old})}`;

let server, browser;
before(async () => {
    server = await serveEditorRuntime({script: fileURLToPath(new URL('./project-comparison-link-page.js', import.meta.url))});
    browser = await chromium.launch();
});
after(async () => {await browser?.close(); await server?.close();});

async function open(t, options) {
    const page = await browser.newPage({viewport: {width: 1280, height: 900}});
    t.after(() => page.close());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.url);
    await page.evaluate(value => openLink(value), options);
    return {page, errors};
}

test('a link shows its changes once the project is on screen, and only once', async t => {
    // One version is an SB3 and the other the bare JSON that the Scratch project API serves.
    const {page, errors} = await open(t, {search, responses: {[old]: `PK${project('10')}`, [current]: project('25')}});
    const dialog = page.getByRole('dialog', {name: 'Compare Project Versions'});
    await page.evaluate(() => setProjectState('LOADING_VM_WITH_ID'));
    await page.waitForFunction(() => requests.length === 2);
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => setProjectState('SHOWING_WITH_ID'));
    await expect(dialog).toContainText('Before: before.sb3 / After: after.sb3');
    // The first change is open without a click.
    const sides = dialog.locator('.twgit-block-diff-side');
    await expect(sides).toHaveCount(2);
    await expect(sides.nth(0).locator('svg.blocklySvg')).toContainText('10');
    await expect(sides.nth(1).locator('svg.blocklySvg')).toContainText('25');
    await dialog.getByRole('button', {name: 'View Project'}).click();
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => setProjectState('SHOWING_WITHOUT_ID'));
    assert.equal(await page.evaluate(() => subscribers()), 0);
    await expect(dialog).toHaveCount(0);
    assert.deepEqual(errors, []);
});

test('a comparison that cannot be read says so and leaves the project usable', async t => {
    for (const options of [
        {search, responses: {[current]: project('25')}},
        {search: `?${new URLSearchParams({project_url: current, compare_url: 'javascript:alert(1)'})}`, responses: {}}
    ]) {
        const {page} = await open(t, {...options, locale: 'ja'});
        await page.evaluate(() => setProjectState('SHOWING_WITH_ID'));
        const dialog = page.getByRole('dialog', {name: '作品の変更を見比べる'});
        await expect(dialog).toContainText('比べる作品を読み込めませんでした。');
        await dialog.getByRole('button', {name: '作品を見る'}).click();
        await expect(dialog).toHaveCount(0);
    }
});

test('no comparison opens without compare_url, after a failed load, or once disposed', async t => {
    const responses = {[old]: project('10'), [current]: project('25')};
    const none = await open(t, {search: `?${new URLSearchParams({project_url: current})}`, responses});
    assert.deepEqual(await none.page.evaluate(() => [requests.length, subscribers()]), [0, 0]);
    for (const end of ['setProjectState("ERROR")', 'attachment.dispose()']) {
        const {page} = await open(t, {search, responses});
        await page.evaluate(end);
        assert.equal(await page.evaluate(() => subscribers()), 0);
        await page.evaluate(() => setProjectState('SHOWING_WITH_ID'));
        await page.waitForTimeout(200);
        await expect(page.getByRole('dialog')).toHaveCount(0);
    }
});

test('on a phone the comparison fills the screen of a wider page, and its actions stay within reach', async t => {
    const {defaultBrowserType, ...phone} = devices['iPhone 13'];
    const context = await browser.newContext(phone);
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(server.url);
    // The editor lays its page out for at least 1024px, whatever the screen.
    await page.evaluate(() => {
        document.querySelector('meta[name=viewport]')?.remove();
        document.head.append(Object.assign(document.createElement('meta'), {name: 'viewport', content: 'width=device-width,initial-scale=1'}));
    });
    await page.addStyleTag({content: 'body { min-width: 1024px; min-height: 900px; }'});
    await page.evaluate(value => openLink(value), {search, responses: {[old]: project('10'), [current]: project('25')}});
    await page.evaluate(() => setProjectState('SHOWING_WITH_ID'));
    const dialog = page.getByRole('dialog', {name: 'Compare Project Versions'});
    await expect(dialog.locator('.twgit-block-diff-side svg.blocklySvg')).toHaveCount(2);
    const outside = () => page.evaluate(() => {
        const view = visualViewport;
        return [...document.querySelectorAll('dialog, dialog h2, dialog [data-twgit-action]')].filter(element => {
            const box = element.getBoundingClientRect();
            return box.left < view.offsetLeft - 1 || box.top < view.offsetTop - 1 ||
                box.right > view.offsetLeft + view.width + 1 || box.bottom > view.offsetTop + view.height + 1;
        }).map(element => element.tagName);
    });
    await expect.poll(outside).toEqual([]);
    const body = dialog.locator('.tw-plus-dialog__body');
    assert.ok(await body.evaluate(element => element.scrollHeight > element.clientHeight), 'The comparison is longer than the screen');
    assert.ok(await body.evaluate(element => element.scrollWidth <= element.clientWidth), 'The comparison does not scroll sideways');
    await body.evaluate(element => element.scrollTo(0, element.scrollHeight));
    assert.deepEqual(await outside(), []);
    // Touch the screen itself: a locator's tap misses once the page is panned under the visual viewport.
    const button = await page.evaluate(() => {
        const box = document.querySelector('dialog [data-twgit-action]').getBoundingClientRect();
        return {x: box.x + box.width / 2 - visualViewport.offsetLeft, y: box.y + box.height / 2 - visualViewport.offsetTop};
    });
    await page.touchscreen.tap(button.x, button.y);
    await expect(dialog).toHaveCount(0);
    // Closing shows the start of the page again, not the part that the dialog's focus had panned to.
    // Browsers may round the position to a neighbouring pixel.
    await expect.poll(() => page.evaluate(() => Math.max(visualViewport.pageLeft, visualViewport.pageTop))).toBeLessThan(2);
});
