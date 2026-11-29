import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {chromium, expect} from '@playwright/test';
import {serveEditorRuntime} from '@kubohiroya/turbowarp-plus-editor-test-runtime';

const origin = 'https://github.com/fixture/project';

async function open(t) {
    const server = await serveEditorRuntime({script: fileURLToPath(new URL('./connection-settings-page.js', import.meta.url))});
    t.after(() => server.close());
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const context = await browser.newContext();
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(server.url).origin ?
        route.continue() : route.abort());
    const errors = [];
    const newPage = async () => {
        const page = await context.newPage();
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(server.url);
        await page.waitForFunction(() => typeof window.mountConnectionSettings === 'function');
        return page;
    };
    t.after(() => assert.deepEqual(errors, []));
    return newPage;
}

async function mount(page, options) {
    await page.evaluate(options => window.mountConnectionSettings(options), options);
    const label = options.locale === 'ja' ? 'リポジトリの GitHub 接続' :
        options.dialog === 'preferences' ? 'GitHub connection settings' : 'Repository GitHub connection';
    const dialog = page.getByRole('dialog', {name: label, exact: true});
    await expect(dialog).toBeVisible();
    return dialog;
}

const preferred = dialog => dialog.getByRole('combobox', {name: 'Default connection mode', exact: true});
const status = dialog => dialog.getByRole('status');
const calls = page => page.evaluate(() => window.connectionFixture.calls);

test('connection preferences persist but fall back to the only available provider', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const preferences = await mount(page, {dialog: 'preferences'});
    await expect(preferred(preferences)).toHaveValue('desktop');
    await expect(preferences.getByRole('checkbox')).toHaveCount(0);
    await expect(preferences.getByRole('button', {name: 'Connect to GitHub', exact: true})).toHaveCount(0);
    await preferred(preferences).selectOption('cloudflare');
    await preferences.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(preferences).toHaveCount(0);

    await page.reload();
    const reloaded = await mount(page, {dialog: 'preferences'});
    await expect(preferred(reloaded)).toHaveValue('cloudflare');
    await preferred(reloaded).selectOption('desktop');

    const webOnly = await mount(await newPage(), {dialog: 'preferences', modes: ['cloudflare']});
    await expect(preferred(webOnly)).toHaveValue('cloudflare');
    await expect(preferred(webOnly).locator('option')).toHaveCount(1);
    const anotherDesktop = await mount(await newPage(), {dialog: 'preferences'});
    await expect(preferred(anotherDesktop)).toHaveValue('desktop');
});

test('the next-provider preference does not switch an active session', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const repository = await mount(page, {dialog: 'repository', connected: true});
    await expect(repository.getByText('Connection mode · Desktop local')).toBeVisible();
    await expect(status(repository)).toHaveText('🟢 Connected');
    await expect(repository.getByRole('button', {name: 'Connect to GitHub', exact: true})).toBeDisabled();
    await expect(repository.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
    await expect(preferred(repository)).toHaveCount(0);

    const preferences = await mount(await newPage(), {dialog: 'preferences'});
    await preferred(preferences).selectOption('cloudflare');
    await expect(repository.getByText('Connection mode · Desktop local')).toBeVisible();
    await expect(status(repository)).toHaveText('🟢 Connected');
    assert.deepEqual(await calls(page), []);

    await repository.getByRole('button', {name: 'Disconnect', exact: true}).click();
    await expect(status(repository)).toHaveText('🔴 Disconnected');
    await expect(repository.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
    await expect(repository.getByText('Connection mode · Cloudflare')).toBeVisible();
    await repository.getByRole('button', {name: 'Connect to GitHub', exact: true}).click();
    await expect(repository).toHaveCount(0);
    assert.deepEqual(await calls(page), [['disconnect', 'desktop'], ['select', 'cloudflare'], ['connect', origin, false]]);
});

test('available Desktop methods gate connect and keep credentials out of the browser', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const dialog = await mount(page, {dialog: 'repository'});
    const method = dialog.getByRole('combobox', {name: 'Authentication method', exact: true});
    const connect = dialog.getByRole('button', {name: 'Connect to GitHub', exact: true});
    await expect(method.locator('option')).toHaveCount(2);
    await expect(method.locator('option[value="github-app"]')).toHaveCount(0);
    await method.selectOption('git-credential-helper');
    const login = dialog.getByRole('textbox', {name: 'GitHub account name', exact: true});
    await expect(connect).toBeDisabled();
    await login.fill('   ');
    await expect(connect).toBeDisabled();
    await login.fill('  fixture  ');
    await page.evaluate(() => window.connectionFixture.failNext());
    await connect.click();
    await expect(dialog.getByRole('alert')).toContainText('Retry using the selected connection');
    await expect(status(dialog)).toHaveText('🔴 Disconnected');
    await expect(connect).toBeEnabled();

    await page.evaluate(() => window.connectionFixture.replaceMethods(['fine-grained-pat']));
    await expect(method).toHaveValue('fine-grained-pat');
    await expect(method.locator('option')).toHaveCount(1);
    await expect(login).toHaveCount(0);
    await expect(dialog.locator('input[type="password"]')).toHaveCount(0);
    await dialog.getByRole('checkbox', {name: 'Save the token on this device', exact: true}).check();
    await connect.click();
    await expect(dialog).toHaveCount(0);
    assert.deepEqual(await calls(page), [
        ['select', 'desktop'],
        ['connect', origin, false, false, {method: 'git-credential-helper', login: 'fixture'}],
        ['connect', origin, false, false, {method: 'fine-grained-pat', remember: true}]
    ]);
});

test('Japanese connection states show an icon and enable only applicable connection actions', async t => {
    const newPage = await open(t);
    for (const [state, icon, label, connectDisabled, disconnectDisabled] of [
        ['disconnected', '🔴', '未接続', false, true],
        ['connecting', '🟡', 'GitHub の認証待ち', true, false],
        ['connected', '🟢', '接続済み', true, false],
        ['reauth-required', '🟠', '再認証が必要', false, false]
    ]) {
        const page = await newPage();
        const dialog = await mount(page, {dialog: 'repository', modes: ['cloudflare'], locale: 'ja', status: state});
        await expect(status(dialog)).toHaveText(`${icon} ${label}`);
        await expect(status(dialog).locator('[aria-hidden="true"]')).toHaveText(icon);
        assert.equal(await status(dialog).ariaSnapshot(), `- status: ${label}`);
        const connect = dialog.getByRole('button', {name: 'GitHub に接続', exact: true});
        const disconnect = dialog.getByRole('button', {name: '切断', exact: true});
        if (connectDisabled) await expect(connect).toBeDisabled();
        else await expect(connect).toBeEnabled();
        if (disconnectDisabled) await expect(disconnect).toBeDisabled();
        else await expect(disconnect).toBeEnabled();
        assert.deepEqual(await calls(page), []);
        await page.close();
    }
});

test('Cloudflare connect reserves the authorization tab before the URL arrives and checks completion automatically', async t => {
    const newPage = await open(t);
    const page = await newPage();
    await page.context().route('https://github.com/login/oauth/authorize?**', route =>
        route.fulfill({contentType: 'text/html', body: '<title>Fixture authorization</title>'}));
    const dialog = await mount(page, {modes: ['cloudflare'], authorize: true});
    const popup = page.waitForEvent('popup');
    await dialog.getByRole('button', {name: 'Connect to GitHub', exact: true}).click();
    const authorization = await popup;
    assert.equal(authorization.url(), 'about:blank');
    assert.equal(await authorization.evaluate(() => window.opener), null);
    await page.evaluate(() => window.connectionFixture.startAuthorization());
    await expect(authorization).toHaveURL(/github\.com\/login\/oauth\/authorize\?/);
    await expect(status(dialog)).toHaveText('🟡 Waiting for GitHub');
    await expect(dialog.getByRole('link', {name: 'Open GitHub authorization', exact: true})).toHaveCount(0);
    await page.evaluate(() => window.connectionFixture.completeAuthorization());
    await expect(dialog).toHaveCount(0);
});

for (const outcome of ['blocked', 'closed', 'failed']) {
    test(`Cloudflare authorization ${outcome}: keep retry available and close unused tabs`, async t => {
        const newPage = await open(t);
        const page = await newPage();
        await page.context().route('https://github.com/login/oauth/authorize?**', route =>
            route.fulfill({contentType: 'text/html', body: '<title>Fixture authorization</title>'}));
        const dialog = await mount(page, {modes: ['cloudflare'], authorize: true});
        if (outcome === 'blocked') await page.evaluate(() => {window.open = () => null;});
        if (outcome === 'failed') await page.evaluate(() => window.connectionFixture.failNext());
        const popup = outcome === 'blocked' ? null : page.waitForEvent('popup');
        await dialog.getByRole('button', {name: 'Connect to GitHub', exact: true}).click();
        const child = popup && await popup;
        if (outcome === 'failed') {
            await expect(dialog.getByRole('alert')).toBeVisible();
            await expect.poll(() => child.isClosed()).toBe(true);
            await expect(dialog.getByRole('button', {name: 'Connect to GitHub', exact: true})).toBeEnabled();
            return;
        }
        await page.evaluate(() => window.connectionFixture.startAuthorization());
        if (child) {
            await expect(child).toHaveURL(/github\.com\/login\/oauth\/authorize\?/);
            await child.close();
        }
        await expect(dialog.getByRole('link', {name: 'Open GitHub authorization', exact: true})).toBeVisible();
        await expect(status(dialog)).toHaveText('🟡 Waiting for GitHub');
    });
}

test('connection dialogs fit their content and remain usable on narrow or short viewports', async t => {
    const newPage = await open(t);
    for (const viewport of [{width: 1440, height: 1000}, {width: 524, height: 1108}, {width: 800, height: 320}]) {
        const page = await newPage();
        await page.setViewportSize(viewport);
        const dialog = await mount(page, {modes: ['cloudflare'], locale: 'ja', authorize: true});
        const bounds = await dialog.boundingBox();
        assert.ok(bounds.width <= viewport.width - 32 + 1);
        assert.ok(bounds.height <= viewport.height * .85 + 1);
        if (viewport.height > 400) assert.ok(bounds.height < 400, 'content should not stretch to the maximum height');
        await expect(dialog.getByRole('button', {name: '切断', exact: true})).toBeVisible();
        if (process.env.TWGIT_SCREENSHOTS) {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await dialog.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/connection-${viewport.width}x${viewport.height}.png`});
        }
        await page.close();
    }
});
