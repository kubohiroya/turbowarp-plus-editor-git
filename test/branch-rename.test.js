import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

async function fixture(t) {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-rename-'));
    t.after(() => fs.rm(base, {recursive: true, force: true}));
    const root = path.join(base, 'ours');
    await fs.mkdir(root);
    const at = cwd => (...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trimEnd();
    const git = at(root);
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    await fs.writeFile(path.join(root, 'notes.txt'), 'main\n');
    git('add', '.');
    git('commit', '-qm', 'initial');
    git('switch', '-q', '-c', 'feature');
    await fs.writeFile(path.join(root, 'notes.txt'), 'feature\n');
    git('commit', '-qam', 'feature');
    git('switch', '-q', 'main');
    // The same repository again, for Git itself to rename in.
    const twin = async () => {
        const copy = path.join(base, 'git');
        await fs.cp(root, copy, {recursive: true, preserveTimestamps: true});
        return {root: copy, git: at(copy)};
    };
    return {base, root, git, twin, repository: await openRepository(directoryHandle(root))};
}
const rename = async (repository, name, to, guard = () => {}) =>
    repository.localOperation({kind: 'renameBranch', name, to, oid: (await repository.branchRename(name)).oid}, guard);
const state = git => ({head: git('symbolic-ref', '-q', 'HEAD'), refs: git('for-each-ref', '--format=%(refname) %(objectname)'),
    status: git('status', '--porcelain'), index: git('ls-files', '-s'), config: git('config', '--local', '--list')});
const config = root => fs.readFile(path.join(root, '.git/config'), 'utf8');

test('renaming ends as git branch -m does, for loose and packed branches, with their settings and unrecorded changes', async t => {
    const {root, git, twin, repository} = await fixture(t);
    git('branch', 'topic/one', 'feature');
    git('branch', 'topic/two');
    git('config', 'branch.main.remote', 'origin');
    git('config', 'branch.main.merge', 'refs/heads/main');
    git('config', 'branch.topic/one.merge', 'refs/heads/elsewhere');
    git('config', 'branch.topic/one.description', 'one "quoted" # line');
    git('config', 'branch.feature.remote', 'origin');
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('pack-refs', '--all');
    // A newer loose ref over an older packed value.
    git('update-ref', 'refs/heads/topic/one', 'main');
    await fs.writeFile(path.join(root, 'notes.txt'), 'being edited\n');
    await fs.writeFile(path.join(root, 'untracked.txt'), 'new\n');
    const other = await twin();
    for (const [from, to] of [['main', 'deep/er/trunk'], ['topic/one', 'topic/first'], ['topic/two', 'second'], ['feature', 'a"b']]) {
        await rename(repository, from, to);
        other.git('branch', '-m', from, to);
        assert.deepEqual(state(git), state(other.git), `${from} → ${to}`);
        assert.equal(await config(root), await config(other.root));
    }
    assert.equal(git('branch', '--show-current'), 'deep/er/trunk');
    assert.equal(await fs.readFile(path.join(root, 'notes.txt'), 'utf8'), 'being edited\n');
    // The history of the branch goes with it, and nothing of the old name stays.
    assert.match(git('reflog', 'show', 'deep/er/trunk'), /initial/u);
    await assert.rejects(fs.access(path.join(root, '.git/logs/refs/heads/main')));
    assert.deepEqual((await repository.read()).branches, ['a"b', 'deep/er/trunk', 'second', 'topic/first']);
    git('fsck', '--no-progress');
    // And back again.
    await rename(repository, 'deep/er/trunk', 'main');
    await assert.rejects(fs.access(path.join(root, '.git/refs/heads/deep')));
    assert.equal(git('config', 'branch.main.merge'), 'refs/heads/main');
});

test('settings left under the new name by a branch that is gone do not redirect the renamed one', async t => {
    const {root, git, repository} = await fixture(t);
    git('config', 'branch.old.remote', 'origin');
    git('config', 'branch.old.merge', 'refs/heads/other');
    git('config', 'core.after', 'kept');
    await rename(repository, 'feature', 'old');
    assert.doesNotMatch(await config(root), /branch/u);
    assert.equal(git('config', 'core.after'), 'kept');
    assert.deepEqual((await repository.branchRename('old')).destination, {kind: 'none'});
});

test('tells where the branch goes on GitHub before it is renamed', async t => {
    const {git, repository} = await fixture(t);
    assert.deepEqual((await repository.branchRename('feature')).destination, {kind: 'none'});
    git('update-ref', 'refs/remotes/origin/feature', 'feature');
    assert.deepEqual((await repository.branchRename('feature')).destination, {kind: 'apart', remote: 'feature'});
    git('config', 'branch.feature.remote', 'origin');
    git('config', 'branch.feature.merge', 'refs/heads/feature');
    await rename(repository, 'feature', 'idea');
    assert.deepEqual((await repository.branchRename('idea')).destination, {kind: 'kept', remote: 'feature'});
});

test('refuses names that Git, another branch or the folder cannot take, and changes nothing', async t => {
    const {base, git, repository} = await fixture(t);
    git('branch', 'topic/one');
    git('branch', 'linked');
    git('worktree', 'add', '-q', path.join(base, 'tree'), 'linked');
    const before = state(git);
    const refused = {main: 'branchExists', feature: 'branchExists', Feature: 'branchCase', MAIN: 'branchCase', 'Topic/two': 'branchCase',
        topic: 'branchConflict', 'main/two': 'branchConflict', 'feature/two': 'branchConflict'};
    for (const [to, code] of Object.entries(refused)) await assert.rejects(rename(repository, 'feature', to), {code}, to);
    await assert.rejects(rename(repository, 'linked', 'free'), {code: 'branchInUse'});
    await assert.rejects(rename(repository, 'nothing', 'free'), {code: 'invalid'});
    await assert.rejects(repository.localOperation({kind: 'renameBranch', name: 'feature', to: 'free', oid: git('rev-parse', 'main')},
        () => {}), {code: 'changed'});
    assert.deepEqual(state(git), before);
});

test('takes the names that git check-ref-format takes, except those that read as HEAD', async t => {
    const {git, repository} = await fixture(t);
    const names = ['', ' ', 'a b', 'a..b', '.a', 'a/.b', 'a.', 'a.lock', 'a.lock/b', 'a/', '/a', 'a//b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[b',
        'a\\b', '@', '@{', 'a@{b', 'HEAD', '-a', 'a\u0007', 'a\u007f', 'a@b', 'a]b', 'ネコのさんぽ', 'fix/ジャンプ', '#1', 'a{b}', 'a.b', 'a-', 'x.lock2'];
    for (const name of names) {
        const valid = spawnSync('git', ['check-ref-format', '--branch', name]).status === 0 && !['HEAD', '@'].includes(name);
        if (valid) {
            await rename(repository, 'feature', name);
            assert.equal(git('rev-parse', '--verify', '-q', `refs/heads/${name}`).length, 40, name);
            await rename(repository, name, 'feature');
        } else await assert.rejects(rename(repository, 'feature', name), {code: 'branchName'}, JSON.stringify(name));
    }
});

test('a stopped rename puts everything back, and the commits always have a branch', async t => {
    const {root, git, repository} = await fixture(t);
    git('switch', '-q', 'feature');
    git('config', 'branch.feature.merge', 'refs/heads/feature');
    git('pack-refs', '--all');
    const tip = git('rev-parse', 'HEAD');
    const before = state(git), settings = await config(root);
    let stops = 0;
    for (let stop = 1; ; stop++) {
        let calls = 0;
        const done = await rename(repository, 'feature', 'deep/name', () => {
            // What another tool, or the next start after a crash, would find.
            assert.equal(git('rev-parse', 'HEAD'), tip);
            assert.notEqual(git('for-each-ref', '--points-at', tip, 'refs/heads'), '');
            if (++calls === stop) throw new Error('stopped');
        }).then(() => true, error => {
            assert.equal(error.message, 'stopped');
            return false;
        });
        if (done) break;
        stops++;
        assert.deepEqual(state(git), before);
        assert.equal(await config(root), settings);
    }
    assert.ok(stops > 6);
    assert.equal(git('branch', '--show-current'), 'deep/name');
});
