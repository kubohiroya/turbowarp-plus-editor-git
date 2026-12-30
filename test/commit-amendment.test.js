import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {hasUnfinishedCommit} from '../dist/task-queue.js';
import {directoryHandle} from './directory.js';

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-amend-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', env: {...process.env,
        GIT_AUTHOR_DATE: '1700000000 +0900', GIT_COMMITTER_DATE: '1700000000 +0900'}}).trimEnd();
    const write = (name, text) => fs.writeFile(path.join(root, name), text);
    const commit = (message, ...args) => git('-c', 'user.name=Author', '-c', 'user.email=author@example.invalid', 'commit', '-qm', message, ...args);
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Corrector');
    git('config', 'user.email', 'corrector@example.invalid');
    await write('notes.txt', 'one\n');
    await write('other.txt', 'one\n');
    git('add', '.');
    commit('first');
    await write('notes.txt', 'two\n');
    git('add', '.');
    commit('secnod');
    return {root, git, write, commit, repository: await openRepository(directoryHandle(root))};
}
const amend = (repository, head, message, selection) => repository.localOperation({kind: 'amendCommit', head, message, selection}, () => {});
const state = git => [git('for-each-ref'), git('rev-parse', 'HEAD'), git('ls-files', '-s'), git('status', '--porcelain')];
const hash = (git, name) => git('hash-object', name);

test('corrects only the message, and leaves the files, the index and what is staged alone', async t => {
    const {root, git, write, repository} = await fixture(t);
    const [head, parent, tree] = [git('rev-parse', 'HEAD'), git('rev-parse', 'HEAD^'), git('rev-parse', 'HEAD^{tree}')];
    await write('other.txt', 'staged\n');
    git('add', 'other.txt');
    await write('other.txt', 'edited\n');
    const index = await fs.readFile(path.join(root, '.git/index')), config = await fs.readFile(path.join(root, '.git/config'));
    assert.deepEqual(await repository.commitAmendment(), {branch: 'main', oid: head, message: 'secnod'});
    const oid = await amend(repository, head, 'second\n\nWith details.\n');
    // Before Git CLI looks, since git status refreshes the index.
    assert.deepEqual(await fs.readFile(path.join(root, '.git/index')), index);
    assert.equal(git('rev-parse', 'HEAD'), oid);
    assert.notEqual(oid, head);
    assert.equal(git('log', '-1', '--format=%P|%T|%an|%ae|%ad|%cn|%ce|%B', '--date=raw'),
        `${parent}|${tree}|Author|author@example.invalid|1700000000 +0900|Corrector|corrector@example.invalid|second\n\nWith details.`);
    assert.ok(Number(git('log', '-1', '--format=%ct')) > 1700000000);
    assert.equal(git('rev-list', '--count', 'HEAD'), '2');
    assert.equal(git('status', '--porcelain'), 'MM other.txt');
    assert.deepEqual(await fs.readFile(path.join(root, '.git/config')), config);
    assert.equal(await fs.readFile(path.join(root, 'other.txt'), 'utf8'), 'edited\n');
    git('fsck', '--no-progress');
});

test('adds the chosen files, new, changed and deleted, and keeps the others as they were staged', async t => {
    const {root, git, write, repository} = await fixture(t);
    const head = git('rev-parse', 'HEAD');
    await write('new.txt', 'new\n');
    await write('notes.txt', 'three\n');
    await write('other.txt', 'staged\n');
    git('add', 'other.txt');
    await write('left.txt', 'left\n');
    await amend(repository, head, 'second', {branch: 'main', head, files: [
        {path: 'new.txt', oid: hash(git, 'new.txt')}, {path: 'notes.txt', oid: hash(git, 'notes.txt')}]});
    assert.equal(git('show', 'HEAD:new.txt'), 'new');
    assert.equal(git('show', 'HEAD:notes.txt'), 'three');
    assert.equal(git('show', 'HEAD:other.txt'), 'one');
    assert.equal(git('status', '--porcelain'), 'M  other.txt\n?? left.txt');
    assert.equal(git('rev-list', '--count', 'HEAD'), '2');
    await fs.rm(path.join(root, 'new.txt'));
    const next = git('rev-parse', 'HEAD');
    await amend(repository, next, 'second', {branch: 'main', head: next, files: [{path: 'new.txt', oid: null}]});
    assert.equal(git('ls-tree', '--name-only', 'HEAD'), 'notes.txt\nother.txt');
    git('fsck', '--no-progress');
});

test('corrects the first commit, which stays without a parent', async t => {
    const {git, repository} = await fixture(t);
    git('reset', '-q', '--hard', 'HEAD^');
    await amend(repository, git('rev-parse', 'HEAD'), 'the first');
    assert.equal(git('log', '--format=%P|%s'), '|the first');
});

test('refuses merges, pair work, a detached HEAD, a moved HEAD, changed files and an empty message', async t => {
    const {root, git, write, commit, repository} = await fixture(t);
    const head = git('rev-parse', 'HEAD');
    const refuse = async (code, operation) => {
        const before = state(git);
        await assert.rejects(operation, {code});
        assert.deepEqual(state(git), before);
    };
    await refuse('commitMessage', amend(repository, head, ' \n'));
    await refuse('changed', amend(repository, git('rev-parse', 'HEAD^'), 'moved'));
    await write('notes.txt', 'three\n');
    await refuse('changed', amend(repository, head, 'second', {branch: 'main', head, files: [{path: 'notes.txt', oid: '1'.repeat(40)}]}));
    await fs.writeFile(path.join(root, '.git/index.lock'), '');
    await refuse('locked', amend(repository, head, 'second'));
    await fs.rm(path.join(root, '.git/index.lock'));
    git('checkout', '-q', '--', '.');
    commit('Shared\n\nPair programming:\nDrivers: A (@a)\n\nPair-Session: 1\nPair-Range: 0..3', '--allow-empty');
    await refuse('amendPair', repository.commitAmendment());
    await refuse('amendPair', amend(repository, git('rev-parse', 'HEAD'), 'alone'));
    git('switch', '-q', '-c', 'side', 'HEAD^^');
    commit('side', '--allow-empty');
    git('-c', 'user.name=Author', '-c', 'user.email=author@example.invalid', 'merge', '-q', '--no-edit', 'main');
    await refuse('amendMerge', repository.commitAmendment());
    git('switch', '-q', '--detach', head);
    await refuse('unsupported', repository.commitAmendment());
});

test('a stopped correction puts everything back', async t => {
    const {git, write, repository} = await fixture(t);
    const head = git('rev-parse', 'HEAD');
    await write('notes.txt', 'three\n');
    const selection = {branch: 'main', head, files: [{path: 'notes.txt', oid: hash(git, 'notes.txt')}]};
    const before = state(git);
    for (let stop = 1; ; stop++) {
        let calls = 0;
        const done = await repository.localOperation({kind: 'amendCommit', head, message: 'second', selection}, () => {
            if (++calls === stop) throw new Error('stopped');
        }).then(() => true, error => {assert.match(error.message, /stopped/u);});
        if (done) break;
        assert.deepEqual(state(git), before, `stopped at ${stop}`);
    }
    assert.equal(git('show', 'HEAD:notes.txt'), 'three');
});

test('refuses a commit that is on GitHub, or may be, and allows one known to be only here', async t => {
    const {root, git, repository} = await fixture(t);
    const head = git('rev-parse', 'HEAD'), parent = git('rev-parse', 'HEAD^');
    const receipt = oid => fs.writeFile(path.join(root, '.git/tw-plus-remote-check.json'), JSON.stringify({version: 1,
        repository: 'fixture/amend', ref: 'refs/remotes/origin/main', oid, checkedAt: 1_700_000_000_000}));
    git('config', 'remote.origin.url', 'https://github.com/fixture/amend.git');
    await assert.rejects(repository.commitAmendment(), {code: 'amendUnknown'});
    // A remote-tracking branch that was not checked with this origin does not prove that the commit is only here.
    git('update-ref', 'refs/remotes/origin/main', parent);
    await assert.rejects(amend(repository, head, 'second'), {code: 'amendUnknown'});
    await receipt(parent);
    assert.equal((await repository.commitAmendment()).oid, head);
    // On any branch of origin, or sent for a pull request without a remote-tracking branch.
    git('update-ref', 'refs/remotes/origin/topic', head);
    await assert.rejects(amend(repository, head, 'second'), {code: 'amendSent'});
    git('update-ref', '-d', 'refs/remotes/origin/topic');
    git('update-ref', 'refs/tw-plus/sent/pr-1', head);
    await assert.rejects(amend(repository, head, 'second'), {code: 'amendSent'});
    git('update-ref', 'refs/tw-plus/sent/pr-1', parent);
    await amend(repository, head, 'second');
    assert.equal(git('log', '-1', '--format=%s'), 'second');
});

test('finds an unfinished save and commit that uses the commit, in the same folder and branch only', async () => {
    const root = {isSameEntry: async other => other === root}, head = 'a'.repeat(40);
    const found = (job, folder = root) => hasUnfinishedCommit({list: async () => [{root: folder, job: {selection: {branch: 'main', head}, ...job}}]},
        root, 'main', head);
    for (const status of ['queued', 'blocked', 'failed']) assert.equal(await found({status}), true);
    assert.equal(await found({status: 'prepared', preparedOid: head, selection: {branch: 'main', head: null}}), true);
    assert.equal(await found({status: 'completed', commitOid: head}), false);
    assert.equal(await found({status: 'queued', selection: {branch: 'other', head}}), false);
    assert.equal(await found({status: 'queued', selection: {branch: 'main', head: 'b'.repeat(40)}}), false);
    assert.equal(await found({status: 'queued'}, {}), false);
    // Without a commit, any unfinished job of the branch counts, as for renaming it.
    const waiting = status => hasUnfinishedCommit({list: async () => [{root, job: {status, selection: {branch: 'main', head: 'b'.repeat(40)}}}]}, root, 'main');
    assert.equal(await waiting('queued'), true);
    assert.equal(await waiting('completed'), false);
});
