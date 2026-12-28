import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {validateSourceFiles} from '@kubohiroya/sb3-toolchain/browser';
import {base, block, cat, costume, dog, fixture, is, json, move} from './project-rows-fixture.js';

async function setup(t, change, folder = '', beforeWrite) {
    const context = await fixture(t, change, folder, beforeWrite);
    const {repository, rows, at, git} = context;
    const plan = async choose => {
        const {snapshot, list, all} = await rows();
        return repository.planProjectDiscard(snapshot, folder, choose && {list, keys: new Set(all.filter(choose).map(element => element.key))},
            validateSourceFiles);
    };
    const discard = async (choose, guard = () => {}) => {
        const planned = await plan(choose);
        await repository.localOperation({kind: 'discardProject', plan: planned}, guard);
        return planned;
    };
    const read = async () => JSON.parse(await fs.readFile(at('project.source.json'), 'utf8'));
    const undo = async () => repository.localOperation({kind: 'undoDiscard', oid: (await repository.readDiscardUndo()).oid}, () => {});
    const tree = async () => Object.fromEntries(await Promise.all((await fs.readdir(at(''), {recursive: true, withFileTypes: true}))
        .filter(entry => entry.isFile() && !`${entry.parentPath}/`.includes('/.git/'))
        .map(async entry => {const name = `${entry.parentPath}/${entry.name}`; return [name, await fs.readFile(name, 'utf8')];})));
    const status = () => git('status', '--porcelain', '-uall');
    return {...context, plan, discard, read, undo, tree, status};
}
const everything = project => {
    project.targets[1].blocks = move(20);
    project.targets[1].x = 40;
    project.targets[1].costumes = [costume('ネコ1', 'red'), costume('ネコ2', 'blue')];
    project.targets[2].blocks = move(30);
};

for (const folder of ['', 'games/walk']) test(`one sprite's code goes back, and the other changes stay (${folder || 'root'})`, async t => {
    const {discard, read, git, at, after, undo, tree} = await setup(t, everything, folder);
    await fs.writeFile(at('notes.txt'), 'mine\n');
    git('add', '-A');
    const head = git('rev-parse', 'HEAD'), before = await tree();
    const {files} = await discard(is('ネコ', 'code'));
    assert.deepEqual(files.map(file => file.path), [(folder && folder + '/') + 'project.source.json']);
    const expected = structuredClone(after);
    expected.targets[1].blocks = move(10);
    assert.deepEqual(await read(), expected);
    assert.equal(git('rev-parse', 'HEAD'), head);
    assert.equal(git('symbolic-ref', 'HEAD'), 'refs/heads/main');
    // Only the project file leaves the index; the note and the costumes stay staged.
    assert.ok(git('diff', '--cached', '--name-only').includes('notes.txt'));
    assert.ok(!git('diff', '--cached', '--name-only').includes('project.source.json'));
    await undo();
    assert.deepEqual(await tree(), before);
    git('fsck', '--no-progress');
});

test('a replaced and an added costume go back with their assets and the asset list', async t => {
    const {discard, read, status, tree} = await setup(t, everything);
    const names = async () => Object.keys(await tree()).filter(name => name.includes('/assets/')).map(name => name.split('/').at(-1)).sort();
    await discard(is('ネコ', 'costumes', 'ネコ2'));
    assert.deepEqual(cat(await read()).costumes, [costume('ネコ1', 'red')]);
    assert.ok(!(await names()).includes(costume('', 'blue').md5ext));
    await discard(is('ネコ', 'costumes', 'ネコ1'));
    assert.deepEqual(cat(await read()).costumes, [costume('ネコ1', 'orange')]);
    assert.deepEqual(await names(), [costume('', 'white'), costume('', 'orange'), costume('', 'brown')].map(item => item.md5ext).sort());
    assert.equal(status(), ' M project.source.json');
    // The last rows leave the very bytes of the commit.
    await discard(element => ['code', 'state'].includes(element.kind));
    assert.equal(status(), '');
});

test('an asset file edited in place goes back with its row', async t => {
    const {discard, at, status} = await setup(t, () => {});
    const file = at('assets/' + costume('', 'orange').md5ext);
    const old = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await discard(is('ネコ', 'costumes'));
    assert.equal(await fs.readFile(file, 'utf8'), old);
    assert.equal(status(), '');
});

test('added and removed sprites go back as a whole', async t => {
    const {discard, read, status} = await setup(t, project => {
        const added = structuredClone(project.targets[2]);
        project.targets.splice(2, 1, {...added, name: 'トリ', costumes: [costume('トリ1', 'gold')]});
    });
    await discard(is('イヌ', 'code'));
    assert.ok(dog(await read()));
    // Every row of an added sprite belongs together, as the panel passes them.
    await discard(element => JSON.parse(element.key)[0] === 'sprite:トリ');
    assert.deepEqual((await read()).targets.map(target => target.name), ['Stage', 'ネコ', 'イヌ']);
    assert.equal(status(), '');
});

test('restored code brings back the variables it uses with their contents, and a part that others need stays', async t => {
    const set = id => ({flag: block('event_whenflagclicked', 'set', null),
        set: block('data_setvariableto', null, 'flag', {VALUE: [1, [10, '0']]}, {VARIABLE: ['スコア', id]})});
    const {root, git, save, at, plan, discard, read, rows} = await setup(t, () => {});
    const old = base();
    old.targets[0].variables = {score: ['スコア', 7]};
    old.targets[1].blocks = set('score');
    await save(old);
    git('add', '-A');
    git('commit', '-qm', 'uses score');
    const now = structuredClone(old);
    now.targets[0].variables = {fresh: ['スコア', 3]};
    now.targets[1].blocks = move(5);
    now.targets[2].blocks = set('fresh');
    await save(now);
    const {definitions} = await discard(is('ネコ', 'code'));
    assert.deepEqual(definitions, ['スコア']);
    assert.deepEqual((await read()).targets[0].variables, {score: ['スコア', 7], fresh: ['スコア', 3]});
    const bytes = await fs.readFile(at('project.source.json'), 'utf8');
    await assert.rejects(plan(is('Stage', 'data')), {code: 'discardIncomplete'});
    assert.equal(await fs.readFile(at('project.source.json'), 'utf8'), bytes);
    // The contents of a new variable have nothing to go back to, so they are emptied.
    assert.ok((await rows()).all.some(is('Stage', 'values')));
    await discard(is('Stage', 'values'));
    assert.deepEqual((await read()).targets[0].variables.fresh, ['スコア', 0]);
    assert.ok(root);
});

test('code that needs a removed extension brings its settings and files back', async t => {
    const {git, save, at, discard, read, status} = await setup(t, () => {});
    const files = ids => json({formatVersion: 1, extensions: ids.map(id => ({id, path: `extensions/${id}.js`}))});
    const use = id => ({flag: block('event_whenflagclicked', 'go', null), go: block(id + '_go', null, 'flag')});
    const write = async (project, ids) => {
        await save(project);
        await fs.rm(at('extensions'), {recursive: true, force: true});
        await fs.mkdir(at('extensions'));
        for (const id of ids) await fs.writeFile(at(`extensions/${id}.js`), `// ${id}\n`);
        await fs.writeFile(at('embedded-extensions.json'), files(ids));
    };
    const old = base();
    old.extensions = ['old'];
    old.targets[1].blocks = use('old');
    await write(old, ['old']);
    git('add', '-A');
    git('commit', '-qm', 'old extension');
    const now = base();
    now.extensions = ['fresh'];
    now.targets[1].blocks = move(5);
    now.targets[2].blocks = use('fresh');
    await write(now, ['fresh']);
    // The other sprite still needs the new one, and the settings of the extensions go back together.
    await assert.rejects(discard(is('ネコ', 'code')), {code: 'discardIncomplete'});
    now.targets[2].blocks = move(10);
    await write(now, ['fresh']);
    const plan = await discard(is('ネコ', 'code'));
    assert.equal(plan.addedExtensions, true);
    assert.deepEqual((await read()).extensions, ['old']);
    assert.equal(status(), '');
});

test('the whole project goes back as one step and can be brought back, without other files', async t => {
    const {discard, undo, tree, status, git, at, repository} = await setup(t, project => {
        everything(project);
        project.extensionStorage = {twplusactorstate: {files: 'directory:actor-states'}};
    });
    await fs.mkdir(at('actor-states'));
    await fs.writeFile(at('actor-states/start.yml'), 'speed: 3\n');
    await fs.writeFile(at('assets/unused.svg'), 'unused');
    await fs.writeFile(at('notes.txt'), 'mine\n');
    const before = await tree();
    const {files} = await discard();
    assert.ok(files.some(file => file.path === 'actor-states/start.yml' && file.after === null));
    assert.equal(status(), ' M notes.txt\n?? assets/unused.svg');
    git('fsck', '--no-progress');
    git('gc', '-q', '--prune=now');
    await undo();
    assert.deepEqual(await tree(), before);
    // Nothing is left to bring back twice.
    assert.equal(await repository.readDiscardUndo(), null);
});

test('the whole project goes back even when its data cannot be read', async t => {
    const {repository, at, status} = await setup(t, () => {});
    await fs.writeFile(at('project.source.json'), '{broken');
    await fs.writeFile(at('sb3-source.json'), 'broken');
    await fs.writeFile(at('assets/mine.svg'), 'mine');
    const plan = await repository.planProjectDiscard(await repository.read(''), '');
    await repository.localOperation({kind: 'discardProject', plan}, () => {});
    // It is not known whether the project used the new file, so it stays.
    assert.equal(status(), '?? assets/mine.svg');
});

test('the discarded state is offered only while the files and HEAD are as discarding left them', async t => {
    const {discard, repository, at, git} = await setup(t, everything);
    assert.equal(await repository.readDiscardUndo(), null);
    await discard();
    const {oid} = await repository.readDiscardUndo();
    const project = await fs.readFile(at('project.source.json'), 'utf8');
    await fs.writeFile(at('project.source.json'), project + '\n');
    assert.equal(await repository.readDiscardUndo(), null);
    await assert.rejects(repository.localOperation({kind: 'undoDiscard', oid}, () => {}), {code: 'changed'});
    assert.equal(await fs.readFile(at('project.source.json'), 'utf8'), project + '\n');
    await fs.writeFile(at('project.source.json'), project);
    assert.ok(await repository.readDiscardUndo());
    git('commit', '-q', '--allow-empty', '-m', 'next');
    assert.equal(await repository.readDiscardUndo(), null);
});

test('stops when something changed after the question, and puts back what a failure had replaced', async t => {
    let fail = false;
    const {plan, repository, at, tree, git, status} = await setup(t, everything, '', name => {
        if (fail && String(name).endsWith('project.source.json')) throw new Error('disk full');
    });
    const apply = planned => repository.localOperation({kind: 'discardProject', plan: planned}, () => {});
    const planned = await plan();
    git('add', 'project.source.json');
    await assert.rejects(apply(planned), {code: 'changed'});
    git('reset', '-q');
    const project = await fs.readFile(at('project.source.json'), 'utf8');
    await fs.writeFile(at('project.source.json'), project + ' ');
    await assert.rejects(apply(planned), {code: 'changed'});
    await fs.writeFile(at('project.source.json'), project);
    const before = await tree(), state = status();
    fail = true;
    await assert.rejects(apply(planned), /disk full/);
    assert.deepEqual(await tree(), before);
    assert.equal(status(), state);
    fail = false;
    git('commit', '-q', '--allow-empty', '-m', 'next');
    await assert.rejects(apply(planned), {code: 'changed'});
    assert.deepEqual(await tree(), before);
});

test('refuses a project the last commit does not have, and files whose mode cannot be kept', async t => {
    const {repository, plan, at, git, save, after} = await setup(t, everything);
    await fs.mkdir(at('other'));
    await fs.writeFile(at('other/project.source.json'), json(base()));
    await assert.rejects(repository.planProjectDiscard(await repository.read('other'), 'other'), {code: 'versionMissing'});
    await save(base());
    await fs.chmod(at('project.source.json'), 0o755);
    git('add', 'project.source.json');
    git('commit', '-qm', 'executable');
    await save(after);
    await assert.rejects(plan(), {code: 'unsupported'});
});
