import {Buffer} from 'buffer';
import {mountGitPanel} from '../dist/index.js';
import {prepareInitialRepository} from '../dist/initial-commit.js';
import {openRepository} from '../dist/repository.js';
import style from '../dist/style.css';

globalThis.Buffer ??= Buffer;
const encode = text => new TextEncoder().encode(text);
const source = project => encode(JSON.stringify(project, null, 2) + '\n');
const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="${color}"/></svg>`;
const costume = asset => ({name: 'Square', assetId: asset, dataFormat: 'svg', md5ext: asset + '.svg'});
const target = {variables: {}, lists: {}, broadcasts: {}, comments: {}, sounds: [], costumes: [], blocks: {}};
const before = {targets: [{...target, isStage: true, name: 'Stage'}, {...target, isStage: false, name: 'Cat', x: 0,
    costumes: [costume('old')], blocks: {
        flag: {opcode: 'event_whenflagclicked', next: 'move', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
        move: {opcode: 'motion_movesteps', next: null, parent: 'flag', inputs: {STEPS: [1, [4, '10']]}, fields: {}, shadow: false, topLevel: false}
    }}]};

globalThis.mountCommitSelection = async ({locale = 'ja', writable = true, sync = false, displayName} = {}) => {
    document.head.append(Object.assign(document.createElement('style'), {textContent: style}));
    const storage = await navigator.storage.getDirectory();
    const root = await storage.getDirectoryHandle(crypto.randomUUID(), {create: true});
    const write = async (path, bytes) => {
        const parts = path.split('/');
        let folder = root;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, {create: true});
        const stream = await (await folder.getFileHandle(parts.at(-1), {create: true})).createWritable();
        await stream.write(bytes);
        await stream.close();
    };
    const read = async path => {
        const parts = path.split('/');
        let folder = root;
        for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
        return (await (await folder.getFileHandle(parts.at(-1))).getFile()).arrayBuffer();
    };
    await prepareInitialRepository({directory: root, operationId: crypto.randomUUID(),
        remote: 'https://github.com/example/commit-selection.git', repositoryId: 1, timestamp: 1_700_000_000,
        author: {name: 'Fixture', email: 'fixture@example.invalid'}, files: [
            {path: 'project.source.json', bytes: source(before)},
            {path: 'sb3-source.json', bytes: encode(JSON.stringify({formatVersion: 1, project: 'project.source.json', assetsDirectory: 'assets'}))},
            {path: 'assets/old.svg', bytes: encode(svg('blue'))},
            {path: 'notes.txt', bytes: encode('first\n')}
        ]});
    const after = structuredClone(before);
    after.targets[1].x = 12;
    after.targets[1].blocks.move.inputs.STEPS = [1, [4, '20']];
    after.targets[1].costumes = [costume('new')];
    await write('project.source.json', source(after));
    await write('assets/new.svg', encode(svg('green')));
    await write('notes.txt', encode('leave this edit out of the commit\n'));
    const initialIndex = Array.from(new Uint8Array(await read('.git/index')));
    const repository = await openRepository(root);
    const initialHead = (await repository.read('')).head;
    globalThis.setRepositoryDisplayName = name => {displayName = name;};
    const panel = mountGitPanel({vm: {}, document, host: {
        openProject: async () => 'cancelled', isProjectDirty: () => false, isProjectRunning: () => false,
        repositoryName: async () => displayName,
        openPanel(request) {globalThis.gitTabIcon = request.icon; return false;},
        ...sync ? {connectionSettings: {
            modes: ['cloudflare'], getView: () => ({mode: 'cloudflare', write: true,
                state: {status: 'connected', account: {login: 'fixture'}}}),
            getSession: async () => null, select: async () => {}, connect: async () => {},
            disconnect: async () => {}, refresh: async () => {}
        }} : {},
        ...writable ? {localWrite: {}} : {}
    }});
    await panel.selectRepository(root, root);
    panel.open(locale);
    globalThis.inspectCommitSelection = async () => {
        const snapshot = await repository.read('');
        const changes = snapshot.head ? await repository.historyChanges(snapshot, snapshot.head) : [];
        return {rootName: root.name, initialIndex, initialHead, index: Array.from(new Uint8Array(await read('.git/index'))), head: snapshot.head,
            committedPaths: changes.map(change => change.path).sort(), changes: snapshot.changes.map(change => change.path)};
    };
};
