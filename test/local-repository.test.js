import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeLocalRepository} from '../dist/local-repository.js';
import {directoryHandle} from './directory.js';

const git = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();

async function folder(t) {
    const path = await mkdtemp(join(tmpdir(), 'tw-plus-local-init-'));
    t.after(() => rm(path, {recursive: true, force: true}));
    return path;
}

test('initializes an empty repository on main and leaves the project files unstaged', async t => {
    const path = await folder(t);
    await writeFile(join(path, 'project.json'), '{"targets":[]}\n');
    assert.deepEqual(await initializeLocalRepository(directoryHandle(path)), {branch: 'main'});
    assert.equal(git(path, 'symbolic-ref', 'HEAD'), 'refs/heads/main');
    assert.equal(git(path, 'rev-parse', '--is-inside-work-tree'), 'true');
    assert.equal(git(path, 'status', '--porcelain'), '?? project.json');
    assert.equal(git(path, 'remote'), '');
    assert.equal(await readFile(join(path, 'project.json'), 'utf8'), '{"targets":[]}\n');
});

test('refuses a folder that already has a .git entry and leaves it as it is', async t => {
    const path = await folder(t);
    await mkdir(join(path, '.git'));
    await writeFile(join(path, '.git', 'marker'), 'keep');
    await assert.rejects(initializeLocalRepository(directoryHandle(path)), {code: 'exists'});
    assert.deepEqual(await readdir(join(path, '.git')), ['marker']);
    const file = await folder(t);
    await writeFile(join(file, '.git'), 'gitdir: elsewhere\n');
    await assert.rejects(initializeLocalRepository(directoryHandle(file)), {code: 'exists'});
    assert.equal(await readFile(join(file, '.git'), 'utf8'), 'gitdir: elsewhere\n');
});

test('stops before writing when the signal is aborted', async t => {
    const path = await folder(t);
    await assert.rejects(initializeLocalRepository(directoryHandle(path), {signal: AbortSignal.abort()}),
        {name: 'AbortError'});
    assert.deepEqual(await readdir(path), []);
});
