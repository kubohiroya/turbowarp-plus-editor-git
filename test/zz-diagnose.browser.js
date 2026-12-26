// Temporary: records what happens around a lost check in WebKit. Removed before review.
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as playwright from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

const engine = playwright[process.env.DIAGNOSE_ENGINE ?? 'webkit'];
const record = () => {
    window.log = [];
    const note = text => window.log.push(`${Math.round(performance.now())} ${text}`);
    const box = () => document.querySelector('[aria-label="Include in commit: notes.txt"]');
    const own = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
    Object.defineProperty(HTMLInputElement.prototype, 'checked', {...own, set(value) {
        if (this === box() && value !== own.get.call(this)) note(`SET checked=${value} ${new Error().stack.split('\n').slice(1, 9).map(line => line.split('@')[0].trim().slice(0, 40)).join(' < ')}`);
        own.set.call(this, value);
    }});
    for (const type of ['mousedown', 'mouseup', 'click', 'input', 'change']) for (const capture of [true, false]) {
        window.addEventListener(type, event => note(`${type}${capture ? '' : ' (end)'} ${event.target.tagName} ${event.target.getAttribute?.('aria-label') ?? ''} at ${event.clientX},${event.clientY} checked=${box()?.checked} prevented=${event.defaultPrevented}`), capture);
    }
    let last = '', node;
    const look = () => {
        const input = box();
        if (input !== node) {node = input; note(input ? 'box new' : 'box gone');}
        const rect = input?.getBoundingClientRect();
        const text = input ? `disabled=${input.disabled} checked=${input.checked} at ${Math.round(rect.x)},${Math.round(rect.y)}` : '';
        if (text !== last) note(last = text);
    };
    new MutationObserver(look).observe(document, {subtree: true, childList: true, attributes: true});
    const frame = () => {look(); requestAnimationFrame(frame);};
    frame();
};

test('diagnose the lost check', async t => {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./browser-storage-page.js', import.meta.url))});
    t.after(() => server.close());
    const end = Date.now() + Number(process.env.DIAGNOSE_MS ?? 150000);
    let shown = 0, turned = 0, runs = 0, lost = 0, other = 0;
    await Promise.all(Array.from({length: 4}, async () => {
        while (Date.now() < end) {
            const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-diagnose-'));
            const context = await engine.launchPersistentContext(profile, {headless: true, viewport: {width: 900, height: 700}});
            try {
                const page = context.pages()[0] ?? await context.newPage();
                await page.addInitScript(record);
                await page.goto(server.url);
                await page.evaluate(() => mountBrowserStorage());
                const dialog = page.getByRole('dialog', {name: 'Local Git'});
                await page.locator('#side').getByRole('button', {name: 'Choose Repository…'}).click();
                await dialog.getByText('Repository: twgit-test').waitFor();
                await page.waitForTimeout(300);
                await dialog.getByRole('list', {name: 'Local Git views'}).getByRole('button', {name: 'Commit', exact: true}).click();
                // A background read finds the change first, then the pressed refresh turns the shown box off and on again.
                await page.evaluate(async gap => {
                    await writeNotes('second\n');
                    window.log.push('--- focus');
                    window.dispatchEvent(new Event('focus'));
                    await new Promise(resolve => setTimeout(resolve, gap));
                    window.log.push('--- refresh');
                    [...document.querySelectorAll('button')].find(button =>
                        (button.getAttribute('aria-label') ?? button.textContent).includes('Refresh local status')).click();
                }, [0, 20, 60, 120, 250][runs % 5]);
                runs++;
                await dialog.getByRole('checkbox', {name: 'Include in commit: notes.txt'}).check({timeout: 20000}).catch(async error => {
                    lost++;
                    await page.waitForTimeout(500);
                    if (lost < 6) console.log(`LOST ${error.message.split('\n')[0]}\n${(await page.evaluate(() => window.log)).slice(-40).join('\n')}`);
                });
                const log = await page.evaluate(() => window.log);
                if (log.slice(log.lastIndexOf('--- focus')).some(line => line.includes('disabled=true'))) turned++;
                if (!shown++) console.log(`FIRST\n${(await page.evaluate(() => window.log)).slice(-30).join('\n')}`);
            } catch (error) {
                other++;
                console.log(`OTHER ${error.message.split('\n')[0]}`);
            } finally {
                await context.close();
                await fs.rm(profile, {recursive: true, force: true});
            }
        }
    }));
    console.log(`DIAGNOSE runs=${runs} turned=${turned} lost=${lost} other=${other}`);
});
