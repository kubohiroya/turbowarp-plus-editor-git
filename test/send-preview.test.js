import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-send-preview-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', ['-c', 'maintenance.auto=false', ...args], {cwd: root, encoding: 'utf8'}).trim();
    git('init', '-q', '-b', 'main');git('config', 'user.name', 'Fixture');git('config', 'user.email', 'fixture@example.invalid');
    await fs.writeFile(path.join(root, 'notes.txt'), 'initial\n');git('add', '.');git('commit', '-qm', 'initial');
    git('remote', 'add', 'origin', 'https://github.com/fixture/work.git');
    const base = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', base);
    return {root, git, base, repository: await openRepository(directoryHandle(root))};
}
async function capture(root) {
    const files = {};
    const visit = async directory => {
        for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
            const filename = path.join(directory, entry.name);
            if (entry.isDirectory()) await visit(filename);
            else files[path.relative(root, filename)] = createHash('sha256').update(await fs.readFile(filename)).digest('hex');
        }
    };
    await visit(root);return files;
}

test('send preview matches Git reachability across merge parents and never writes the repository', async t => {
    const {root, git, base, repository} = await fixture(t);
    git('branch', 'side');git('commit', '--allow-empty', '-qm', 'main subject\n\nComplete main body.');
    git('switch', '-q', 'side');git('commit', '--allow-empty', '-qm', 'side subject');
    git('switch', '-q', 'main');git('merge', '--no-ff', '-qm', 'merge side', 'side');
    await fs.writeFile(path.join(root, 'notes.txt'), 'unfinished edits\n');
    const before = await capture(root);
    const status = await repository.readSendStatus();
    const expected = git('rev-list', `${base}..HEAD`).split('\n');
    assert.equal(status.upstream.state, 'ahead');assert.equal(status.upstream.ahead, expected.length);
    assert.equal(status.upstream.behind, 0);assert.equal(status.complete, true);
    assert.deepEqual(status.commits.map(commit => commit.oid).sort(), expected.sort());
    const comparison = await repository.readPullRequestComparison(base);
    assert.deepEqual(comparison.commits.map(commit => commit.oid).sort(), expected.sort());
    assert.equal(comparison.complete, true);
    assert.equal(status.commits.some(commit => commit.fullMessage.includes('Complete main body.')), true);
    assert.deepEqual(await capture(root), before);
});

test('send preview follows configured tracking branches and distinguishes same, diverged and behind', async t => {
    const {git, base, repository} = await fixture(t);
    git('config', 'branch.main.remote', 'origin');git('config', 'branch.main.merge', 'refs/heads/trunk');
    git('update-ref', 'refs/remotes/origin/trunk', base);
    let status = await repository.readSendStatus();
    assert.equal(status.trackingBranch, 'origin/trunk');assert.equal(status.upstream.state, 'same');
    assert.deepEqual(status.commits, []);assert.equal(status.complete, true);
    git('commit', '--allow-empty', '-qm', 'local only');
    const local = git('rev-parse', 'HEAD');
    const remote = git('commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'remote only');
    git('update-ref', 'refs/remotes/origin/trunk', remote);
    status = await repository.readSendStatus();
    assert.equal(status.upstream.state, 'diverged');
    assert.deepEqual(status.commits.map(commit => commit.oid), [local]);
    assert.equal(status.upstream.ahead, 1);assert.equal(status.upstream.behind, 1);
    git('reset', '--hard', '-q', base);
    status = await repository.readSendStatus();
    assert.equal(status.upstream.state, 'behind');assert.equal(status.upstream.behind, 1);
    assert.deepEqual(status.commits, []);
});

test('missing remote information and detached HEAD do not claim zero unsent commits', async t => {
    const {git, repository} = await fixture(t);
    git('update-ref', '-d', 'refs/remotes/origin/main');
    let status = await repository.readSendStatus();
    assert.equal(status.upstream.state, 'unknown');assert.equal(status.complete, false);assert.deepEqual(status.commits, []);
    git('switch', '-q', '--detach');
    status = await repository.readSendStatus();
    assert.equal(status.branch, undefined);assert.equal(status.upstream.state, 'unknown');assert.equal(status.complete, false);
});

test('PR comparison includes already-pushed commits absent from the chosen base', async t => {
    const {root, git, base, repository} = await fixture(t);
    git('commit', '--allow-empty', '-qm', 'already pushed feature');
    const head = git('rev-parse', 'HEAD');git('update-ref', 'refs/remotes/origin/main', head);
    const before = await capture(root);
    assert.equal((await repository.readSendStatus()).upstream.state, 'same');
    const comparison = await repository.readPullRequestComparison(base);
    assert.deepEqual(comparison.commits.map(commit => commit.oid), [head]);
    assert.deepEqual((await repository.readPullRequestComparison(head)).commits, []);
    await assert.rejects(repository.readPullRequestComparison('not-a-commit'), {code: 'invalid'});
    assert.deepEqual(await capture(root), before);
});
