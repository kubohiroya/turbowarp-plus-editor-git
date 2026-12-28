import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {extractActorStates, isActorStatePath as toolchainPath, resolveActorStates} from '@kubohiroya/sb3-toolchain/browser';
import {openRepository} from '../dist/repository.js';
import {packProjectVersion} from '../dist/project-version-preview.js';
import {createSaveCommitQueue} from '../dist/task-queue.js';
import {embedActorStates, isActorStatePath} from '../src/version-files.ts';
import {directoryHandle} from './directory.js';

const state = 'actor-states/start.yml';
const project = (version, states) => JSON.stringify({targets: [], version,
    ...(states ? {extensionStorage: {twplusactorstate: {files: 'directory:actor-states'}}} : {})});

/** `none` has no documents, `first` starts using one, and `second` (HEAD) changes it and adds another. */
async function fixture(t, folder = '', beforeWrite) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-states-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trimEnd();
    const at = name => path.join(root, folder, name);
    const write = async (name, text) => {
        await fs.mkdir(path.dirname(at(name)), {recursive: true});
        await fs.writeFile(at(name), text);
    };
    const commit = message => {
        git('add', '-A');
        git('commit', '-qm', message);
        return git('rev-parse', 'HEAD');
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'State fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    await write('sb3-source.json', JSON.stringify({project: 'project.source.json',
        embeddedExtensions: 'embedded-extensions.json', assetsDirectory: 'assets', archiveEntries: ['project.json']}));
    await write('embedded-extensions.json', '{"extensions":[]}');
    await write('project.source.json', project(0, false));
    const none = commit('without documents');
    await write('project.source.json', project(1, true));
    await write(state, 'speed: 3\n');
    const first = commit('first document');
    await write('project.source.json', project(2, true));
    await write(state, 'speed: 9\n');
    await write('actor-states/goal.yml', 'speed: 0\n');
    const second = commit('second documents');
    const handle = directoryHandle(root, beforeWrite && (file => beforeWrite(file, write)));
    const repository = await openRepository(handle);
    const restore = async oid => repository.localOperation(
        {kind: 'restoreProject', plan: await repository.planProjectRestore(oid, folder)}, () => {});
    /** The documents as opening the folder reads them; throws when the folder cannot open. */
    const open = async () => {
        const names = await fs.readdir(at('actor-states')).catch(() => []);
        const files = new Map(await Promise.all(names.map(async name =>
            ['actor-states/' + name, await fs.readFile(at('actor-states/' + name))])));
        const value = JSON.parse(await fs.readFile(at('project.source.json'), 'utf8'));
        resolveActorStates(value, files);
        return value.extensionStorage?.twplusactorstate.files;
    };
    return {root, handle, git, at, write, repository, restore, open, folder, none, first, second};
}

test('the rules for documents match sb3-toolchain', () => {
    for (const name of ['start.yml', 'はじめ.yml', 'a b.yml', 'a.b.yml', '.start.yml', ' start.yml', 'start .yml', 'start.yaml',
        'start.yml/x.yml', 'a\\b.yml', 'a:b.yml', 'a\u0001.yml', '.yml', 'x'.repeat(100) + '.yml', 'x'.repeat(101) + '.yml'])
        assert.equal(isActorStatePath('actor-states/' + name), toolchainPath('actor-states/' + name), JSON.stringify(name));
    assert.equal(isActorStatePath('start.yml'), false);

    const original = {targets: [], extensionStorage: {twplusactorstate: {files: {'actor-states/b.yml': 'b: 1\n', [state]: 'あ: 1\n'}}}};
    const folder = structuredClone(original);
    const files = extractActorStates(folder);
    const expected = structuredClone(folder);
    resolveActorStates(expected, files);
    embedActorStates(folder, files);
    assert.deepEqual(folder, expected);
    const plain = {targets: []};
    embedActorStates(plain, new Map());
    assert.deepEqual(plain, {targets: []});
});

for (const folder of ['', 'projects/demo']) {
    test(`restoring a version restores its documents (${folder || 'repository root'})`, async t => {
        const state1 = await fixture(t, folder);
        const {repository, restore, open, git, at, none, first, second} = state1;
        const prefix = folder ? folder + '/' : '';
        const plan = await repository.planProjectRestore(first, folder);
        assert.deepEqual(plan.changes.map(({path, before, after}) => [path, !!before, !!after]), [
            [prefix + 'actor-states/goal.yml', true, false], [prefix + state, true, true], [prefix + 'project.source.json', true, true]
        ]);
        await restore(first);
        assert.deepEqual(await open(), {[state]: 'speed: 3\n'});
        assert.equal(git('diff', first, 'HEAD'), '');
        assert.equal(git('status', '--porcelain'), '');

        await restore(none);
        assert.equal(await open(), undefined);
        await assert.rejects(fs.access(at(state)));
        assert.equal(git('diff', none, 'HEAD'), '');

        await restore(second);
        assert.deepEqual(await open(), {'actor-states/goal.yml': 'speed: 0\n', [state]: 'speed: 9\n'});
        assert.equal(git('diff', second, 'HEAD'), '');
        assert.equal(git('status', '--porcelain'), '');
    });
}

test('restoring refuses to lose or mix in documents that are not recorded', async t => {
    const {restore, write, at, git, root, none, first, second} = await fixture(t);
    const refused = async () => {
        for (const oid of [none, first]) await assert.rejects(restore(oid), {code: 'restoreUnsafe'});
        assert.equal(git('rev-parse', 'HEAD'), second);
        assert.equal(await fs.readFile(at('project.source.json'), 'utf8'), project(2, true));
    };
    await write(state, 'speed: 10\n');
    await refused();
    assert.equal(await fs.readFile(at(state), 'utf8'), 'speed: 10\n');
    git('restore', state);

    await write('actor-states/new.yml', 'speed: 1\n');
    await refused();
    // An ignored document is still read when the folder opens.
    await fs.writeFile(path.join(root, '.git/info/exclude'), 'actor-states/new.yml\n');
    await refused();
    assert.equal(await fs.readFile(at('actor-states/new.yml'), 'utf8'), 'speed: 1\n');
    await fs.rm(at('actor-states/new.yml'));
    await restore(none);
});

test('a document added by another tool during a restore stops it and is kept', async t => {
    let armed = false;
    const {restore, at, git, open, none, second} = await fixture(t, '', async (file, write) => {
        if (!armed || !file.endsWith('project.source.json')) return;
        armed = false;
        await write('actor-states/late.yml', 'speed: 5\n');
    });
    armed = true;
    await assert.rejects(restore(none), {code: 'changed'});
    assert.equal(git('rev-parse', 'HEAD'), second);
    assert.equal(git('status', '--porcelain'), '?? actor-states/late.yml');
    assert.equal(await fs.readFile(at('actor-states/late.yml'), 'utf8'), 'speed: 5\n');
    assert.equal(Object.keys(await open()).length, 3);
});

test('a past version opens with its own documents', async t => {
    const {repository, none, first} = await fixture(t);
    let archive;
    class Zip {
        file(name, data) {if (name === 'project.json') archive = JSON.parse(data);}
        async generateAsync() {return new ArrayBuffer(0);}
    }
    const files = await repository.readProjectVersion(first, '');
    assert.equal(new TextDecoder().decode(files.get(state)), 'speed: 3\n');
    await packProjectVersion(files, {validate() {}, zip: Zip});
    assert.deepEqual(archive.extensionStorage.twplusactorstate.files, {[state]: 'speed: 3\n'});
    await packProjectVersion(await repository.readProjectVersion(none, ''), {validate() {}, zip: Zip});
    assert.equal(archive.extensionStorage, undefined);
});

test('the saved project check and save-and-commit include documents', async t => {
    const {repository, handle, write, git, at, second} = await fixture(t);
    const check = () => repository.projectCheckoutFingerprint('', {branch: 'main', head: second});
    assert.ok(await check());
    await write(state, 'speed: 4\n');
    assert.equal(await check(), null);

    await fs.rm(at('actor-states/goal.yml'));
    await write('actor-states/new.yml', 'speed: 1\n');
    await write('actor-states/draft.txt', 'not a document');
    await write('README.md', 'notes');
    const queue = createSaveCommitQueue({root: handle, projectFolder: '', journal: {}});
    const selection = await queue.capture();
    assert.deepEqual(selection.files.map(({path, oid}) => [path, !!oid]),
        [['actor-states/goal.yml', false], ['actor-states/new.yml', true], [state, true]]);
    assert.equal(git('rev-parse', 'HEAD'), second);
});

test('checking and playing a merge candidate receive its documents', async t => {
    const {repository, write, git, open, second} = await fixture(t);
    git('switch', '-qc', 'feature');
    await write('actor-states/goal.yml', 'speed: 7\n');
    git('commit', '-qam', 'change the goal');
    git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
    git('switch', '-q', 'main');
    await write(state, 'speed: 12\n');
    git('commit', '-qam', 'change the start');
    const current = {branch: 'main', head: git('rev-parse', 'HEAD')};
    const {plan, files} = await repository.planMerge('', current, 'refs/remotes/origin/feature');
    const merged = {'actor-states/goal.yml': 'speed: 7\n', [state]: 'speed: 12\n'};
    let checked;
    await repository.localOperation({kind: 'finalizeMergePlan', plan, files, message: 'Merge',
        validate: given => {checked = new Map(given);}}, () => {});
    // The same selection of files is given to the playtest.
    assert.deepEqual(Object.fromEntries([...checked].filter(([path]) => path.startsWith('actor-states/'))
        .map(([path, bytes]) => [path, new TextDecoder().decode(bytes)])), merged);
    assert.deepEqual(await open(), merged);
    assert.notEqual(git('rev-parse', 'HEAD'), second);
});
