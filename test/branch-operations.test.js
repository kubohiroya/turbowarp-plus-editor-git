import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-branch-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trimEnd();
    const commit = message => git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message);
    git('init', '-q', '-b', 'main');
    const write = async (name, text) => {
        await fs.mkdir(path.dirname(path.join(root, name)), {recursive: true});
        await fs.writeFile(path.join(root, name), text);
    };
    await write('projects/demo/project.source.json', '{"targets":[]}\n');
    await write('notes.txt', 'main\n');
    git('add', '.');
    commit('initial');
    // A second branch adds a project and removes notes, so switching writes, adds and removes files.
    git('switch', '-q', '-c', 'feature');
    await write('projects/other/project.source.json', '{"targets":[1]}\n');
    git('rm', '-q', 'notes.txt');
    git('add', '.');
    commit('feature');
    git('switch', '-q', 'main');
    return {root, git, write, commit, repository: await openRepository(directoryHandle(root))};
}
const run = (repository, operation) => repository.localOperation(operation, () => {});
const state = git => ({head: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'), status: git('status', '--porcelain'),
    index: git('ls-files', '-s')});

test('switching matches git switch for HEAD, the index and the work tree', async t => {
    const {root, git, repository} = await fixture(t);
    await run(repository, {kind: 'switchBranch', name: 'feature'});
    const ours = state(git);
    assert.equal(ours.branch, 'feature');
    assert.equal(ours.status, '');
    assert.equal(await fs.readFile(path.join(root, 'projects/other/project.source.json'), 'utf8'), '{"targets":[1]}\n');
    await assert.rejects(fs.access(path.join(root, 'notes.txt')));
    // The same switch with Git CLI from main ends in the same state.
    git('switch', '-q', 'main');
    git('switch', '-q', 'feature');
    assert.deepEqual(state(git), ours);
    await run(repository, {kind: 'switchBranch', name: 'main'});
    assert.equal(git('branch', '--show-current'), 'main');
    assert.equal(await fs.readFile(path.join(root, 'notes.txt'), 'utf8'), 'main\n');
    git('fsck', '--no-progress');
});

test('creates a branch at HEAD, with or without switching, as git branch does', async t => {
    const {git, repository} = await fixture(t);
    await run(repository, {kind: 'createBranch', name: 'idea', checkout: false});
    assert.equal(git('rev-parse', 'idea'), git('rev-parse', 'main'));
    assert.equal(git('branch', '--show-current'), 'main');
    await run(repository, {kind: 'createBranch', name: 'topic/next', checkout: true});
    assert.equal(git('branch', '--show-current'), 'topic/next');
    assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'main'));
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'idea', checkout: false}), {code: 'branchExists'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'bad..name', checkout: false}), {code: 'branchName'});
});

test('creates a branch from origin/<name> without writing tracking config', async t => {
    const {root, git, repository} = await fixture(t);
    git('update-ref', 'refs/remotes/origin/shared', git('rev-parse', 'feature'));
    const config = await fs.readFile(path.join(root, '.git/config'));
    assert.deepEqual((await repository.read()).remoteBranches, ['shared']);
    assert.equal(await repository.hasFolder('shared', 'projects/other', true), true);
    assert.equal(await repository.hasFolder('main', 'projects/other'), false);
    await run(repository, {kind: 'createBranch', name: 'shared', fromRemote: true, checkout: true});
    assert.equal(git('branch', '--show-current'), 'shared');
    assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/shared'));
    assert.equal(git('status', '--porcelain'), '');
    assert.deepEqual(await fs.readFile(path.join(root, '.git/config')), config);
    assert.deepEqual((await repository.read()).remoteBranches, []);
});

test('refuses to switch with changes, or to a branch with executable files, and leaves everything as it was', async t => {
    const {root, git, write, commit, repository} = await fixture(t);
    await write('notes.txt', 'changed\n');
    await assert.rejects(run(repository, {kind: 'switchBranch', name: 'feature'}), {code: 'switchUnsafe'});
    assert.equal(git('status', '--porcelain'), ' M notes.txt');
    git('checkout', '-q', '--', 'notes.txt');
    await write('untracked.txt', 'new\n');
    await assert.rejects(run(repository, {kind: 'switchBranch', name: 'feature'}), {code: 'switchUnsafe'});
    await fs.rm(path.join(root, 'untracked.txt'));
    git('switch', '-q', '-c', 'tools');
    await write('run.sh', '#!/bin/sh\n');
    await fs.chmod(path.join(root, 'run.sh'), 0o755);
    git('add', 'run.sh');
    commit('tools');
    git('switch', '-q', 'main');
    const before = state(git);
    await assert.rejects(run(repository, {kind: 'switchBranch', name: 'tools'}), {code: 'unsupported'});
    assert.deepEqual(state(git), before);
    await assert.rejects(fs.access(path.join(root, 'run.sh')));
});

test('a stopped switch leaves HEAD, the index and the work tree as they were', async t => {
    const {root, git, repository} = await fixture(t);
    const before = state(git);
    let calls = 0;
    await assert.rejects(repository.localOperation({kind: 'switchBranch', name: 'feature'}, () => {
        // Stop after some of the switch's writes were applied, so they are put back.
        if (++calls > 5) throw new Error('stopped');
    }), /stopped/u);
    assert.deepEqual(state(git), before);
    assert.equal(await fs.readFile(path.join(root, 'notes.txt'), 'utf8'), 'main\n');
    await assert.rejects(fs.access(path.join(root, 'projects/other')));
});

test('creates a branch at a commit from the history, with or without switching, as git branch <name> <commit> does', async t => {
    const {root, git, write, commit, repository} = await fixture(t);
    const initial = git('rev-parse', 'main');
    await write('notes.txt', 'second\n');
    git('add', '.');
    commit('second');
    const config = await fs.readFile(path.join(root, '.git/config'));
    await run(repository, {kind: 'createBranch', name: 'from-history', at: initial, checkout: false});
    assert.equal(git('rev-parse', 'from-history'), initial);
    assert.equal(git('branch', '--show-current'), 'main');
    assert.equal(git('status', '--porcelain'), '');
    // A commit on another branch, switched to: HEAD, the index and the work tree match git switch.
    const feature = git('rev-parse', 'feature');
    assert.equal(await repository.hasFolder(feature, 'projects/other', 'commit'), true);
    await run(repository, {kind: 'createBranch', name: 'from-feature', at: feature, checkout: true});
    assert.equal(git('branch', '--show-current'), 'from-feature');
    assert.equal(git('rev-parse', 'HEAD'), feature);
    assert.equal(git('status', '--porcelain'), '');
    await assert.rejects(fs.access(path.join(root, 'notes.txt')));
    assert.deepEqual(await fs.readFile(path.join(root, '.git/config')), config);
    const ours = state(git);
    git('switch', '-q', 'main');
    git('switch', '-q', 'from-feature');
    assert.deepEqual(state(git), ours);
    // A name in use, an unknown commit, a tree instead of a commit, or `at` with `fromRemote` change nothing.
    const refs = git('for-each-ref', '--format=%(refname) %(objectname)');
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'main', at: initial, checkout: false}), {code: 'branchExists'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'x', at: '0'.repeat(40), checkout: false}), {code: 'invalid'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'x', at: git('rev-parse', 'HEAD^{tree}'), checkout: false}),
        {code: 'invalid'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'x', at: 'main', checkout: false}), {code: 'invalid'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'x', at: initial, fromRemote: true, checkout: false}),
        {code: 'invalid'});
    assert.equal(git('for-each-ref', '--format=%(refname) %(objectname)'), refs);
    git('fsck', '--no-progress');
});

test('refuses a name that clashes with an existing branch under refs/heads, before writing anything', async t => {
    const {root, git, repository} = await fixture(t);
    git('branch', 'pr');
    git('branch', 'topic/one');
    const before = {refs: git('for-each-ref'), head: await fs.readFile(path.join(root, '.git/HEAD'), 'utf8'), ...state(git)};
    // Under an existing branch, as the pull request branch pr/<n> would be next to a branch pr; and the reverse.
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'pr/7', at: git('rev-parse', 'feature'), checkout: true, reuse: true}),
        {code: 'branchConflict'});
    await assert.rejects(run(repository, {kind: 'createBranch', name: 'topic', checkout: false}), {code: 'branchConflict'});
    assert.deepEqual({refs: git('for-each-ref'), head: await fs.readFile(path.join(root, '.git/HEAD'), 'utf8'), ...state(git)}, before);
    // A shared prefix without the slash is no clash.
    await run(repository, {kind: 'createBranch', name: 'prize', checkout: false});
    assert.equal(git('rev-parse', 'prize'), git('rev-parse', 'main'));
});

test('refs reads the branch fields of a snapshot alone, and follows switches by other tools', async t => {
    const {git, repository} = await fixture(t);
    git('update-ref', 'refs/remotes/origin/score', 'main');
    git('update-ref', 'refs/remotes/origin/main', 'main');
    const {branch, head, branches, remoteBranches, originBranches} = await repository.read();
    assert.deepEqual(await repository.refs(), {branch, head, branches, remoteBranches, originBranches});
    assert.deepEqual(await repository.refs(), {branch: 'main', head: git('rev-parse', 'main'), branches: ['feature', 'main'],
        remoteBranches: ['score'], originBranches: ['main', 'score']});
    git('switch', '-q', 'feature');
    assert.equal((await repository.refs()).branch, 'feature');
    git('switch', '-q', '--detach', 'main');
    assert.deepEqual(await repository.refs(), {branch: undefined, head: git('rev-parse', 'main'), branches: ['feature', 'main'],
        remoteBranches: ['score'], originBranches: ['main', 'score']});
});

// Deleting a branch: `git branch -D` without writing .git/config.
const refs = git => git('for-each-ref', '--format=%(refname) %(objectname)').split('\n');
const remove = async (repository, name, unmerged = false) => run(repository,
    {kind: 'deleteBranch', name, oid: (await repository.branchDeletion(name)).oid, unmerged});

test('deletes a merged branch, loose or packed, and leaves everything else as it was', async t => {
    const {root, git, repository} = await fixture(t);
    git('branch', 'done');
    git('branch', 'topic/packed');
    git('config', 'branch.done.remote', 'origin');
    git('update-ref', 'refs/remotes/origin/done', 'main');
    git('update-ref', 'refs/pull/origin/7/head', 'feature');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'user.useConfigOnly=true', 'tag', '-a', 'v1', '-m', 'v1');
    git('pack-refs', '--all');
    // One branch is only in packed-refs; the other also has a newer loose ref over an older packed value.
    git('update-ref', 'refs/heads/done', 'feature');
    git('update-ref', 'refs/heads/done', 'main');
    const config = await fs.readFile(path.join(root, '.git/config'));
    const before = {...state(git), refs: refs(git), tag: git('rev-parse', 'v1^{}')};
    assert.deepEqual(await repository.branchDeletion('topic/packed'), {name: 'topic/packed', oid: git('rev-parse', 'main'),
        message: 'initial', checked: ['main'], containing: ['main'], unmerged: 0});
    await remove(repository, 'done');
    await remove(repository, 'topic/packed');
    assert.deepEqual({...state(git), refs: refs(git), tag: git('rev-parse', 'v1^{}')},
        {...before, refs: before.refs.filter(ref => !/^refs\/heads\/(done|topic)/u.test(ref))});
    assert.deepEqual(await fs.readFile(path.join(root, '.git/config')), config);
    assert.deepEqual((await repository.read()).branches, ['feature', 'main']);
    await assert.rejects(fs.access(path.join(root, '.git/logs/refs/heads/done')));
    git('fsck', '--no-progress');
    // Nothing is left of topic/, so a branch can take that name.
    await run(repository, {kind: 'createBranch', name: 'topic', checkout: false});
    assert.equal(git('rev-parse', 'topic'), git('rev-parse', 'main'));
});

test('deletes a loose branch with slashes, keeps its neighbours, and creates it again at the same commit', async t => {
    const {root, git, repository} = await fixture(t);
    git('branch', 'topic/one', 'feature');
    git('branch', 'topic/deep/two');
    const oid = git('rev-parse', 'topic/one');
    await remove(repository, 'topic/deep/two');
    await assert.rejects(fs.access(path.join(root, '.git/refs/heads/topic/deep')));
    assert.equal(git('rev-parse', 'topic/one'), oid);
    await remove(repository, 'topic/one', true);
    await assert.rejects(fs.access(path.join(root, '.git/refs/heads/topic')));
    await run(repository, {kind: 'createBranch', name: 'topic/one', at: oid, checkout: false});
    assert.equal(git('rev-parse', 'topic/one'), oid);
});

test('counts the commits that the current branch, main and origin/<name> lack, and deletes them only when told to', async t => {
    const {git, repository} = await fixture(t);
    const before = refs(git);
    const {oid, message, checked, unmerged} = await repository.branchDeletion('feature');
    assert.deepEqual({oid, message, checked, unmerged}, {oid: git('rev-parse', 'feature'), message: 'feature', checked: ['main'], unmerged: 1});
    await assert.rejects(run(repository, {kind: 'deleteBranch', name: 'feature', oid, unmerged: false}), {code: 'changed'});
    assert.deepEqual(refs(git), before);
    // Another local branch having the commits is not one of the checked branches; origin/<name> is.
    git('branch', 'copy', 'feature');
    assert.equal((await repository.branchDeletion('feature')).unmerged, 1);
    git('update-ref', 'refs/remotes/origin/feature', 'feature');
    assert.deepEqual((({checked, unmerged}) => ({checked, unmerged}))(await repository.branchDeletion('feature')),
        {checked: ['main', 'origin/feature'], unmerged: 0});
    // Only the branches that have the commits are named as having them.
    assert.deepEqual((await repository.branchDeletion('feature')).containing, ['origin/feature']);
    git('update-ref', '-d', 'refs/remotes/origin/feature');
    assert.deepEqual((await repository.branchDeletion('feature')).containing, []);
    // The current branch counts too, and main can be deleted while another branch has its commits.
    git('switch', '-q', 'copy');
    assert.deepEqual((({checked, unmerged}) => ({checked, unmerged}))(await repository.branchDeletion('feature')),
        {checked: ['copy', 'main'], unmerged: 0});
    assert.deepEqual((({checked, unmerged}) => ({checked, unmerged}))(await repository.branchDeletion('main')), {checked: ['copy'], unmerged: 0});
    git('switch', '-q', 'main');
    await remove(repository, 'feature', true);
    assert.deepEqual((await repository.read()).branches, ['copy', 'main']);
});

test('refuses the current branch, one used by another worktree, and one that moved after confirming', async t => {
    const {root, git, repository} = await fixture(t);
    const linked = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-linked-'));
    t.after(() => fs.rm(linked, {recursive: true, force: true}));
    git('branch', 'moving');
    git('branch', 'linked');
    git('worktree', 'add', '-q', path.join(linked, 'tree'), 'linked');
    const {oid} = await repository.branchDeletion('moving');
    git('update-ref', 'refs/heads/moving', 'feature');
    const before = {refs: refs(git), ...state(git)};
    await assert.rejects(run(repository, {kind: 'deleteBranch', name: 'moving', oid, unmerged: true}), {code: 'changed'});
    await assert.rejects(repository.branchDeletion('main'), {code: 'branchCurrent'});
    await assert.rejects(run(repository, {kind: 'deleteBranch', name: 'main', oid, unmerged: true}), {code: 'branchCurrent'});
    await assert.rejects(repository.branchDeletion('linked'), {code: 'branchInUse'});
    await assert.rejects(repository.branchDeletion('nothing'), {code: 'invalid'});
    await fs.writeFile(path.join(root, '.git/packed-refs.lock'), '');
    await assert.rejects(run(repository, {kind: 'deleteBranch', name: 'moving', oid: git('rev-parse', 'feature'), unmerged: true}), {code: 'changed'});
    await fs.rm(path.join(root, '.git/packed-refs.lock'));
    assert.deepEqual({refs: refs(git), ...state(git)}, before);
});

test('a stopped deletion puts the branch back', async t => {
    const {git, repository} = await fixture(t);
    git('branch', 'topic/one');
    git('pack-refs', '--all');
    git('update-ref', 'refs/heads/topic/one', 'feature');
    git('update-ref', 'refs/heads/topic/one', 'main');
    const before = refs(git);
    const {oid} = await repository.branchDeletion('topic/one');
    for (let stop = 1; ; stop++) {
        let calls = 0;
        const done = await repository.localOperation({kind: 'deleteBranch', name: 'topic/one', oid, unmerged: false}, () => {
            if (++calls === stop) throw new Error('stopped');
        }).then(() => true, error => {assert.match(error.message, /stopped/u);});
        if (done) break;
        assert.deepEqual(refs(git), before, `stopped at ${stop}`);
    }
    assert.equal(refs(git).some(ref => ref.includes('topic')), false);
});
