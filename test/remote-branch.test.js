import {test} from 'node:test';
import assert from 'node:assert/strict';
import {access, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';
import {commit, git, startFixture} from './smart-http-fixture.js';

const go = () => {};
const refs = dir => git(dir, 'for-each-ref', '--format=%(refname) %(objectname)');
const pull = (number, {head = 'main', base = 'main', repository = 'fixture/work', ...rest} = {}) => ({number, title: `PR ${number}`, state: 'open',
    draft: false, merged_at: null, head: {ref: head, sha: 'a'.repeat(40), repo: repository && {full_name: repository}},
    base: {ref: base, sha: 'b'.repeat(40), repo: {full_name: 'fixture/work'}}, ...rest});

/** `github` answers api.github.com, and `proxy` the connection's pull request routes; each gets the path with its query. */
async function start(t, {github = () => [], proxy = () => null, bearer = 'fixture-write'} = {}) {
    const fixture = await startFixture(t);
    const {client, bare} = fixture;
    git(client, 'switch', '-q', '-c', 'topic/walk');
    await writeFile(join(client, 'project.txt'), 'walk\n');
    const oid = commit(client, 'walk');
    git(client, 'switch', '-q', 'main');
    // `origin` names GitHub, so the fixture's own repository is pushed to by path.
    git(client, 'push', '-q', bare, 'topic/walk');
    git(client, 'update-ref', 'refs/remotes/origin/topic/walk', oid);
    const send = globalThis.fetch, asked = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        const {origin, pathname, search} = new URL(url);
        const answer = origin === 'https://api.github.com' ? github : pathname.startsWith('/v1/github/') ? proxy : null;
        if (answer) {
            asked.push(origin + pathname + search);
            const body = answer(pathname + search);
            return body ? Response.json(body) : Response.json({code: 'GITHUB_API_UNAVAILABLE'}, {status: 404});
        }
        const headers = new Headers(init.headers);
        headers.set('Origin', 'https://editor.example.invalid');
        return send(url, {...init, headers});
    });
    const session = async () => ({connection: {mode: 'desktop', proxyOrigin: fixture.origin}, bearer, expiresAt: Date.now() + 60000});
    const repository = await openRepository(directoryHandle(client));
    return {...fixture, fixture, oid, asked, session, repository, inspect: name => repository.remoteBranchDeletion(name, session, go),
        remove: (deletion, guard = go) => repository.deleteRemoteBranch(deletion, session, guard)};
}

test('deletes a branch on GitHub and origin/<name>, and leaves everything else as it was', async t => {
    const {bare, client, oid, inspect, remove, repository, session} = await start(t);
    git(client, 'config', 'branch.topic/walk.merge', 'refs/heads/topic/walk');
    git(client, 'pack-refs', '--all');
    const config = await readFile(join(client, '.git/config'), 'utf8');
    const before = {client: refs(client), bare: refs(bare), status: git(client, 'status', '--porcelain')};
    const deletion = await inspect('topic/walk');
    assert.deepEqual(deletion, {name: 'topic/walk', repository: 'fixture/work', oid, message: 'walk', gone: false, pullRequests: [],
        checked: ['main', 'topic/walk', 'origin/main'], containing: ['topic/walk'], unmerged: 0});
    assert.deepEqual({client: refs(client), bare: refs(bare)}, {client: before.client, bare: before.bare});
    await remove(deletion);
    const without = (text, ref) => text.split('\n').filter(line => !line.startsWith(ref + ' ')).join('\n');
    assert.equal(refs(bare), without(before.bare, 'refs/heads/topic/walk'));
    assert.equal(refs(client), without(before.client, 'refs/remotes/origin/topic/walk'));
    assert.equal(git(client, 'status', '--porcelain'), before.status);
    assert.equal(await readFile(join(client, '.git/config'), 'utf8'), config);
    await assert.rejects(access(join(client, '.git/refs/remotes/origin/topic')));
    assert.deepEqual((await repository.read()).originBranches, ['main']);
    // Undo creates it again at the same commit, also when no local branch has it any more.
    git(client, 'branch', '-qD', 'topic/walk');
    await repository.restoreRemoteBranch('topic/walk', oid, session, go);
    assert.equal(git(bare, 'rev-parse', 'topic/walk'), oid);
    assert.equal(git(client, 'rev-parse', 'origin/topic/walk'), oid);
    git(bare, 'fsck', '--no-progress');
});

test('counts the commits that only this branch has', async t => {
    const {client, inspect} = await start(t);
    git(client, 'branch', '-qD', 'topic/walk');
    const {checked, containing, unmerged} = await inspect('topic/walk');
    assert.deepEqual({checked, containing, unmerged}, {checked: ['main', 'origin/main'], containing: [], unmerged: 1});
});

test('refuses the default branch, and a branch that moved before or after it was confirmed', async t => {
    const {bare, client, seed, oid, inspect, remove, repository, session} = await start(t);
    await assert.rejects(inspect('main'), {code: 'remoteBranchDefault'});
    await assert.rejects(inspect('nothing'), {code: 'invalid'});
    const deletion = await inspect('topic/walk');
    git(seed, 'fetch', '-q', bare, 'topic/walk');
    git(seed, 'switch', '-q', '--detach', 'FETCH_HEAD');
    await writeFile(join(seed, 'project.txt'), 'newer\n');
    const newer = commit(seed, 'newer');
    git(seed, 'push', '-q', bare, 'HEAD:topic/walk');
    await assert.rejects(remove(deletion), {code: 'remoteBranchMoved'});
    await assert.rejects(inspect('topic/walk'), {code: 'remoteBranchMoved'});
    await assert.rejects(repository.restoreRemoteBranch('topic/walk', oid, session, go), {code: 'remoteBranchMoved'});
    assert.equal(git(bare, 'rev-parse', 'topic/walk'), newer);
    assert.equal(git(client, 'rev-parse', 'origin/topic/walk'), oid);
});

test('a branch that is gone from GitHub leaves only origin/<name> to remove', async t => {
    const {bare, client, asked, inspect, remove, requests} = await start(t);
    git(bare, 'branch', '-qD', 'topic/walk');
    const deletion = await inspect('topic/walk');
    assert.equal(deletion.gone, true);
    assert.deepEqual(asked, []);
    const sent = requests.length;
    await remove(deletion);
    assert.equal(requests.length, sent);
    assert.doesNotMatch(refs(client), /origin\/topic/u);
    assert.match(refs(client), /refs\/heads\/topic\/walk/u);
});

test('keeps the branch when GitHub refuses, when the panel moved on, and tells an unclear result', async t => {
    const {bare, client, fixture, inspect, remove} = await start(t);
    const before = {client: refs(client), bare: refs(bare)};
    const unchanged = () => assert.deepEqual({client: refs(client), bare: refs(bare)}, before);
    const deletion = await inspect('topic/walk');
    git(bare, 'config', 'receive.denyDeletes', 'true');
    await assert.rejects(remove(deletion), {code: 'remoteBranchRefused'});
    unchanged();
    git(bare, 'config', '--unset', 'receive.denyDeletes');
    for (let stop = 1; stop < 3; stop++) {
        let calls = 0;
        await assert.rejects(remove(deletion, () => {if (++calls === stop) throw new Error('stopped');}));
        unchanged();
    }
    // The answer is lost on its way: GitHub may or may not have deleted it.
    fixture.dropPush = true;
    await assert.rejects(remove(deletion), {code: 'remoteBranchUnknown'});
    fixture.dropPush = false;
    assert.equal(refs(client), before.client);
    assert.equal((await inspect('topic/walk')).gone, true);
});

test('names the open pull requests from or into the branch, and leaves out a fork\'s', async t => {
    const {asked, inspect} = await start(t, {github: path => path.includes('head=') ? [pull(12, {head: 'topic/walk'}),
        pull(13, {head: 'topic/walk', repository: 'other/work'}), pull(14, {head: 'topic/walk', repository: null})] : [pull(9, {head: 'more', base: 'topic/walk'})]});
    assert.deepEqual((await inspect('topic/walk')).pullRequests, [{number: 9, title: 'PR 9'}, {number: 12, title: 'PR 12'}]);
    assert.deepEqual(asked, ['head=fixture:topic%2Fwalk', 'base=topic%2Fwalk'].map(filter =>
        `https://api.github.com/repos/fixture/work/pulls?state=open&per_page=100&${filter}`));
});

test('asks the connection about the pull requests of a private repository, and says so when neither can tell', async t => {
    const pages = [[...Array(19).keys()].map(index => pull(100 + index)).concat(pull(50, {head: 'topic/walk', state: 'closed'})),
        [pull(12, {head: 'topic/walk'}), pull(13, {head: 'topic/walk'}), pull(9, {base: 'topic/walk'}), pull(8, {head: 'topic/walk', merged_at: '2026-12-01T00:00:00Z'})]];
    let available = true;
    const {asked, inspect} = await start(t, {github: () => null, proxy: path => {
        if (!available) return null;
        const page = /\?page=(\d+)$/u.exec(path)?.[1];
        // The list names no repository for a head; the pull request itself does.
        if (page) return pages[page - 1].map(({head, base, ...rest}) => ({...rest, head: {ref: head.ref, sha: head.sha}, base: {ref: base.ref, sha: base.sha}}));
        const number = Number(path.split('/').pop());
        return {...pull(number, {head: 'topic/walk', repository: number === 13 ? 'other/work' : 'fixture/work'}), html_url: 'https://github.com/fixture/work/pull/' + number,
            user: {login: 'fixture'}, body: '', changed_files: 1, additions: 1, deletions: 0, commits: 1, mergeable: null, updated_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z'};
    }});
    assert.deepEqual((await inspect('topic/walk')).pullRequests, [{number: 12, title: 'PR 12'}, {number: 9, title: 'PR 9'}]);
    assert.equal(asked.filter(url => url.includes('page=') && !url.startsWith('https://api')).length, 2);
    available = false;
    assert.equal((await inspect('topic/walk')).pullRequests, null);
});

test('needs a session that may write', async t => {
    const {repository, session} = await start(t);
    await assert.rejects(repository.remoteBranchDeletion('topic/walk', async (remote, write) => write ? null : session(), go), {code: 'session'});
});
