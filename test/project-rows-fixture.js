import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {validateSourceFiles} from '@kubohiroya/sb3-toolchain/browser';
import {organizeProjectChanges} from '../dist/project-source-diff.js';
import {openRepository} from '../dist/repository.js';
import {directoryHandle} from './directory.js';

/** A committed project with a stage and two sprites, edited by `change`, for the tests that work on rows of its changes. */
export const picture = color => `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`;
export const md5 = text => createHash('md5').update(text).digest('hex');
export const files = {};
export const costume = (name, color) => {
    const text = picture(color), id = md5(text);
    files[id + '.svg'] = text;
    return {name, assetId: id, dataFormat: 'svg', md5ext: id + '.svg', rotationCenterX: 4, rotationCenterY: 4};
};
export const block = (opcode, next, parent, inputs = {}, fields = {}) => ({opcode, next, parent, inputs, fields, shadow: false,
    topLevel: parent === null, ...(parent === null ? {x: 0, y: 0} : {})});
export const move = steps => ({flag: block('event_whenflagclicked', 'move', null), move: block('motion_movesteps', null, 'flag', {STEPS: [1, [4, String(steps)]]})});
export const sprite = (name, layerOrder, color) => ({isStage: false, name, variables: {}, lists: {}, broadcasts: {}, blocks: move(10), comments: {},
    currentCostume: 0, costumes: [costume(name + '1', color)], sounds: [], volume: 100, layerOrder, visible: true, x: 0, y: 0, size: 100,
    direction: 90, draggable: false, rotationStyle: 'all around'});
export const base = () => ({targets: [
    {isStage: true, name: 'Stage', variables: {score: ['スコア', 0]}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0,
        costumes: [costume('背景', 'white')], sounds: [], volume: 100, layerOrder: 0, tempo: 60},
    sprite('ネコ', 1, 'orange'), sprite('イヌ', 2, 'brown')
], monitors: [], extensions: [], meta: {semver: '3.0.0'}});
export const names = project => [...new Set(project.targets.flatMap(target => [...target.costumes, ...target.sounds]).map(item => item.md5ext))];
export const manifest = project => ({formatVersion: 1, project: 'project.source.json', embeddedExtensions: 'embedded-extensions.json',
    assetsDirectory: 'assets', archiveEntries: ['project.json', ...names(project)]});
export const json = value => JSON.stringify(value, null, 2) + '\n';

export async function fixture(t, change, folder = '', beforeWrite) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-partial-'));
    t.after(() => fs.rm(root, {recursive: true, force: true}));
    const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trimEnd();
    const at = name => path.join(root, folder, name);
    const save = async project => {
        await fs.mkdir(at('assets'), {recursive: true});
        for (const name of await fs.readdir(at('assets'))) if (!names(project).includes(name)) await fs.rm(at('assets/' + name));
        for (const name of names(project)) await fs.writeFile(at('assets/' + name), files[name]);
        await fs.writeFile(at('project.source.json'), json(project));
        await fs.writeFile(at('sb3-source.json'), json(manifest(project)));
    };
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Partial fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    await save(base());
    await fs.writeFile(at('embedded-extensions.json'), json({formatVersion: 1, extensions: []}));
    await fs.writeFile(at('notes.txt'), 'first\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const after = base();
    change(after);
    await save(after);
    const repository = await openRepository(directoryHandle(root, beforeWrite));
    const rows = async () => {
        const snapshot = await repository.read(folder);
        const read = await repository.readProject(snapshot, folder, {kind: 'worktree'});
        const list = organizeProjectChanges({folder, before: JSON.parse(read.before), after: JSON.parse(read.after),
            assetsDirectory: read.assetsDirectory, files: snapshot.changes.map(({path, group}) => ({path, group}))});
        return {snapshot, list, all: [...list.targets.flatMap(target => target.elements), ...list.project]};
    };
    const stamps = async () => Promise.all((await fs.readdir(at(''), {recursive: true})).filter(name => !name.startsWith('.git'))
        .map(async name => {const stat = await fs.stat(at(name)); return [name, stat.mtimeMs, stat.size];}));
    /** Commits the rows that `choose` accepts, and checks that the working tree stays as it was and the version opens. */
    const commit = async (choose, others = []) => {
        const {snapshot, list, all} = await rows();
        const keys = new Set(all.filter(choose).map(element => element.key));
        const before = await stamps();
        const selected = await repository.selectProjectElements(snapshot, folder, list, keys, others, validateSourceFiles);
        await repository.localOperation({kind: 'commit', message: 'partial', selection: {branch: 'main', head: snapshot.head, files: selected}}, () => {});
        assert.deepEqual(await stamps(), before);
        const version = await repository.readProjectVersion(git('rev-parse', 'HEAD'), folder);
        validateSourceFiles(version);
        return JSON.parse(new TextDecoder().decode(version.get('project.source.json')));
    };
    return {root, git, at, repository, rows, commit, after, save, folder};
}
export const is = (target, kind, name) => element => {
    const key = JSON.parse(element.key);
    return key[0] === (target === 'Stage' ? 'stage' : 'sprite:' + target) && key[1] === kind && (name === undefined || element.name === name);
};
export const cat = project => project.targets.find(target => target.name === 'ネコ');
export const dog = project => project.targets.find(target => target.name === 'イヌ');
