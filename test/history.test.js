import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

// A history with branches, a merge, origin refs, a tag-only commit, and committer times that can be set per commit.
async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-history-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    let clock = 1_700_000_000;
    const git = (args, time) => execFileSync('git', args, {cwd: root, encoding: 'utf8', env: {...process.env,
        GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'fixture@example.invalid', ...(time ? {GIT_AUTHOR_DATE: `@${time} +0000`, GIT_COMMITTER_DATE: `@${time} +0000`} : {})}}).trimEnd();
    const commit = async (message, time = clock += 60) => {
        await fs.writeFile(path.join(root, 'notes.txt'), message + '\n');
        git(['add', '.']);
        git(['commit', '-qm', message + '\n\nBody line'], time);
        return git(['rev-parse', 'HEAD']);
    };
    git(['init', '-q', '-b', 'main']);
    const c = {};
    c.a = await commit('a');
    c.b = await commit('b');
    git(['switch', '-q', '-c', 'feature']);
    c.f1 = await commit('f1');
    c.f2 = await commit('f2');
    git(['switch', '-q', 'main']);
    c.c = await commit('c');
    git(['merge', '-q', '--no-ff', '-X', 'theirs', '-m', 'merge feature', 'feature'], clock += 60);
    c.m = git(['rev-parse', 'HEAD']);
    // topic starts from a; its second commit's committer time runs a little backwards.
    git(['switch', '-q', '-c', 'topic', c.a]);
    c.t1 = await commit('t1');
    c.t2 = await commit('t2', clock - 600);
    // Only origin/extra reaches x; only a tag reaches the tagged commit; nothing reaches the dangling one.
    git(['switch', '-q', '-c', 'temporary', c.b]);
    c.x = await commit('x');
    git(['update-ref', 'refs/remotes/origin/extra', c.x]);
    c.tagged = await commit('tagged');
    git(['tag', 'only-a-tag', c.tagged]);
    git(['switch', '-q', 'main']);
    git(['branch', '-q', '-D', 'temporary']);
    git(['update-ref', 'refs/remotes/origin/main', c.c]);
    git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
    return {root, git, c, repository: await openRepository(directoryHandle(root))};
}
const readAll = async (repository, limit) => {
    const pages = [];
    let cursor;
    do {
        const page = await repository.history({limit, after: cursor});
        pages.push(page.commits);
        cursor = page.cursor;
    } while (cursor);
    return pages;
};

test('project checkout proof compares tracked project inputs, including files hidden by gitignore', async t => {
    const {root, git, repository} = await fixture(t);
    await fs.mkdir(path.join(root, 'game/assets'), {recursive: true});
    await fs.writeFile(path.join(root, 'game/project.source.json'), '{"version":1}');
    await fs.writeFile(path.join(root, 'game/assets/first.svg'), 'blue');
    await fs.writeFile(path.join(root, '.gitignore'), 'game/assets/extra.svg\n');
    git(['add', 'game', '.gitignore']);
    git(['commit', '-qm', 'Add a project']);
    const expected = {branch: 'main', head: git(['rev-parse', 'HEAD'])};
    const read = () => repository.projectCheckoutFingerprint('game', expected);
    const clean = await read();
    assert.ok(clean);
    await fs.writeFile(path.join(root, 'game/readme.txt'), 'Unrelated file');
    assert.equal(await read(), clean);
    await fs.writeFile(path.join(root, 'game/assets/extra.svg'), 'red');
    assert.equal(await read(), null);
    await fs.rm(path.join(root, 'game/assets/extra.svg'));
    await fs.writeFile(path.join(root, 'game/assets/first.svg'), 'pink');
    assert.equal(await read(), null);
    git(['restore', 'game/assets/first.svg']);
    git(['switch', '-qc', 'another']);
    assert.equal(await read(), null);
});
const assertTopological = commits => {
    const row = new Map(commits.map((commit, index) => [commit.oid, index]));
    for (const commit of commits) for (const parent of commit.parents) {
        if (row.has(parent)) assert.ok(row.get(parent) > row.get(commit.oid), `${commit.message} is above its parent`);
    }
};

async function observeRemote({root, git}, oid, checkedAt = Date.parse('2026-11-29T08:00:00Z')) {
    git(['config', 'remote.origin.url', 'https://github.com/fixture/history.git']);
    await fs.writeFile(path.join(root, '.git/tw-plus-remote-check.json'), JSON.stringify({
        version: 1, repository: 'fixture/history', ref: 'refs/remotes/origin/main', oid, checkedAt
    }));
}

test('commit publication uses observed remote ancestry across branches and preserves HEAD and index', async t => {
    const data = await fixture(t), {root, git, c, repository} = data;
    const oids = Object.values(c);
    assert.ok(Object.values((await repository.readCommitPublication(oids)).states).every(value => value === 'unknown'));
    await observeRemote(data, c.c);
    const beforeIndex = await fs.readFile(path.join(root, '.git/index')), head = git(['rev-parse', 'HEAD']);
    const result = await repository.readCommitPublication(oids);
    const remote = new Set(git(['rev-list', '--remotes=origin']).split('\n'));
    for (const oid of oids) assert.equal(result.states[oid], remote.has(oid) ? 'pushed' : 'unpushed');
    assert.equal(result.checkedAt, Date.parse('2026-11-29T08:00:00Z'));
    assert.equal(result.checkedBranch, 'origin/main');
    assert.deepEqual(result.refs, ['origin/extra', 'origin/main']);
    assert.equal(git(['rev-parse', 'HEAD']), head);
    assert.deepEqual(await fs.readFile(path.join(root, '.git/index')), beforeIndex);
    await assert.rejects(repository.readCommitPublication(['../HEAD']), {code: 'invalid'});
    git(['config', 'remote.origin.url', 'https://github.com/fixture/changed.git']);
    const stale = await repository.readCommitPublication(oids);
    assert.equal(stale.checkedAt, undefined);
    assert.ok(Object.values(stale.states).every(value => value === 'unknown'));
    await observeRemote(data, c.c);
    git(['update-ref', 'refs/remotes/origin/main', c.m]);
    assert.ok(Object.values((await repository.readCommitPublication(oids)).states).every(value => value === 'unknown'));
    await observeRemote(data, c.m, Date.parse('2026-11-29T09:00:00Z'));
    assert.equal((await repository.readCommitPublication(oids)).states[c.f1], 'pushed', 'merged feature ancestry is reflected');
});

test('incomplete remote history never marks an unproven commit unpushed', async t => {
    const data = await fixture(t), {root, c, repository} = data;
    await observeRemote(data, c.c);
    await fs.rm(path.join(root, '.git/objects', c.b.slice(0, 2), c.b.slice(2)));
    const result = await repository.readCommitPublication([c.c, c.x, c.m, c.a]);
    assert.deepEqual(result.states, {[c.c]: 'pushed', [c.x]: 'pushed', [c.m]: 'unknown', [c.a]: 'unknown'});
});

test('history lists every commit reachable from the branches, origin and HEAD once, children above parents', async t => {
    const {root, git, c, repository} = await fixture(t);
    const [commits] = await readAll(repository, 100);
    const expected = git(['rev-list', '--branches', '--remotes=origin', 'HEAD']).split('\n').sort();
    assert.deepEqual(commits.map(commit => commit.oid).sort(), expected);
    assert.equal(new Set(commits.map(commit => commit.oid)).size, commits.length);
    // `--all` also reaches the tag-only commit, which the history leaves out on purpose.
    assert.deepEqual(git(['log', '--all', '--format=%H']).split('\n').filter(oid => !expected.includes(oid)), [c.tagged]);
    assertTopological(commits);
    // Newest committer time first, except that t2, whose time runs backwards, still comes above its parent t1.
    assert.deepEqual(commits.map(commit => commit.message), ['x', 'merge feature', 'c', 'f2', 'f1', 'b', 't2', 't1', 'a']);
    const byOid = new Map(commits.map(commit => [commit.oid, commit]));
    assert.deepEqual(byOid.get(c.m).parents, [c.c, c.f2]);
    assert.equal(byOid.get(c.m).message, 'merge feature');
    assert.equal(byOid.get(c.a).message, 'a', 'only the first line of the message');
    assert.equal(byOid.get(c.a).fullMessage.trimEnd(), 'a\n\nBody line');
    const beforeIndex = await fs.readFile(path.join(root, '.git/index'));
    const info = await repository.readCommitInfo(c.a);
    assert.equal(info.fullMessage.trimEnd(), 'a\n\nBody line');
    assert.equal(info.oid, c.a);
    await assert.rejects(repository.readCommitInfo('../HEAD'), {code: 'invalid'});
    assert.deepEqual(await fs.readFile(path.join(root, '.git/index')), beforeIndex);
    assert.equal(byOid.get(c.a).author, 'Fixture');
    assert.deepEqual(byOid.get(c.a).parents, []);
    assert.equal(byOid.get(c.b).timestamp, Number(git(['log', '-1', '--format=%at', c.b])));
    const refs = oid => byOid.get(oid).refs.map(ref => `${ref.kind}:${ref.name}${ref.current ? '*' : ''}`);
    assert.deepEqual(refs(c.m), ['branch:main*']);
    assert.deepEqual(refs(c.f2), ['branch:feature']);
    assert.deepEqual(refs(c.t2), ['branch:topic']);
    assert.deepEqual(refs(c.c), ['remote:origin/main']);
    assert.deepEqual(refs(c.x), ['remote:origin/extra']);
    assert.deepEqual(refs(c.b), []);
});

test('history pages return the rest without duplicates and keep children above parents across pages', async t => {
    const {git, repository} = await fixture(t);
    const pages = await readAll(repository, 2);
    const all = pages.flat();
    assert.ok(pages.length >= 5);
    assert.ok(pages.slice(0, -1).every(page => page.length === 2));
    assert.equal(new Set(all.map(commit => commit.oid)).size, all.length);
    assert.deepEqual(all.map(commit => commit.oid).sort(), git(['rev-list', '--branches', '--remotes=origin', 'HEAD']).split('\n').sort());
    assertTopological(all);
    // A cursor continues once.
    const first = await repository.history({limit: 2});
    await repository.history({after: first.cursor});
    await assert.rejects(repository.history({after: first.cursor}), {code: 'changed'});
});

test('a detached HEAD is listed and marked, and an unborn repository has no history', async t => {
    const {git, c, repository} = await fixture(t);
    git(['switch', '-q', '--detach', c.f1]);
    git(['branch', '-q', '-D', 'feature']);
    const [commits] = await readAll(repository, 100);
    const head = commits.find(commit => commit.oid === c.f1);
    assert.deepEqual(head.refs, [{kind: 'head', name: 'HEAD', current: true}]);
    assert.ok(commits.some(commit => commit.oid === c.f2), 'f2 is still reachable through the merge');
    assert.deepEqual(commits.map(commit => commit.oid).sort(), git(['rev-list', '--branches', '--remotes=origin', 'HEAD']).split('\n').sort());
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-history-empty-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    execFileSync('git', ['init', '-q', '-b', 'main'], {cwd: root});
    assert.deepEqual(await (await openRepository(directoryHandle(root))).history(), {commits: [], cursor: null});
});


test('merged PR confirmation uses actual local ancestry and invalidates a stale head', async t => {
    const {root, git, c, repository} = await fixture(t);
    const signal = new AbortController().signal;
    const expected = {branch: 'main', head: c.m};
    const index = await fs.readFile(path.join(root, '.git/index'));
    assert.equal(await repository.readLocalMergeRelation(c.m, expected, signal), 'exact');
    assert.equal(await repository.readLocalMergeRelation(c.f1, expected, signal), 'included');
    assert.equal(await repository.readLocalMergeRelation(c.t2, expected, signal), 'missing');
    assert.equal(await repository.readLocalMergeRelation(c.m, {...expected, branch: 'topic'}, signal), 'unknown');
    assert.deepEqual(await fs.readFile(path.join(root, '.git/index')), index);
    git(['switch', '-q', 'topic']);
    assert.equal(await repository.readLocalMergeRelation(c.m, expected, signal), 'unknown');
    const shallow = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-history-shallow-'));
    t.after(() => fs.rm(shallow, {recursive: true, force: true}));
    git(['clone', '-q', '--depth', '1', '--branch', 'main', 'file://' + root, shallow]);
    const shallowRepo = await openRepository(directoryHandle(shallow));
    assert.equal(await shallowRepo.readLocalMergeRelation(c.f1, expected, signal), 'unknown');
});
