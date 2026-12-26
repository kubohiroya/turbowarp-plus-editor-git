import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {openRepository, openRepositoryArchive, readProjectHistoryLink} from '@kubohiroya/turbowarp-plus-editor-git';

const page = entries => `https://editor.test/plus/editor.html?${new URLSearchParams(entries)}`;
const project = 'https://editor.test/plus/samples/star.sb3';
const history = 'https://editor.test/plus/samples/star-history.zip';
const archive = files => ({files: Object.fromEntries(Object.entries(files).map(([name, text]) =>
    [name, {name, dir: name.endsWith('/'), date: new Date(0), async: async () => new TextEncoder().encode(text)}]))});

test('a link names a history only for a project of the same site', () => {
    assert.equal(readProjectHistoryLink(page([['project_url', project]])), null);
    assert.equal(readProjectHistoryLink(page([['project_url', project], ['history_url', history]])).href, history);
    const elsewhere = 'https://example.test/a.zip';
    for (const entries of [
        [['history_url', history]],
        [['project_url', project], ['history_url', history], ['history_url', history]],
        [['project_url', project], ['history_url', '']],
        [['project_url', project], ['history_url', elsewhere]],
        [['project_url', elsewhere], ['history_url', history]],
        [['project_url', project], ['history_url', 'http://editor.test/plus/samples/a.zip']],
        [['project_url', project], ['history_url', 'https://user:pass@editor.test/a.zip']]
    ]) assert.throws(() => readProjectHistoryLink(page(entries)), TypeError, JSON.stringify(entries));
});

test('an archive with an unsafe path or too much in it is refused', async () => {
    for (const name of ['../a', 'a/../b', '/a', 'a//b', './a', 'a\\b']) {
        await assert.rejects(openRepositoryArchive('x', archive({[name]: ''})), TypeError, name);
    }
    await assert.rejects(openRepositoryArchive('x', archive({a: '', 'a/b': ''})), TypeError);
    await assert.rejects(openRepositoryArchive('x', archive({a: '12345', b: '67890'}), {limit: 9}), RangeError);
});

test('a repository in memory can be read but not changed', async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'twgit-history-'));
    t.after(() => fs.rm(directory, {recursive: true, force: true}));
    // Background maintenance would add and remove files under .git while they are read below.
    const git = (...args) => execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0',
        '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], {cwd: directory});
    git('init', '-q', '-b', 'main');
    for (const text of ['one', 'two']) {
        await fs.writeFile(path.join(directory, 'notes.txt'), text);
        git('add', '-A');
        git('commit', '-q', '-m', text);
    }
    const files = {};
    for (const entry of await fs.readdir(directory, {recursive: true, withFileTypes: true})) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name), name = path.relative(directory, file).split(path.sep).join('/');
        const bytes = await fs.readFile(file);
        files[name] = {name, dir: false, date: new Date(0), async: async () => bytes};
    }
    const root = await openRepositoryArchive('star-history', {files});
    assert.equal(root.name, 'star-history');
    const snapshot = await (await openRepository(root)).read('');
    assert.equal(snapshot.branch, 'main');
    assert.equal(snapshot.head, String(git('rev-parse', 'HEAD')).trim());
    assert.deepEqual(snapshot.changes, []);
    const inside = await root.getDirectoryHandle('.git');
    assert.equal(await inside.isSameEntry(await root.getDirectoryHandle('.git')), true);
    assert.deepEqual(await root.resolve(inside), ['.git']);
    const refused = {name: 'NoModificationAllowedError'};
    await assert.rejects((await root.getFileHandle('notes.txt')).createWritable(), refused);
    await assert.rejects(root.getFileHandle('new.txt', {create: true}), refused);
    await assert.rejects(root.getDirectoryHandle('new', {create: true}), refused);
    await assert.rejects(root.removeEntry('notes.txt'), refused);
    await assert.rejects(root.getFileHandle('missing.txt'), {name: 'NotFoundError'});
    await assert.rejects(root.getFileHandle('.git'), {name: 'TypeMismatchError'});
});
