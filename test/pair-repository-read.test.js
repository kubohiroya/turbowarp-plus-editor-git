import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {inspectPairRepository} from '../dist/index.js';
import {directoryHandle} from './directory.js';

/** A repository on `main`, whose `.git/HEAD` runs `onRead(count, file)` each time it is opened. */
async function fixture(t, onRead) {
    const root = await mkdtemp(path.join(tmpdir(), 'pair-read-'));
    t.after(() => rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args],
        {cwd: root, encoding: 'utf8'}).trim();
    git('init', '-q', '-b', 'main');
    git('remote', 'add', 'origin', 'https://github.com/owner/project.git');
    const commit = async message => {
        await writeFile(path.join(root, 'file.txt'), message);
        git('add', '.');
        git('commit', '-qm', message);
    };
    await commit('first');
    let count = 0;
    const observe = directory => ({...directory,
        async getDirectoryHandle(name, options) {return observe(await directory.getDirectoryHandle(name, options));},
        async getFileHandle(name, options) {
            const handle = await directory.getFileHandle(name, options);
            if (name !== 'HEAD') return handle;
            return {...handle, async getFile() {
                const attempt = ++count;
                return await onRead(attempt, () => handle.getFile(), {git, commit});
            }};
        }
    });
    return {root: observe(directoryHandle(root)), git, reads: () => count};
}

test('a branch switched and committed to by another tool between the reads is read again', async t => {
    const {root, git} = await fixture(t, async (count, read, {git, commit}) => {
        // The branch name comes from the first read of HEAD, the commit from the second.
        if (count === 2) {
            git('switch', '-qc', 'working');
            await commit('second');
        }
        return read();
    });
    const inspected = await inspectPairRepository(root);
    assert.deepEqual(inspected, {point: {branch: 'working', head: git('rev-parse', 'HEAD')},
        remote: 'https://github.com/owner/project.git'});
    assert.equal(git('log', '-1', '--format=%s'), 'second');
});

test('a file replaced while its bytes are read is read again', async t => {
    const {root, git} = await fixture(t, async (count, read) => {
        const file = await read();
        if (count === 1) file.arrayBuffer = async () => {throw new DOMException('The requested file could not be read', 'NotReadableError');};
        return file;
    });
    assert.deepEqual((await inspectPairRepository(root)).point, {branch: 'main', head: git('rev-parse', 'HEAD')});
});

test('an error that reading again cannot settle is reported at once', async t => {
    const {root, reads} = await fixture(t, async () => {throw new DOMException('Permission denied', 'NotAllowedError');});
    await assert.rejects(inspectPairRepository(root), {name: 'NotAllowedError'});
    assert.equal(reads(), 1);
});
