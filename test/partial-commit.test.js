import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {validateSourceFiles} from '@kubohiroya/sb3-toolchain/browser';
import {files, costume, block, move, sprite, base, json, fixture, is, cat, dog} from './project-rows-fixture.js';

for (const folder of ['', 'games/walk']) test(`records the code of one sprite, and the rest afterwards (${folder || 'root'})`, async t => {
    const {commit, git, after, rows, at} = await fixture(t, project => {
        project.targets[1].blocks = move(20);
        project.targets[2].blocks = move(30);
    }, folder);
    const recorded = await commit(is('ネコ', 'code'));
    assert.deepEqual(cat(recorded).blocks, move(20));
    assert.deepEqual(dog(recorded).blocks, move(10));
    assert.deepEqual((await rows()).all.map(element => JSON.parse(element.key).slice(0, 2)), [['sprite:イヌ', 'code']]);
    git('add', '-A');
    git('commit', '-qm', 'rest');
    assert.deepEqual(JSON.parse(git('show', `HEAD:${folder ? folder + '/' : ''}project.source.json`)), after);
    assert.equal(git('status', '--porcelain'), '');
    assert.deepEqual(JSON.parse(await fs.readFile(at('project.source.json'), 'utf8')), after);
});

test('records one costume with its asset and the asset list, without code or the other costumes', async t => {
    const {commit, git, rows} = await fixture(t, project => {
        project.targets[1].blocks = move(20);
        project.targets[1].costumes = [costume('ネコ1', 'red'), costume('ネコ2', 'blue')];
        project.targets[1].currentCostume = 1;
        project.targets[2].costumes.push(costume('イヌ2', 'black'));
    });
    const recorded = await commit(is('ネコ', 'costumes', 'ネコ2'));
    assert.deepEqual(cat(recorded).costumes.map(item => item.name), ['ネコ1', 'ネコ2']);
    assert.equal(cat(recorded).costumes[0].md5ext, costume('ネコ1', 'orange').md5ext);
    assert.equal(cat(recorded).currentCostume, 0);
    assert.deepEqual(cat(recorded).blocks, move(10));
    assert.equal(dog(recorded).costumes.length, 1);
    assert.deepEqual(git('show', '--name-status', '--format=', 'HEAD').split('\n').sort(),
        [`A\tassets/${costume('', 'blue').md5ext}`, 'M\tproject.source.json', 'M\tsb3-source.json']);
    const replaced = await commit(is('ネコ', 'costumes', 'ネコ1'));
    assert.equal(cat(replaced).costumes[0].md5ext, costume('', 'red').md5ext);
    assert.ok(git('show', '--no-renames', '--name-status', '--format=', 'HEAD').includes(`D\tassets/${costume('', 'orange').md5ext}`));
    assert.deepEqual((await rows()).all.map(element => element.kind), ['code', 'state', 'costumes']);
});

test('a costume moved between sprites leaves the commit when only its removal is selected', async t => {
    const {commit, git, at} = await fixture(t, project => {
        project.targets[1].costumes.push(costume('共有', 'pink'));
    });
    git('add', '-A');
    git('commit', '-qm', 'cat owns it');
    const moved = base();
    moved.targets[2].costumes.push(costume('共有', 'pink'));
    await fs.writeFile(at('project.source.json'), json(moved));
    const recorded = await commit(is('ネコ', 'costumes', '共有'));
    assert.equal(cat(recorded).costumes.length + dog(recorded).costumes.length, 2);
    await fs.access(at('assets/' + costume('', 'pink').md5ext));
});

test('selected code brings the definitions it uses, without the values that running left', async t => {
    const set = (name, id) => ({flag: block('event_whenflagclicked', 'set', null),
        set: block('data_setvariableto', 'add', 'flag', {VALUE: [1, [10, '0']]}, {VARIABLE: [name, id]}),
        add: block('data_addtolist', 'send', 'set', {ITEM: [3, [12, '自分の値', 'own'], [10, 'x']]}, {LIST: ['記録', 'log']}),
        send: block('event_broadcast', null, 'add', {BROADCAST_INPUT: [1, [11, 'はじめ', 'go']]})});
    const {commit, rows} = await fixture(t, project => {
        const [stage, walker] = project.targets;
        stage.variables = {score: ['得点', 120], lives: ['ライフ', 3], other: ['別', 1]};
        stage.lists = {log: ['記録', ['a', 'b']]};
        stage.broadcasts = {go: 'はじめ'};
        walker.variables = {own: ['自分の値', 7]};
        walker.blocks = set('ライフ', 'lives');
        project.targets[2].blocks = {flag: block('event_whenflagclicked', 'show', null),
            show: block('data_showvariable', null, 'flag', {}, {VARIABLE: ['得点', 'score']})};
    });
    const recorded = await commit(is('ネコ', 'code'));
    assert.deepEqual(recorded.targets[0].variables, {score: ['スコア', 0], lives: ['ライフ', 0]});
    assert.deepEqual(recorded.targets[0].lists, {log: ['記録', []]});
    assert.deepEqual(recorded.targets[0].broadcasts, {go: 'はじめ'});
    assert.deepEqual(cat(recorded).variables, {own: ['自分の値', 0]});
    // A renamed variable keeps its recorded value.
    assert.deepEqual((await commit(is('イヌ', 'code'))).targets[0].variables.score, ['得点', 0]);
    const values = (await rows()).all.find(is('Stage', 'values'));
    assert.deepEqual(values.values.map(({name, before, after}) => [name, before, after]),
        [['得点', 0, 120], ['ライフ', 0, 3], ['別', undefined, 1], ['記録', [], ['a', 'b']]]);
    const chosen = await commit(is('Stage', 'values'));
    assert.deepEqual(chosen.targets[0].variables, {score: ['得点', 120], lives: ['ライフ', 3]});
    assert.deepEqual((await commit(is('Stage', 'data'))).targets[0].variables.other, ['別', 0]);
});

test('a run changes only rows of its own, and removing a definition needs the code that used it to go first', async t => {
    const read = {flag: block('event_whenflagclicked', 'show', null), show: block('data_showvariable', null, 'flag', {}, {VARIABLE: ['スコア', 'score']})};
    const {rows, commit, git, save} = await fixture(t, project => {project.targets[1].blocks = read;});
    git('add', '-A');
    git('commit', '-qm', 'uses the score');
    const ran = base();
    ran.targets[1].blocks = read;
    ran.targets[0].variables.score[1] = 55;
    Object.assign(ran.targets[1], {x: 40, direction: 15, visible: false});
    await save(ran);
    assert.deepEqual((await rows()).all.map(element => element.kind), ['values', 'state']);

    const removed = base();
    removed.targets[0].variables = {};
    await save(removed);
    await assert.rejects(commit(is('Stage', 'data')), {code: 'partialInvalid'}, 'the cat still uses it in this version');
    await commit(is('ネコ', 'code'));
    assert.deepEqual((await commit(is('Stage', 'data'))).targets[0].variables, {});
});

test('sprites are added and removed as a whole, and comments follow their block', async t => {
    const {commit} = await fixture(t, project => {
        project.targets.splice(2, 1, sprite('トリ', 2, 'green'));
        project.targets[1].blocks = move(20);
        project.targets[1].blocks.move.comment = 'c1';
        project.targets[1].comments = {c1: {blockId: 'move', x: 0, y: 0, width: 10, height: 10, minimized: false, text: '速く'},
            c2: {blockId: null, x: 0, y: 0, width: 10, height: 10, minimized: false, text: 'メモ'}};
    });
    const added = await commit(is('トリ', 'costumes'));
    assert.deepEqual(added.targets.map(target => target.name), ['Stage', 'ネコ', 'トリ', 'イヌ']);
    assert.equal(new Set(added.targets.map(target => target.layerOrder)).size, 4);
    assert.deepEqual(added.targets[2].blocks, move(10));
    const code = await commit(is('ネコ', 'code'));
    assert.deepEqual(Object.keys(cat(code).comments), ['c1']);
    assert.deepEqual(Object.keys(cat(await commit(is('ネコ', 'settings'))).comments), ['c1', 'c2']);
    assert.deepEqual((await commit(is('イヌ', 'code'))).targets.map(target => target.name), ['Stage', 'ネコ', 'トリ']);
});

test('code that needs a new extension records the extension with it', async t => {
    const {commit, at, git} = await fixture(t, project => {
        project.extensions = ['mine', 'pen'];
        project.extensionURLs = {mine: 'embedded-extension:extensions/mine.js'};
        project.targets[1].blocks = {flag: block('event_whenflagclicked', 'run', null), run: block('mine_run', null, 'flag')};
        project.targets[2].blocks = move(30);
    });
    await fs.mkdir(at('extensions'));
    await fs.writeFile(at('extensions/mine.js'), 'Scratch.extensions.register({});');
    await fs.writeFile(at('embedded-extensions.json'), json({formatVersion: 1, extensions: [{id: 'mine', path: 'extensions/mine.js',
        mediaType: 'text/javascript', parameters: [], encoding: 'percent'}]}));
    const plain = await commit(is('イヌ', 'code'));
    assert.deepEqual(plain.extensions, []);
    const recorded = await commit(is('ネコ', 'code'));
    assert.deepEqual(recorded.extensions, ['mine', 'pen']);
    assert.equal(git('status', '--porcelain'), '');
});

test('other files keep their own choice and staged state', async t => {
    const {commit, at, git} = await fixture(t, project => {project.targets[1].blocks = move(20); project.targets[2].x = 5;});
    await fs.writeFile(at('notes.txt'), 'second\n');
    await fs.writeFile(at('todo.txt'), 'todo\n');
    git('add', 'todo.txt', 'project.source.json');
    await commit(is('ネコ', 'code'), ['notes.txt']);
    assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'notes.txt\nproject.source.json');
    assert.equal(git('status', '--porcelain'), ' M project.source.json\nA  todo.txt');
});

test('stops when the project changes after the selection, and leaves Git as it was', async t => {
    const {rows, repository, at, git} = await fixture(t, project => {project.targets[1].blocks = move(20); project.targets[2].x = 5;});
    const {snapshot, list, all} = await rows();
    const keys = new Set([all.find(is('ネコ', 'code')).key]);
    const selected = await repository.selectProjectElements(snapshot, '', list, keys, []);
    const index = await fs.readFile(at('.git/index')), head = git('rev-parse', 'HEAD');
    await fs.appendFile(at('project.source.json'), '\n');
    await assert.rejects(repository.localOperation({kind: 'commit', message: 'late', selection: {branch: 'main', head, files: selected}}, () => {}),
        {code: 'changed'});
    await assert.rejects(repository.selectProjectElements(snapshot, '', list, keys, []), {code: 'changed'});
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.deepEqual(await fs.readFile(at('.git/index')), index);
});

test('correcting the last commit adds only the selected rows to it', async t => {
    const {commit, rows, repository, git} = await fixture(t, project => {
        project.targets[1].blocks = move(20);
        project.targets[2].blocks = move(30);
    });
    const parent = git('rev-parse', 'HEAD');
    await commit(is('ネコ', 'code'));
    const {snapshot, list, all} = await rows();
    const files = await repository.selectProjectElements(snapshot, '', list, new Set([all.find(is('イヌ', 'code')).key]), [], validateSourceFiles);
    await repository.localOperation({kind: 'amendCommit', head: snapshot.head, message: 'both', selection: {branch: 'main', head: snapshot.head, files}}, () => {});
    assert.equal(git('rev-parse', 'HEAD^'), parent);
    const recorded = JSON.parse(git('show', 'HEAD:project.source.json'));
    assert.deepEqual([cat(recorded).blocks, dog(recorded).blocks], [move(20), move(30)]);
    assert.equal(git('log', '-1', '--format=%s'), 'both');
    assert.equal(git('status', '--porcelain'), '');
});
