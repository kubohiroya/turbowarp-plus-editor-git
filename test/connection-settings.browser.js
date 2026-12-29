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
    await expect(repository.locator('.twgit-connection-node').nth(2)).toContainText('Desktop local');
    await expect(status(repository)).toHaveText('🟢 Connected');
    await expect(repository.getByRole('group')).toHaveCount(0);
    await expect(repository.locator('.tw-plus-dialog-actions')).toHaveCount(0);
    await expect(repository.getByRole('button', {name: 'Disconnect', exact: true})).toBeEnabled();
    await expect(preferred(repository)).toHaveCount(0);

    const preferences = await mount(await newPage(), {dialog: 'preferences'});
    await preferred(preferences).selectOption('cloudflare');
    await expect(repository.locator('.twgit-connection-node').nth(2)).toContainText('Desktop local');
    await expect(status(repository)).toHaveText('🟢 Connected');
    assert.deepEqual(await calls(page), []);

    await repository.getByRole('button', {name: 'Disconnect', exact: true}).click();
    await expect(status(repository)).toHaveText('🔴 Disconnected');
    await expect(repository.getByRole('button', {name: 'Disconnect', exact: true})).toBeDisabled();
    await expect(repository.locator('.twgit-connection-node').nth(2)).toContainText('Cloudflare');
    await repository.getByRole('button', {name: 'Connect to GitHub', exact: true}).click();
    await expect(repository).toHaveCount(0);
    assert.deepEqual(await calls(page), [['disconnect', 'desktop'], ['select', 'cloudflare'], ['connect', origin, true, false]]);
});

test('each Desktop method is a button that opens its own dialog, and credentials stay out of the browser', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const dialog = await mount(page, {dialog: 'repository'});
    const methods = dialog.getByRole('group', {name: 'Choose how to authenticate with GitHub', exact: true}).getByRole('button');
    await expect(methods).toHaveText(['Authenticate with an access token', 'Authenticate with the credentials saved in Git']);
    await expect(dialog.locator('input, select')).toHaveCount(0);
    await methods.nth(1).click();
    const credentials = page.getByRole('dialog', {name: 'Authenticate with the credentials saved in Git', exact: true});
    const login = credentials.getByRole('textbox', {name: 'GitHub account name', exact: true});
    const connect = credentials.getByRole('button', {name: 'Connect', exact: true});
    await expect(login).toBeFocused();
    await expect(connect).toBeDisabled();
    await login.fill('   ');
    await expect(connect).toBeDisabled();
    await login.fill('  fixture  ');
    await page.evaluate(() => window.connectionFixture.failNext());
    await login.press('Enter');
    // The error stays with the input it is about.
    await expect(credentials.getByRole('alert')).toContainText('Retry using the selected connection');
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(login).toHaveValue('  fixture  ');
    await expect(connect).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(credentials).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await expect(status(dialog)).toHaveText('🔴 Disconnected');

    await page.evaluate(() => window.connectionFixture.replaceMethods(['fine-grained-pat']));
    await expect(methods).toHaveText(['Authenticate with an access token']);
    await methods.click();
    const token = page.getByRole('dialog', {name: 'Authenticate with an access token', exact: true});
    await expect(token).toContainText('Limit the token to this repository');
    await expect(token.locator('input[type="password"], input[type="text"]')).toHaveCount(0);
    await token.getByRole('checkbox', {name: 'Save the token on this device', exact: true}).check();
    await token.getByRole('button', {name: 'Connect', exact: true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    assert.deepEqual(await calls(page), [
        ['select', 'desktop'],
        ['connect', origin, true, false, {method: 'git-credential-helper', login: 'fixture'}],
        ['connect', origin, true, false, {method: 'fine-grained-pat', remember: true}]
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
    const connect = dialog.getByRole('button', {name: 'Connect to GitHub', exact: true});
    await connect.click();
    await expect(connect).toBeDisabled();
    await expect(connect).toHaveAttribute('aria-busy', 'true');
    await expect(connect).toHaveText('Waiting for GitHub');
    const authorization = await popup;
    assert.equal(authorization.url(), 'about:blank');
    assert.equal(await authorization.evaluate(() => window.opener), null);
    await page.evaluate(() => window.connectionFixture.startAuthorization());
    await expect(authorization).toHaveURL(/github\.com\/login\/oauth\/authorize\?/);
    assert.deepEqual(await calls(page), [['select', 'cloudflare'], ['connect', origin, true, false]]);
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
        // The shared dialog frame keeps 1rem from each edge of the viewport.
        assert.ok(bounds.height <= viewport.height - 32 + 1);
        if (viewport.height > 400) assert.ok(bounds.height < 500, 'content should not stretch to the maximum height');
        await expect(dialog.getByRole('button', {name: '切断', exact: true})).toBeVisible();
        // The action row holds only the step the dialog is for; Disconnect sits by the status instead.
        assert.deepEqual(await dialog.locator('.tw-plus-dialog-actions > button').evaluateAll(buttons =>
            buttons.map(button => button.dataset.dialogAction)), ['confirm']);
        if (process.env.TWGIT_SCREENSHOTS) {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await dialog.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/connection-${viewport.width}x${viewport.height}.png`});
        }
        await page.close();
    }
});

test('the visual route shows four nodes, authentication colors, the avatar and repository link', async t => {
    const newPage = await open(t);
    for (const [state, color] of [['disconnected', 'rgb(197, 42, 50)'], ['connecting', 'rgb(210, 163, 0)'],
        ['connected', 'rgb(22, 133, 59)'], ['reauth-required', 'rgb(197, 42, 50)']]) {
        const page = await newPage();
        await page.setViewportSize({width: 1440, height: 850});
        await page.context().route('https://github.com/fixture.png?size=128', route => route.fulfill({
            contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c7e0ff"/><circle cx="32" cy="24" r="11" fill="#27517c"/><path d="M10 64v-8a22 22 0 0 1 44 0v8" fill="#27517c"/></svg>'
        }));
        const dialog = await mount(page, {modes: ['cloudflare'], status: state, locale: 'ja', projectName: '保存した作品名'});
        const route = dialog.getByRole('list', {name: 'GitHub の認証経路'});
        const nodes = route.locator(':scope > li');
        await expect(nodes).toHaveCount(4);
        await expect(nodes.locator('.twgit-connection-node-caption')).toHaveText([
            'GitHubアカウント', 'Webブラウザー内の作品フォルダ', '認証の中継', 'GitHubリポジトリ'
        ]);
        await expect(nodes.nth(1).locator('strong')).toHaveText('📁保存した作品名');
        await expect(nodes.nth(2)).toContainText('Cloudflare');
        await expect(nodes.nth(3)).toContainText('GitHub');
        for (let index = 0; index < 3; index++) {
            assert.equal(await nodes.nth(index).evaluate(el => getComputedStyle(el, '::after').backgroundColor), color);
        }
        await expect(nodes.nth(3).getByRole('link', {name: 'fixture/project', exact: true}))
            .toHaveAttribute('href', 'https://github.com/fixture/project');
        await expect(dialog.locator('input[type="checkbox"]')).toHaveCount(0);
        await expect(dialog.getByRole('button', {name: '接続を確認', exact: true})).toHaveCount(0);
        // Connect is the only step in the action row; Disconnect sits by the status.
        await expect(dialog.locator('.tw-plus-dialog-actions button')).toHaveCount(1);
        await expect(dialog.getByRole('button', {name: '切断', exact: true})).toBeVisible();
        if (state === 'connected') {
            await expect(nodes.first()).toContainText('fixture');
            const avatar = nodes.first().locator('img[data-git-account-avatar]');
            await expect(avatar).toHaveAttribute('src', 'https://github.com/fixture.png?size=128');
            await expect.poll(() => avatar.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
        } else await expect(nodes.first().locator('img')).toHaveCount(0);
        if (process.env.TWGIT_SCREENSHOTS) {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await dialog.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/visual-route-${state}.png`});
        }
        if (state === 'connected') {
            await dialog.getByRole('button', {name: '切断', exact: true}).click();
            await expect(route).toHaveAttribute('data-auth-state', 'disconnected');
            await expect(nodes.first().locator('img')).toHaveCount(0);
        }
        await page.close();
    }
});

test('an unavailable account avatar falls back to the account icon', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const dialog = await mount(page, {modes: ['cloudflare'], connected: true});
    const account = dialog.locator('.twgit-connection-node').first();
    await expect(account).toContainText('fixture');
    await expect(account.locator('img')).toHaveCount(0);
    await expect(account.locator('.twgit-connection-node-icon svg')).toHaveCount(1);
});

test('Desktop device authentication shows the code in its own dialog and closes after the host confirms it', async t => {
    const newPage = await open(t);
    const page = await newPage();
    const opened = [];
    await page.context().route('https://github.com/login/device', route => {
        opened.push(route.request().url());
        return route.fulfill({contentType: 'text/html', body: '<title>Fixture device</title>'});
    });
    const dialog = await mount(page, {modes: ['desktop'], methods: ['github-app'], authorize: true, locale: 'ja'});
    const authenticate = dialog.getByRole('button', {name: 'GitHubのデバイスコードで認証する', exact: true});
    const codeDialog = page.getByRole('dialog', {name: 'GitHubのデバイスコードで認証する', exact: true});
    const openGitHub = codeDialog.getByRole('button', {name: 'GitHubの認証画面を開く', exact: true});
    await expect(codeDialog).toHaveCount(0);
    await authenticate.click();
    await expect(codeDialog.locator('.twgit-device-code-box')).toHaveCount(8);
    const copy = codeDialog.getByRole('button', {name: 'デバイスコードをコピー', exact: true});
    await expect(openGitHub).toBeDisabled();
    await expect(copy).toBeDisabled();

    await page.evaluate(() => window.connectionFixture.startAuthorization());
    const code = codeDialog.getByRole('img', {name: 'デバイスコード ABCD-1234', exact: true});
    await expect(code.locator('.twgit-device-code-box')).toHaveText([...'ABCD1234']);
    await expect(openGitHub).toBeFocused();
    await expect(codeDialog).toContainText('他人から届いたコードは入力しないでください。');
    assert.equal(await code.evaluate(node => {
        getSelection().selectAllChildren(node);
        const text = getSelection().toString().trim();
        getSelection().removeAllRanges();
        return text;
    }), 'ABCD-1234');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(page.url()).origin});
    const label = copy.getByText('デバイスコードをコピー', {exact: true});
    const check = copy.locator('svg');
    await expect(label).toBeVisible();
    await expect(check).toHaveCount(0);
    const size = await copy.boundingBox();
    await copy.click();
    await expect(codeDialog.getByText('デバイスコードをコピーしました。', {exact: true})).toBeVisible();
    // The check mark replaces the label without resizing the button.
    await expect(check).toBeVisible();
    await expect(label).toBeHidden();
    const {width: copiedWidth, height: copiedHeight} = await copy.boundingBox();
    assert.deepEqual([copiedWidth, copiedHeight], [size.width, size.height]);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'ABCD-1234');
    await page.evaluate(() => {navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));});
    await copy.click();
    await expect(codeDialog.getByText('コピーできませんでした。コードを選択してコピーしてください。', {exact: true})).toBeVisible();
    await expect(check).toHaveCount(0);
    await expect(label).toBeVisible();
    for (const width of [1280, 360]) {
        await page.setViewportSize({width, height: 720});
        const [frame, first, last, button] = await code.evaluate(node => {
            const boxes = node.querySelectorAll('.twgit-device-code-box');
            return [node.closest('dialog'), boxes[0], boxes[7], node.parentElement.querySelector('button')].map(element => {
                const {x, y, width, height} = element.getBoundingClientRect();
                return {x, y, width, height};
            });
        });
        const inside = box => box.x >= frame.x && box.x + box.width <= frame.x + frame.width;
        assert.ok([first, last, button].every(inside), `the code and the button fit at ${width}px`);
        // The button sits beside the code, and wraps below it only when the dialog is too narrow.
        if (width === 1280) assert.ok(button.x > last.x + last.width && button.y < last.y + last.height && last.y < button.y + button.height,
            `the button is beside the code: ${JSON.stringify([last, button])}`);
        if (process.env.TWGIT_SCREENSHOTS) {
            await mkdir(process.env.TWGIT_SCREENSHOTS, {recursive: true});
            await page.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/device-code-${width}.png`});
        }
    }
    const popup = page.waitForEvent('popup');
    await openGitHub.evaluate(button => {button.click(); button.click();});
    const waiting = codeDialog.getByRole('button', {name: 'GitHub での承認待ち…'});
    await expect(waiting).toBeDisabled();
    await expect(waiting).toHaveAttribute('aria-busy', 'true');
    await expect(waiting.locator('.twgit-auth-spinner')).toBeVisible();
    await expect(copy).toBeEnabled();
    if (process.env.TWGIT_SCREENSHOTS) {
        await page.setViewportSize({width: 1280, height: 800});
        await page.evaluate(() => {delete navigator.clipboard.writeText;});
        await copy.click();
        await codeDialog.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/device-waiting.png`});
    }
    await codeDialog.getByText('認証画面が開かない場合').click();
    await expect(codeDialog.getByRole('link', {name: 'GitHub をもう一度開く'}))
        .toHaveAttribute('href', 'https://github.com/login/device');
    await (await popup).waitForLoadState();
    assert.deepEqual(opened, ['https://github.com/login/device']);

    // Esc closes only the code dialog, and the button brings the same code back without connecting again.
    await page.bringToFront();
    await page.keyboard.press('Escape');
    await expect(codeDialog).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toContainText('ABCD');
    if (process.env.TWGIT_SCREENSHOTS) {
        await page.setViewportSize({width: 1280, height: 720});
        await page.screenshot({path: `${process.env.TWGIT_SCREENSHOTS}/device-code-closed.png`});
    }
    await authenticate.click();
    await expect(code).toBeVisible();
    await expect(openGitHub).toBeEnabled();
    await page.evaluate(() => window.connectionFixture.completeAuthorization());
    await expect(codeDialog).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    assert.deepEqual(await calls(page), [['select', 'desktop'], ['connect', origin, true, false, {method: 'github-app'}]]);
});

test('a host exception allows retry while a null noopener result still prevents a second launch', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {modes: ['desktop'], methods: ['github-app'], authorize: true});
    await dialog.getByRole('button', {name: 'Authenticate with a GitHub device code'}).click();
    await page.evaluate(() => {
        window.connectionFixture.startAuthorization();
        window.launches = 0;
        window.open = () => {
            if (++window.launches === 1) throw new Error('Host unavailable');
            return null;
        };
    });
    const launch = page.getByRole('button', {name: 'Open the GitHub authorization page'});
    await launch.click();
    await expect(launch).toBeEnabled();
    await launch.evaluate(button => {button.click(); button.click();});
    await expect(page.getByRole('button', {name: 'Waiting for GitHub…'})).toBeDisabled();
    assert.equal(await page.evaluate(() => window.launches), 2);
});

test('a failed device code request closes the code dialog and shows the error', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {modes: ['desktop'], methods: ['github-app']});
    await page.evaluate(() => window.connectionFixture.failNext());
    const authenticate = dialog.getByRole('button', {name: 'Authenticate with a GitHub device code', exact: true});
    await authenticate.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(authenticate).toBeEnabled();
});

test('review consent is explicit, scoped to the displayed repository and preserves the write grant', async t => {
    const newPage = await open(t);
    for (const write of [false, true]) {
        const page = await newPage();
        const dialog = await mount(page, {connected: true, modes: ['cloudflare'], reviewRequest: {remote: origin, write}});
        assert.deepEqual(await calls(page), []);
        await dialog.getByRole('button', {name: 'Allow sending reviews'}).click();
        await expect(dialog).toHaveCount(0);
        assert.deepEqual(await calls(page), [['connect', origin, write, true]]);
    }
    const page = await newPage();
    const dialog = await mount(page, {connected: true, modes: ['cloudflare'], reviewRequest: {remote: origin + '-other', write: true}});
    await dialog.getByRole('button', {name: 'Allow sending reviews'}).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    assert.deepEqual(await calls(page), []);
});

test('a saved token is offered only in the token dialog and does not request review permissions', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {modes: ['desktop'], methods: ['github-app', 'fine-grained-pat', 'git-credential-helper'], restore: true});
    const restore = page.getByRole('button', {name: 'Connect with the saved token', exact: true});
    await expect(dialog.getByRole('group').getByRole('button')).toHaveCount(3);
    await expect(restore).toHaveCount(0);
    await dialog.getByRole('button', {name: 'Authenticate with the credentials saved in Git', exact: true}).click();
    await expect(restore).toHaveCount(0);
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', {name: 'Authenticate with an access token', exact: true}).click();
    await restore.click();
    assert.deepEqual(await calls(page), [['select', 'desktop'], ['restore', origin, true, false]]);
});

test('the authentication methods are hidden while GitHub waits and once connected', async t => {
    const newPage = await open(t);
    for (const status of ['connecting', 'connected']) {
        const page = await newPage();
        const dialog = await mount(page, {modes: ['desktop'], methods: ['github-app', 'fine-grained-pat'], restore: true, status});
        await expect(dialog.getByRole('link', {name: 'fixture/project', exact: true})).toBeVisible();
        await expect(dialog.getByRole('group')).toHaveCount(0);
        await page.close();
    }
});

test('allowing reviews on Desktop names the grant in the method dialog', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {connected: true, modes: ['desktop'], methods: ['fine-grained-pat'], reviewRequest: {remote: origin, write: false}});
    await dialog.getByRole('button', {name: 'Authenticate with an access token', exact: true}).click();
    await expect(page.getByRole('dialog').last()).toContainText('Press “Allow sending reviews”');
    await expect(page.getByRole('dialog').last()).toContainText('Pull requests: read and write');
    await page.getByRole('button', {name: 'Allow sending reviews', exact: true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    assert.deepEqual(await calls(page), [['connect', origin, false, true, {method: 'fine-grained-pat', remember: false}]]);
});

test('pair work held by another tab is named, and connecting can be tried again', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {locale: 'ja', modes: ['cloudflare']});
    await page.evaluate(() => {window.open = () => null; window.connectionFixture.failNext('otherTab');});
    const connect = dialog.getByRole('button', {name: 'GitHub に接続', exact: true});
    await connect.click();
    await expect(dialog.getByRole('alert')).toContainText('ペア作業は、別のタブで続いています');
    await connect.click();
    await expect(dialog).toHaveCount(0);
});

test('a panel that reads the repository meanwhile keeps the method dialog and what was typed', async t => {
    const page = await (await open(t))();
    const dialog = await mount(page, {locale: 'en', modes: ['desktop']});
    await dialog.getByRole('button', {name: 'Authenticate with the credentials saved in Git', exact: true}).click();
    const method = page.getByRole('dialog', {name: 'Authenticate with the credentials saved in Git', exact: true});
    await method.getByRole('textbox', {name: 'GitHub account name'}).fill('fixture');
    const connect = method.getByRole('button', {name: 'Connect', exact: true});
    await page.evaluate(() => setPanelReading(true));
    await expect(connect).toBeDisabled();
    await page.evaluate(() => setPanelReading(false));
    await expect(connect).toBeEnabled();
    await expect(method.getByRole('textbox', {name: 'GitHub account name'})).toHaveValue('fixture');
});
