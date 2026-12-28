import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

// All in one second of the past: Git compares whole seconds, so only the contents tell these versions apart.
const second = 1700000000;
async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-racy-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    // Creation times cannot be set, so they are left out, as they are where files are copied with their times.
    const git = (...args) => execFileSync('git', ['-c', 'core.trustctime=false', '-c', 'core.checkStat=minimal', ...args],
        {cwd: root, encoding: 'utf8', env: {...process.env, GIT_OPTIONAL_LOCKS: '0'}}).trimEnd();
    const write = async (name, text, time) => {
        await fs.writeFile(path.join(root, name), text);
        await fs.utimes(path.join(root, name), time, time);
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Racer');
    git('config', 'user.email', 'racer@example.invalid');
    for (const name of ['chosen.txt', 'edited.txt', 'same.txt']) await write(name, 'one\n', second + .1);
    git('add', '.');
    git('commit', '-qm', 'first');
    await fs.utimes(path.join(root, '.git/index'), second + .2, second + .2);
    await write('edited.txt', 'two\n', second + .3);
    await write('chosen.txt', 'changed\n', second + 60);
    assert.equal(git('status', '--porcelain'), ' M chosen.txt\n M edited.txt');
    const head = git('rev-parse', 'HEAD');
    const selection = {branch: 'main', head, files: [{path: 'chosen.txt', oid: git('hash-object', 'chosen.txt')}]};
    return {root, git, head, selection, repository: await openRepository(directoryHandle(root))};
}

const operations = {
    amendCommit: ({head, selection}) => ({kind: 'amendCommit', head, message: 'corrected', selection}),
    commit: ({selection}) => ({kind: 'commit', message: 'second', selection}),
    stage: () => ({kind: 'stage', paths: ['chosen.txt']})
};
for (const [kind, operation] of Object.entries(operations)) {
    test(`${kind} keeps a file edited within the second of the last index visible to Git`, async t => {
        const context = await fixture(t), {root, git, repository} = context;
        await repository.localOperation(operation(context), () => {});
        assert.equal(git('status', '--porcelain'), (kind === 'stage' ? 'M  chosen.txt\n' : '') + ' M edited.txt');
        assert.equal(await fs.readFile(path.join(root, 'edited.txt'), 'utf8'), 'two\n');
        // Git does the same: only an entry whose contents differ loses its size.
        const size = name => Number(/size: (\d+)/.exec(git('ls-files', '--debug', name))[1]);
        assert.deepEqual([size('edited.txt'), size('same.txt')], [0, 4]);
        git('fsck', '--no-progress', '--strict');
    });
}
