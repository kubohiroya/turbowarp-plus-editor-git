import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {openRepository} from '../dist/repository.js';
import {readProjectFiles} from '../dist/project-files.js';
import {directoryHandle} from './directory.js';

const project = ({asset = 'used', states = true} = {}) => JSON.stringify({targets: [{isStage: true, name: 'Stage', sounds: [],
    costumes: [{name: 'Cat', assetId: asset, dataFormat: 'svg', md5ext: asset + '.svg'}]}],
    ...states && {extensionStorage: {twplusactorstate: {files: 'directory:actor-states'}}}});
const files = {
    'project.source.json': project(),
    'sb3-source.json': JSON.stringify({formatVersion: 1, assetsDirectory: 'assets', embeddedExtensions: 'embedded-extensions.json'}),
    'embedded-extensions.json': JSON.stringify({formatVersion: 1, extensions: [{id: 'demo', path: 'extensions/demo.js'}]}),
    'assets/used.svg': 'used', 'extensions/demo.js': 'demo', 'actor-states/start.yml': 'speed: 3\n',
    'notes.txt': 'one\n', 'docs/guide.md': 'guide\n', 'run.sh': '#!/bin/sh\n'
};

async function fixture(t, {beforeWrite, folder = ''} = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-discard-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trimEnd();
    const at = name => path.join(root, folder, name);
    const write = async (name, text) => {
        await fs.mkdir(path.dirname(at(name)), {recursive: true});
        await fs.writeFile(at(name), text);
    };
    const remove = name => fs.rm(at(name));
    const read = name => fs.readFile(at(name), 'utf8').catch(() => null);
    git('init', '-q', '-b', 'main');
    for (const [name, text] of Object.entries(files)) await write(name, text);
    await fs.chmod(at('run.sh'), 0o755);
    git('add', '.');
    git('-c', 'user.name=Setup', '-c', 'user.email=setup@example.invalid', 'commit', '-qm', 'initial');
    const repository = await openRepository(directoryHandle(root, beforeWrite));
    const discard = async (paths, guard = () => {}) => {
        const plan = await repository.planDiscard(paths.map(name => folder + name));
        await repository.localOperation({kind: 'discard', plan: {...plan, refused: []}}, guard);
        return plan;
    };
    const reasons = async (...paths) => Object.fromEntries((await repository.planDiscard(paths.map(name => folder + name))).refused
        .map(({path, reason}) => [path.slice(folder.length), reason]));
    return {root, git, write, remove, read, repository, discard, reasons};
}

test('puts changed, added and deleted files back as in the last commit, with what is staged for them', async t => {
    const {root, git, write, remove, read, discard} = await fixture(t);
    const head = git('rev-parse', 'HEAD'), config = await fs.readFile(path.join(root, '.git/config'));
    await write('notes.txt', 'staged\n');
    await write('staged.txt', 'new\n');
    await write('kept-staged.txt', 'kept\n');
    git('add', 'notes.txt', 'staged.txt', 'kept-staged.txt');
    await write('notes.txt', 'edited\n');
    await write('kept-staged.txt', 'edited\n');
    await write('new/untracked.txt', 'new\n');
    await remove('docs/guide.md');
    await fs.rmdir(path.join(root, 'docs'));
    const {files: plan, refused} = await discard(['notes.txt', 'staged.txt', 'new/untracked.txt', 'docs/guide.md']);
    assert.deepEqual(refused, []);
    assert.deepEqual(plan.map(file => [file.path, !!file.head, !!file.index, !!file.worktree, file.project]), [
        ['docs/guide.md', true, true, false, false], ['new/untracked.txt', false, false, true, false],
        ['notes.txt', true, true, true, false], ['staged.txt', false, true, true, false]]);
    assert.equal(await read('notes.txt'), 'one\n');
    assert.equal(await read('docs/guide.md'), 'guide\n');
    assert.equal(await read('staged.txt'), null);
    assert.equal(await read('new/untracked.txt'), null);
    // What was not chosen keeps its text and its staged version.
    assert.equal(git('status', '--porcelain'), 'AM kept-staged.txt');
    assert.equal(git('show', ':kept-staged.txt'), 'kept');
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(git('symbolic-ref', 'HEAD'), 'refs/heads/main');
    assert.deepEqual(await fs.readFile(path.join(root, '.git/config')), config);
    git('fsck', '--no-progress');
});

for (const folder of ['', 'games/cat/']) test(`keeps the files of a project ${folder ? 'in a subfolder' : 'at the root'}`, async t => {
    const {git, write, remove, read, repository, discard, reasons} = await fixture(t, {folder});
    // The Editor replaced the costume: the old asset is gone, and the new one is not in the last commit.
    await write('project.source.json', project({asset: 'fresh'}));
    await write('sb3-source.json', files['sb3-source.json'] + '\n');
    await write('embedded-extensions.json', files['embedded-extensions.json'] + '\n');
    await remove('assets/used.svg');
    await write('assets/fresh.svg', 'fresh');
    await write('assets/unused.svg', 'unused');
    await write('extensions/demo.js', 'changed');
    await write('actor-states/start.yml', 'speed: 9\n');
    await write('actor-states/extra.yml', 'speed: 1\n');
    const all = ['project.source.json', 'sb3-source.json', 'embedded-extensions.json', 'assets/used.svg', 'assets/fresh.svg',
        'assets/unused.svg', 'extensions/demo.js', 'actor-states/start.yml', 'actor-states/extra.yml'];
    assert.deepEqual(await reasons(...all), {'project.source.json': 'data', 'sb3-source.json': 'data', 'embedded-extensions.json': 'data',
        'assets/used.svg': 'asset', 'assets/fresh.svg': 'asset', 'extensions/demo.js': 'extension', 'actor-states/extra.yml': 'state'});
    const before = git('status', '--porcelain', '-uall');
    // Even a plan that names one is refused as a whole.
    const plan = await repository.planDiscard([folder + 'assets/unused.svg']);
    await assert.rejects(repository.localOperation({kind: 'discard', plan: {...plan, files: [...plan.files,
        {path: folder + 'project.source.json', head: null, index: null, worktree: null, project: true}]}}, () => {}), {code: 'discardRefused'});
    assert.equal(git('status', '--porcelain', '-uall'), before);
    await discard(all);
    assert.equal(await read('assets/unused.svg'), null);
    assert.equal(await read('actor-states/start.yml'), 'speed: 3\n');
    assert.equal(await read('actor-states/extra.yml'), 'speed: 1\n');
    assert.equal(await read('project.source.json'), project({asset: 'fresh'}));
    assert.equal(await read('extensions/demo.js'), 'changed');
});

test('brings back project files that another tool deleted', async t => {
    const {git, remove, reasons, discard} = await fixture(t);
    const lost = ['project.source.json', 'sb3-source.json', 'embedded-extensions.json', 'assets/used.svg', 'extensions/demo.js', 'actor-states/start.yml'];
    for (const name of lost) await remove(name);
    assert.deepEqual(await reasons(...lost), {});
    assert.ok((await discard(lost)).files.every(file => file.project));
    assert.equal(git('status', '--porcelain'), '');
});

test('keeps actor states in step with the project data, and every asset while the project cannot be read', async t => {
    const {write, remove, reasons} = await fixture(t);
    // The project stopped using actor states: the document must not come back, and a stray one may go.
    await write('project.source.json', project({states: false}));
    await remove('actor-states/start.yml');
    await write('actor-states/stray.yml', 'speed: 1\n');
    assert.deepEqual(await reasons('actor-states/start.yml', 'actor-states/stray.yml'), {'actor-states/start.yml': 'state'});
    await write('project.source.json', '{broken');
    await write('assets/unused.svg', 'unused');
    await write('extensions/unused.js', 'unused');
    await write('notes.txt', 'edited\n');
    assert.deepEqual(await reasons('assets/unused.svg', 'extensions/unused.js', 'actor-states/stray.yml', 'notes.txt'),
        {'assets/unused.svg': 'unreadable', 'actor-states/stray.yml': 'state'});
});

test('refuses executable files, folders in the way, other repositories and paths outside the work tree', async t => {
    const {root, git, write, remove, reasons, repository} = await fixture(t);
    await write('run.sh', 'changed\n');
    await remove('notes.txt');
    await write('notes.txt/inside.txt', 'inside\n');
    await remove('docs/guide.md');
    await fs.rmdir(path.join(root, 'docs'));
    await write('docs', 'a file\n');
    await write('nested/file.txt', 'nested\n');
    git('init', '-q', 'nested');
    assert.deepEqual(await reasons('run.sh', 'notes.txt', 'docs/guide.md', 'nested/file.txt'),
        {'run.sh': 'mode', 'notes.txt': 'folder', 'docs/guide.md': 'folder', 'nested/file.txt': 'folder'});
    await assert.rejects(repository.planDiscard(['.git/config']), {code: 'invalid'});
    await assert.rejects(repository.planDiscard(['../outside']));
});

test('stops when a file, the stage or HEAD changed after the confirmation', async t => {
    const {git, write, read, repository} = await fixture(t);
    await write('notes.txt', 'edited\n');
    const plan = await repository.planDiscard(['notes.txt']);
    const run = () => repository.localOperation({kind: 'discard', plan}, () => {});
    await write('notes.txt', 'edited again\n');
    await assert.rejects(run(), {code: 'changed'});
    assert.equal(await read('notes.txt'), 'edited again\n');
    await write('notes.txt', 'edited\n');
    git('add', 'notes.txt');
    await assert.rejects(run(), {code: 'changed'});
    git('reset', '-q');
    git('-c', 'user.name=Other', '-c', 'user.email=other@example.invalid', 'commit', '-qm', 'other', '--allow-empty');
    await assert.rejects(run(), {code: 'changed'});
    assert.equal(await read('notes.txt'), 'edited\n');
});

test('a failure part way puts everything back', async t => {
    const {git, write, remove, read, discard} = await fixture(t);
    await write('notes.txt', 'edited\n');
    await write('new.txt', 'new\n');
    git('add', 'notes.txt', 'new.txt');
    await remove('docs/guide.md');
    const before = [git('status', '--porcelain'), git('ls-files', '-s')];
    for (let stop = 3; ; stop++) {
        let calls = 0;
        const done = await discard(['notes.txt', 'new.txt', 'docs/guide.md'], () => {if (++calls === stop) throw new Error('stopped');})
            .then(() => true, error => {assert.match(error.message, /stopped/u);});
        if (done) {assert.ok(stop > 5); break;}
        assert.deepEqual([git('status', '--porcelain'), git('ls-files', '-s')], before, `stopped at ${stop}`);
        assert.equal(await read('new.txt'), 'new\n');
        assert.equal(await read('notes.txt'), 'edited\n');
    }
    assert.equal(git('status', '--porcelain'), '');
});

test('the project file rule covers renamed folders, fonts, API manifests and the block palette', () => {
    const rule = readProjectFiles({project: JSON.stringify({targets: [], customFonts: [{family: 'A', md5ext: 'font.ttf'}]}),
        manifest: JSON.stringify({assetsDirectory: 'media', embeddedExtensions: 'ext.json', blockPalette: 'palette.json', archiveEntries: ['project.json', 'listed.png']}),
        extensions: JSON.stringify({extensions: [{path: 'extensions/a.js', source: {apiManifest: {path: 'extensions/a.manifest.json'}}}]})});
    assert.equal(rule.usesStates, false);
    for (const [name, kind] of [['media/font.ttf', 'asset'], ['media/listed.png', 'asset'], ['media/other.png', null], ['ext.json', 'data'],
        ['palette.json', 'data'], ['extensions/a.js', 'extension'], ['extensions/a.manifest.json', 'extension'], ['extensions/b.js', null],
        ['README.md', null], ['actor-states/a.yml', 'state']]) assert.equal(rule.kind(name), kind, name);
    assert.equal(readProjectFiles({project: null, manifest: null, extensions: null}).kind('assets/a.svg'), 'unreadable');
});
