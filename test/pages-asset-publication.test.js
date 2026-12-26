// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {publishPagesAssets} from '../dist/pages-asset-publication.js';
import {directoryHandle} from './directory.js';
import {commit, git, remote, startFixture} from './smart-http-fixture.js';

const data = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
const sha256 = createHash('sha256').update(data).digest('hex');
const file = {path: `tw-plus-assets/${sha256}.svg`, sha256, bytes: data};
const sends = fixture => fixture.upstream.filter(request => request.method === 'POST' && request.path.endsWith('/git-receive-pack')).length;

async function setup(t) {
    const fixture = await startFixture(t);
    git(fixture.client, 'config', 'user.name', 'Asset Author');
    git(fixture.client, 'config', 'user.email', 'asset@example.invalid');
    const writes = [];
    const root = directoryHandle(fixture.client, path => {writes.push(path);});
    const capture = async () => Promise.all(['project.txt', '.git/HEAD', '.git/index', '.git/config'].map(path =>
        readFile(join(fixture.client, path))));
    const getSession = async target => {
        assert.equal(target, remote);
        return {connection: {mode: 'desktop', proxyOrigin: fixture.origin}, bearer: 'fixture-write', expiresAt: Date.now() + 60_000};
    };
    const fetch = async (url, init) => {
        const headers = new Headers(init.headers);headers.set('Origin', 'https://editor.example.invalid');
        return globalThis.fetch(url, {...init, headers});
    };
    return {fixture, writes, capture, options: {root, remote, branch: 'main', folder: '/', getSession, fetch, files: [file]}};
}

for (const folder of ['/', '/docs']) {
    test(`publishes assets under ${folder}, preserving remote files and every local Git write boundary`, async t => {
        const {fixture, writes, capture, options} = await setup(t);
        const {client, seed, bare} = fixture;
        const prefix = folder === '/docs' ? 'docs/' : '';
        await mkdir(join(seed, prefix, 'tw-plus-assets'), {recursive: true});
        await writeFile(join(seed, prefix, 'index.html'), '<h1>Existing site</h1>');
        await writeFile(join(seed, prefix, 'tw-plus-assets/keep.txt'), 'unrelated');
        git(seed, 'add', '.');const base = commit(seed, 'existing Pages files');git(seed, 'push', bare, 'main');
        await writeFile(join(client, 'project.txt'), 'unsaved local source');
        const before = await capture();const refs = git(client, 'for-each-ref');
        const result = await publishPagesAssets({...options, base, folder});
        assert.equal(result.changed, true);
        assert.deepEqual(result.paths, [prefix + file.path]);
        assert.equal(git(bare, 'rev-parse', 'main'), result.commit);
        assert.equal(git(bare, 'show', 'main:' + prefix + 'index.html'), '<h1>Existing site</h1>');
        assert.equal(git(bare, 'show', 'main:' + prefix + 'tw-plus-assets/keep.txt'), 'unrelated');
        assert.equal(git(bare, 'show', 'main:' + prefix + file.path), new TextDecoder().decode(data));
        assert.deepEqual(await capture(), before);
        assert.equal(git(client, 'for-each-ref'), refs);
        assert.deepEqual(writes, []);
        const sent = sends(fixture);
        const again = await publishPagesAssets({...options, base: result.commit, folder});
        assert.deepEqual(again, {...result, changed: false});
        assert.equal(sends(fixture), sent, 'repeating identical data must not push another commit');
        assert.deepEqual(await capture(), before);
        assert.deepEqual(writes, []);
    });
}

test('rejects an occupied content address without replacing it or touching the local checkout', async t => {
    const {fixture, writes, capture, options} = await setup(t);
    await mkdir(join(fixture.seed, 'tw-plus-assets'));
    await writeFile(join(fixture.seed, file.path), 'someone else’s file');
    git(fixture.seed, 'add', '.');const base = commit(fixture.seed, 'occupied address');git(fixture.seed, 'push', fixture.bare, 'main');
    const before = await capture();
    await assert.rejects(publishPagesAssets({...options, base}), {code: 'unsupported'});
    assert.equal(sends(fixture), 0);
    assert.equal(git(fixture.bare, 'show', 'main:' + file.path), 'someone else’s file');
    assert.deepEqual(await capture(), before);assert.deepEqual(writes, []);
});

test('validates paths, hashes, permission and cancellation before sending any file', async t => {
    const {fixture, options, writes} = await setup(t);
    const base = git(fixture.bare, 'rev-parse', 'main');
    for (const bad of [{...file, path: '../index.html'}, {...file, bytes: new Uint8Array([1])}]) {
        await assert.rejects(publishPagesAssets({...options, base, files: [bad]}), {code: 'invalid'});
    }
    await assert.rejects(publishPagesAssets({...options, base, getSession: async () => null}), {code: 'session'});
    const controller = new AbortController();controller.abort();
    await assert.rejects(publishPagesAssets({...options, base, signal: controller.signal}));
    assert.equal(sends(fixture), 0);assert.deepEqual(writes, []);
});

test('checks the remote base again immediately before push', async t => {
    const {fixture, options, capture} = await setup(t);
    const base = git(fixture.bare, 'rev-parse', 'main');
    const before = await capture();let discoveries = 0;let updated;
    const fetch = async (url, init) => {
        if (String(url).endsWith('service=git-receive-pack') && ++discoveries === 2) {
            await writeFile(join(fixture.seed, 'project.txt'), 'concurrent change');
            updated = commit(fixture.seed, 'concurrent change');git(fixture.seed, 'push', fixture.bare, 'main');
        }
        return options.fetch(url, init);
    };
    await assert.rejects(publishPagesAssets({...options, base, fetch}), {code: 'changed'});
    assert.equal(git(fixture.bare, 'rev-parse', 'main'), updated);
    assert.equal(sends(fixture), 0);assert.deepEqual(await capture(), before);
});

test('does not retry an uncertain publication and reports the proposed commit for inspection', async t => {
    const {fixture, options, capture} = await setup(t);
    const base = git(fixture.bare, 'rev-parse', 'main');const before = await capture();
    fixture.dropPush = true;
    await assert.rejects(publishPagesAssets({...options, base}), error => {
        assert.equal(error.code, 'pushUnknown');
        assert.equal(error.publication.commit, git(fixture.bare, 'rev-parse', 'main'));
        assert.deepEqual(error.publication.paths, [file.path]);return true;
    });
    assert.equal(sends(fixture), 1);
    await assert.rejects(publishPagesAssets({...options, base}), {code: 'changed'});
    assert.equal(sends(fixture), 1);assert.deepEqual(await capture(), before);
});

test('the publication commit uses the chosen account, then Git settings, then the local author', async t => {
    const {fixture, options} = await setup(t);
    const {client, bare} = fixture;
    const base = () => git(bare, 'rev-parse', 'main');
    const signed = oid => git(bare, 'log', '-1', '--format=%an <%ae>|%cn <%ce>', oid);
    const files = await Promise.all(['a', 'b', 'c'].map(async text => {
        const bytes = new TextEncoder().encode(text);
        const hash = createHash('sha256').update(bytes).digest('hex');
        return [{path: `tw-plus-assets/${hash}.txt`, sha256: hash, bytes}];
    }));
    const localAuthor = {name: 'Local Author', email: 'local@example.invalid'};
    const author = {name: 'Chosen Account', email: 'chosen@example.invalid'};
    const chosen = await publishPagesAssets({...options, base: base(), files: files[0], author, localAuthor});
    assert.equal(signed(chosen.commit), 'Chosen Account <chosen@example.invalid>|Chosen Account <chosen@example.invalid>');
    const configured = await publishPagesAssets({...options, base: base(), files: files[1], localAuthor});
    assert.equal(signed(configured.commit), 'Asset Author <asset@example.invalid>|Asset Author <asset@example.invalid>');
    git(client, 'config', '--unset', 'user.name');git(client, 'config', '--unset', 'user.email');
    const local = await publishPagesAssets({...options, base: base(), files: files[2], localAuthor});
    assert.equal(signed(local.commit), 'Local Author <local@example.invalid>|Local Author <local@example.invalid>');
    await assert.rejects(publishPagesAssets({...options, base: base()}), {code: 'author'});
    await assert.rejects(publishPagesAssets({...options, base: base(), localAuthor, author: {name: 'x', email: 'bad'}}), {code: 'author'});
});
