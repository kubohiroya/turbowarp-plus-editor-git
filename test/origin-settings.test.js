import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {openRepository, originInput} from '../dist/repository.js';
import {directoryHandle} from './directory.js';
import {commit, git, remote, startFixture} from './smart-http-fixture.js';

const go = () => {};
const config = dir => readFile(join(dir, '.git/config'), 'utf8');
const refs = dir => git(dir, 'for-each-ref', '--format=%(refname) %(objectname)');
const connect = (t, fixture) => {
    const fetch = globalThis.fetch;
    t.mock.method(globalThis, 'fetch', (url, init) => {
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        return fetch(url, {...init, headers});
    });
    return async () => ({connection: {mode: 'desktop', proxyOrigin: fixture.origin}, bearer: 'fixture-write', expiresAt: Date.now() + 60000});
};

test('only a GitHub HTTPS address without credentials is taken as a destination', () => {
    for (const value of ['https://github.com/fixture/work', ' https://github.com/fixture/work.git\n', 'https://github.com/fixture/work/'])
        assert.equal(originInput(value), remote, value);
    for (const value of ['', 'fixture/work', 'git@github.com:fixture/work.git', 'ssh://git@github.com/fixture/work.git',
        'http://github.com/fixture/work', 'https://token@github.com/fixture/work', 'https://gitlab.com/fixture/work',
        'https://github.com/fixture', 'https://github.com/fixture/work/pulls', 'https://github.com/fixture/work?tab=readme'])
        assert.equal(originInput(value), null, value);
});

test('a repository without an origin gets one and sends its commits to an empty GitHub repository', async t => {
    const fixture = await startFixture(t), {client, bare, root} = fixture;
    const session = connect(t, fixture);
    git(client, 'remote', 'remove', 'origin');
    await rm(bare, {recursive: true});
    git(root, 'init', '-q', '--bare', '-b', 'main', bare);
    git(bare, 'config', 'http.receivepack', 'true');
    const before = await config(client), head = git(client, 'rev-parse', 'HEAD');
    const repository = await openRepository(directoryHandle(client));
    assert.equal((await repository.readSendStatus()).origin, undefined);
    await repository.writeOrigin({from: undefined, to: 'https://github.com/fixture/work'}, go);
    assert.equal(git(client, 'remote', 'get-url', 'origin'), remote);
    assert.equal(git(client, 'config', 'remote.origin.fetch'), '+refs/heads/*:refs/remotes/origin/*');
    assert.ok((await config(client)).startsWith(before.trimEnd()));
    // Nothing is known about the new place until it answers, and an empty one answers with no branch.
    assert.equal((await repository.readSendStatus()).upstream.state, 'unknown');
    await repository.remoteOperation('fetch', session, go);
    assert.equal((await repository.readSendStatus()).upstream.state, 'unknown');
    await repository.remoteOperation('push', session, go);
    assert.equal(git(bare, 'rev-parse', 'refs/heads/main'), head);
    assert.equal((await repository.readSendStatus()).upstream.state, 'same');
});

test('changing the destination drops what was read from the previous one and keeps everything else', async t => {
    const {client, seed} = await startFixture(t);
    git(client, 'remote', 'add', 'upstream', 'https://github.com/school/work.git');
    const head = git(client, 'rev-parse', 'HEAD');
    git(client, 'update-ref', 'refs/remotes/upstream/main', head);
    git(client, 'branch', 'mine');
    git(client, 'update-ref', 'refs/remotes/origin/feature/deep', head);
    git(client, 'pack-refs', '--all');
    git(client, 'update-ref', 'refs/remotes/origin/nested/loose', head);
    git(client, 'update-ref', 'refs/pull/origin/3/head', head);
    git(client, 'update-ref', 'refs/tw-plus/sent/abc', head);
    git(client, 'config', 'remote.origin.pushurl', 'https://github.com/fixture/elsewhere.git');
    git(client, 'config', 'branch.mine.remote', 'upstream');
    git(client, 'config', 'branch.mine.merge', 'refs/heads/main');
    git(client, 'config', 'branch.main.description', 'kept');
    await writeFile(join(client, 'project.txt'), 'edited\n');
    const repository = await openRepository(directoryHandle(client));
    assert.deepEqual((await repository.readSendStatus()).otherRemotes, ['upstream']);
    const next = 'https://github.com/fixture/next.git';

    // Another program changed it meanwhile, a bad address, or the panel moved on: nothing is written.
    const untouched = [await config(client), refs(client)];
    await assert.rejects(repository.writeOrigin({from: 'https://github.com/fixture/other.git', to: next}, go), {code: 'changed'});
    await assert.rejects(repository.writeOrigin({from: undefined, to: next}, go), {code: 'changed'});
    await assert.rejects(repository.writeOrigin({from: remote, to: 'git@github.com:fixture/next.git'}, go), {code: 'INVALID_REMOTE'});
    let calls = 0;
    await assert.rejects(repository.writeOrigin({from: remote, to: next}, () => {if (++calls > 4) throw new Error('moved on');}), /moved on/);
    assert.deepEqual([await config(client), refs(client)], untouched);

    await repository.writeOrigin({from: remote, to: next}, go);
    assert.equal(refs(client), [`refs/heads/main ${head}`, `refs/heads/mine ${head}`, `refs/remotes/upstream/main ${head}`].join('\n'));
    assert.equal(git(client, 'config', '--get-regexp', '^(remote|branch)\\.'), [
        `remote.origin.url ${next}`, 'remote.origin.fetch +refs/heads/*:refs/remotes/origin/*', 'branch.main.description kept',
        'remote.upstream.url https://github.com/school/work.git', 'remote.upstream.fetch +refs/heads/*:refs/remotes/upstream/*',
        'branch.mine.remote upstream', 'branch.mine.merge refs/heads/main'].join('\n'));
    assert.deepEqual((await readdir(join(client, '.git/refs/remotes'))).filter(name => name === 'origin'), []);
    assert.equal(await readFile(join(client, 'project.txt'), 'utf8'), 'edited\n');
    const status = await repository.readSendStatus();
    assert.deepEqual([status.origin, status.upstream.state, status.checkedAt], [next, 'unknown', undefined]);
    // A commit that the previous place had is not known to be, or not to be, on the new one.
    await assert.rejects(repository.localOperation({kind: 'amendCommit', head, message: 'again', author: {name: 'A', email: 'a@example.invalid'}}, go),
        {code: 'amendUnknown'});
    assert.equal(git(seed, 'status', '--porcelain'), '');
    git(client, 'fsck', '--strict');
});

test('detaching removes the destination only, and a branch named as an old folder can follow', async t => {
    const fixture = await startFixture(t), {client, seed, bare} = fixture;
    const session = connect(t, fixture);
    git(client, 'update-ref', 'refs/remotes/origin/topic/one', 'HEAD');
    const head = git(client, 'rev-parse', 'HEAD'), other = git(client, 'config', 'http.corsProxy');
    const repository = await openRepository(directoryHandle(client));
    await repository.writeOrigin({from: remote, to: null}, go);
    assert.equal(git(client, 'remote'), '');
    assert.equal(refs(client), `refs/heads/main ${head}`);
    assert.equal(git(client, 'config', 'http.corsProxy'), other);
    assert.throws(() => git(client, 'config', 'branch.main.remote'));
    await assert.rejects(stat(join(client, '.git/tw-plus-remote-check.json')), {code: 'ENOENT'});
    assert.equal(git(bare, 'rev-parse', 'main'), head);
    await repository.writeOrigin({from: undefined, to: null}, go);
    // Attached again to a repository with other commits: they are told, and never overwritten.
    await repository.writeOrigin({from: undefined, to: remote}, go);
    git(seed, 'checkout', '-q', '--orphan', 'topic');
    await writeFile(join(seed, 'project.txt'), 'unrelated\n');
    const unrelated = commit(seed, 'unrelated');
    git(seed, 'push', '-q', '--force', bare, 'topic:main', 'topic:topic');
    await assert.rejects(repository.remoteOperation('push', session, go), {code: 'diverged'});
    await repository.remoteOperation('fetch', session, go);
    const {upstream} = await repository.readSendStatus();
    assert.deepEqual([upstream.state, upstream.ahead, upstream.behind], ['diverged', 1, 1]);
    assert.equal(git(bare, 'rev-parse', 'main'), unrelated);
    git(client, 'update-ref', 'refs/remotes/origin/topic', unrelated);
    git(client, 'fsck', '--strict');
});
