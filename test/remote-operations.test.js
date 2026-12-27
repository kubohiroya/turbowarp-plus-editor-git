import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {GitPanelError, openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';
import {commit, git, remote, startFixture} from './smart-http-fixture.js';

test('panel operations preserve worktrees on rejected pulls and never retry an uncertain push', async t => {
    const fixture = await startFixture(t);
    const {client, seed, bare} = fixture;
    const source = join(client, 'project.txt');
    const files = [source, join(client, '.git/index'), join(client, '.git/config')];
    const capture = () => Promise.all(files.map(file => readFile(file)));
    const fetch = globalThis.fetch;
    let editDuringRequest = false;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        if (editDuringRequest) {
            editDuringRequest = false;
            await writeFile(source, 'external edit during network request\n');
        }
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        return fetch(url, {...init, headers});
    });
    let allowWrite = false;
    const session = async (target, write) => {
        assert.equal(target, remote);
        if (write && !allowWrite) return null;
        return {connection: {mode: 'desktop', proxyOrigin: fixture.origin},
            bearer: allowWrite ? 'fixture-write' : 'fixture-read', expiresAt: Date.now() + 60000};
    };
    let failPath;
    let protectedPath;
    const repository = await openRepository(directoryHandle(client, filename => {
        if (filename === protectedPath) throw new DOMException('Blocked by the browser', 'SecurityError');
        if (filename === failPath) {failPath = undefined; throw new Error('Fixture write failure');}
    }));
    const operate = (action, guard = () => {}) => repository.remoteOperation(action, session, guard);
    const initial = git(client, 'rev-parse', 'HEAD');
    assert.equal((await repository.read()).upstream.state, 'same');
    const beforeFetch = await capture();
    await writeFile(join(seed, 'project.txt'), 'incoming\n');
    const incoming = commit(seed, 'incoming');
    git(seed, 'push', bare, 'main');
    const beforeCheck = Date.now();
    await operate('fetch');
    const checkedAt = (await repository.readSummary()).checkedAt;
    assert.ok(checkedAt >= beforeCheck && checkedAt <= Date.now());
    const checkRecord = join(client, '.git/tw-plus-remote-check.json');
    const lastCheck = await readFile(checkRecord);
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), incoming);
    assert.equal(git(client, 'rev-parse', 'HEAD'), initial);
    assert.deepEqual(await capture(), beforeFetch);
    assert.deepEqual((await repository.read()).upstream, {state: 'behind', ahead: 0, behind: 1});

    await writeFile(source, 'local edit\n');
    const dirty = await capture();
    const requestCount = fixture.requests.length;
    await assert.rejects(operate('pull'), {code: 'pullUnsafe'});
    assert.deepEqual(await readFile(checkRecord), lastCheck);
    assert.equal(fixture.requests.length, requestCount);
    assert.deepEqual(await capture(), dirty);
    await writeFile(source, 'initial\n');
    editDuringRequest = true;
    await assert.rejects(operate('pull'), {code: 'changed'});
    assert.equal(git(client, 'rev-parse', 'HEAD'), initial);
    assert.equal(await readFile(source, 'utf8'), 'external edit during network request\n');
    await writeFile(source, 'initial\n');
    await assert.rejects(operate('pull', () => {throw new GitPanelError('pullUnsafe');}), {code: 'pullUnsafe'});
    failPath = join(client, '.git/index');
    const beforeWriteFailure = await capture();
    await assert.rejects(operate('pull'), /Fixture write failure/);
    assert.deepEqual(await readFile(checkRecord), lastCheck);
    assert.equal(git(client, 'rev-parse', 'HEAD'), initial);
    assert.deepEqual(await capture(), beforeWriteFailure);
    protectedPath = join(client, '.git/index');
    await assert.rejects(operate('pull'), {name: 'SecurityError'});
    assert.deepEqual(await capture(), beforeWriteFailure);
    protectedPath = checkRecord;
    await operate('pull');
    assert.deepEqual(await readFile(checkRecord), lastCheck);
    protectedPath = undefined;
    assert.equal(git(client, 'rev-parse', 'HEAD'), incoming);
    assert.equal(await readFile(source, 'utf8'), 'incoming\n');
    assert.equal(git(client, 'status', '--porcelain'), '');

    const writesBefore = fixture.upstream.length;
    await assert.rejects(operate('push'), {code: 'session'});
    assert.equal(fixture.upstream.length, writesBefore);
    allowWrite = true;
    await writeFile(source, 'outgoing\n');
    const pushed = commit(client, 'outgoing');
    const beforePushCheck = Date.now();
    await operate('push');
    assert.ok((await repository.readSummary()).checkedAt >= beforePushCheck);
    const confirmedPush = await readFile(checkRecord);
    assert.equal(git(bare, 'rev-parse', 'main'), pushed);
    assert.equal(git(bare, 'show', 'main:project.txt'), 'outgoing');
    await writeFile(source, 'response dropped\n');
    const uncertain = commit(client, 'response dropped');
    fixture.dropPush = true;
    const writeCount = () => fixture.upstream.filter(request => request.method === 'POST' &&
        request.path.endsWith('/git-receive-pack')).length;
    const count = writeCount();
    await assert.rejects(operate('push'), {code: 'pushUnknown'});
    assert.deepEqual(await readFile(checkRecord), confirmedPush);
    assert.equal(writeCount(), count + 1);
    assert.equal(git(bare, 'rev-parse', 'main'), uncertain);
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), pushed);
    await assert.rejects(operate('push'), {code: 'pushUnknown'});
    assert.equal(writeCount(), count + 1);
    fixture.dropPush = false;
    await operate('fetch');
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), uncertain);

    git(seed, 'pull', '--ff-only', bare, 'main');
    await writeFile(join(seed, 'project.txt'), 'diverged remotely\n');
    const divergedRemote = commit(seed, 'diverged remotely');
    git(seed, 'push', bare, 'main');
    await writeFile(source, 'diverged locally\n');
    const local = commit(client, 'diverged locally');
    const beforeDiverged = await capture();
    await assert.rejects(operate('pull'), {code: 'diverged'});
    assert.equal(git(client, 'rev-parse', 'HEAD'), local);
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), uncertain);
    assert.deepEqual(await capture(), beforeDiverged);
    assert.deepEqual(await repository.remoteOperation('pull', session, () => {}, undefined, true),
        {mergeFrom: 'refs/remotes/origin/main'});
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), divergedRemote);
    assert.equal(git(client, 'rev-parse', 'HEAD'), local);
    assert.deepEqual(await capture(), beforeDiverged);
});

test('a push response that fails after its report-status leaves the outcome unknown', async t => {
    const fixture = await startFixture(t);
    const {client, bare} = fixture;
    const fetch = globalThis.fetch;
    let truncate = false;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        const response = await fetch(url, {...init, headers});
        if (!truncate || init.method !== 'POST') return response;
        const bytes = new Uint8Array(await response.arrayBuffer());
        const body = new ReadableStream({
            start(controller) {controller.enqueue(bytes);},
            pull(controller) {controller.error(new TypeError('network error'));}
        });
        return new Response(body, {status: response.status, headers: response.headers});
    });
    const session = async () => ({connection: {mode: 'desktop', proxyOrigin: fixture.origin},
        bearer: 'fixture-write', expiresAt: Date.now() + 60000});
    const repository = await openRepository(directoryHandle(client));
    const tracking = git(client, 'rev-parse', 'refs/remotes/origin/main');
    await writeFile(join(client, 'project.txt'), 'truncated response\n');
    const pushed = commit(client, 'truncated response');
    truncate = true;
    await assert.rejects(repository.remoteOperation('push', session, () => {}), {code: 'pushUnknown'});
    assert.equal(git(bare, 'rev-parse', 'main'), pushed);
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), tracking);
});

test('a branch made from origin/<name> fetches, pulls and pushes the remote branch of the same name without tracking config', async t => {
    const fixture = await startFixture(t);
    const {client, seed, bare} = fixture;
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, init) => {
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        return fetch(url, {...init, headers});
    });
    const session = async (target, write) => ({connection: {mode: 'desktop', proxyOrigin: fixture.origin},
        bearer: write ? 'fixture-write' : 'fixture-read', expiresAt: Date.now() + 60000});
    // GitHub has a second branch, already fetched into origin/shared.
    git(seed, 'switch', '-q', '-c', 'shared');
    await writeFile(join(seed, 'project.txt'), 'shared 1\n');
    commit(seed, 'shared 1');
    git(seed, 'push', '-q', bare, 'shared');
    git(client, 'fetch', '-q', bare, 'refs/heads/shared:refs/remotes/origin/shared');
    const config = await readFile(join(client, '.git/config'));
    const repository = await openRepository(directoryHandle(client));
    await repository.localOperation({kind: 'createBranch', name: 'shared', fromRemote: true, checkout: true}, () => {});
    assert.equal(git(client, 'branch', '--show-current'), 'shared');
    assert.deepEqual(await readFile(join(client, '.git/config')), config);
    // GitHub moves on; fetch and pull follow refs/heads/shared.
    await writeFile(join(seed, 'project.txt'), 'shared 2\n');
    const second = commit(seed, 'shared 2');
    git(seed, 'push', '-q', bare, 'shared');
    await repository.remoteOperation('fetch', session, () => {});
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/shared'), second);
    await repository.remoteOperation('pull', session, () => {});
    assert.equal(git(client, 'rev-parse', 'HEAD'), second);
    assert.equal(await readFile(join(client, 'project.txt'), 'utf8'), 'shared 2\n');
    // A local record goes to GitHub's branch of the same name.
    await writeFile(join(client, 'project.txt'), 'shared 3\n');
    await repository.localOperation({kind: 'stage', paths: ['project.txt']}, () => {});
    await repository.localOperation({kind: 'commit', message: 'shared 3', author: {name: 'Editor', email: 'editor@example.invalid'}}, () => {});
    const third = git(client, 'rev-parse', 'HEAD');
    await repository.remoteOperation('push', session, () => {});
    assert.equal(git(bare, 'rev-parse', 'refs/heads/shared'), third);
    assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), git(seed, 'rev-parse', 'main'));
    assert.deepEqual(await readFile(join(client, '.git/config')), config);
});

test('fetch on a branch GitHub does not have updates the other branches, and pull says so', async t => {
    const fixture = await startFixture(t);
    const {client, seed, bare} = fixture;
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, init) => {
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        return fetch(url, {...init, headers});
    });
    const session = async () => ({connection: {mode: 'desktop', proxyOrigin: fixture.origin},
        bearer: 'fixture-read', expiresAt: Date.now() + 60000});
    git(client, 'switch', '-q', '-c', 'local-only');
    await writeFile(join(seed, 'project.txt'), 'incoming\n');
    const incoming = commit(seed, 'incoming');
    git(seed, 'push', '-q', bare, 'main');
    const repository = await openRepository(directoryHandle(client));
    const head = git(client, 'rev-parse', 'HEAD');
    await assert.rejects(repository.remoteOperation('pull', session, () => {}), {code: 'unpublished'});
    assert.notEqual(git(client, 'rev-parse', 'refs/remotes/origin/main'), incoming);
    assert.deepEqual(await repository.remoteOperation('fetch', session, () => {}), {unpublished: true});
    assert.equal(git(client, 'rev-parse', 'refs/remotes/origin/main'), incoming);
    assert.equal(git(client, 'rev-parse', 'HEAD'), head);
    assert.equal((await repository.readSummary()).checkedAt, undefined);
});
