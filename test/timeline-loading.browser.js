import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

// A row that came and went made WebKit scroll the commit form, and a press on a checkbox ended beside it.
test('reading the history again does not move the commits or the files below them', async t => {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./browser-storage-page.js', import.meta.url))});
    const browser = await chromium.launch({headless: true});
    t.after(async () => {await browser.close(); await server.close();});
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    await page.goto(server.url);
    await page.evaluate(() => localStorage.setItem('turbowarp-plus-git:timeline-open', '1'));
    assert.equal(await page.evaluate(() => mountBrowserStorage()), true);
    const panel = page.getByRole('dialog', {name: 'Local Git'});
    await page.locator('#side').getByRole('button', {name: 'Choose Repository…'}).click();
    await panel.getByText('Repository: twgit-test').waitFor();
    await panel.getByRole('list', {name: 'Local Git views'}).getByRole('button', {name: 'Commit', exact: true}).click();
    await page.evaluate(() => writeNotes('second\n'));
    await panel.getByRole('button', {name: 'Refresh local status', exact: true}).click();
    const box = panel.getByRole('checkbox', {name: 'Include in commit: notes.txt'});
    await box.waitFor();
    await page.waitForFunction(() => !document.querySelector('.twgit-status, .twgit-timeline-bar [data-loading]'));
    await page.evaluate(() => {
        const file = document.querySelector('[aria-label="Include in commit: notes.txt"]');
        window.places = [];
        const look = () => {
            const chart = document.querySelector('.twgit-timeline-chart');
            const commits = chart.querySelector('.twgit-timeline-viewport');
            // The panel's own "Loading…" line moves everything while the controls are off.
            if (!file.disabled) places.push({loading: !!document.querySelector('.twgit-timeline-bar [data-loading]'), height: commits.offsetHeight,
                top: commits.getBoundingClientRect().top, file: file.getBoundingClientRect().top});
        };
        look();
        new MutationObserver(look).observe(document.body, {subtree: true, childList: true, attributes: true});
    });
    await panel.getByRole('button', {name: 'Refresh local status', exact: true}).click();
    await page.waitForFunction(() => places.some(place => place.loading) && !places.at(-1).loading);
    const places = await page.evaluate(() => window.places.map(({height, top, file}) => JSON.stringify({height, top, file})));
    assert.equal(new Set(places).size, 1, [...new Set(places)].join('\n'));
});
