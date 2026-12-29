import React from 'react';
import {render} from 'react-dom';
import {PullRequestCreation} from '../src/pull-request-creation.tsx';
import {CommitAccordion} from '../src/commit-log.tsx';
import {Buffer} from 'buffer';
import * as git from 'isomorphic-git';
import {createMutationFs} from '../src/mutation-fs.ts';
import {mountGitPanel, renderHistoryView, renderBranchButton} from '../dist/index.js';
import {prepareInitialRepository} from '../dist/initial-commit.js';
import {openRepository} from '../dist/repository.js';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

// The host loads the shared dialog frame's stylesheet beside the panel's.
const style = windowsStyle + gitStyle;

globalThis.Buffer ??= Buffer;
const encode = text => new TextEncoder().encode(text);
const source = project => encode(JSON.stringify(project, null, 2) + '\n');
const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="${color}"/></svg>`;
const costume = asset => ({name: 'Square', assetId: asset, dataFormat: 'svg', md5ext: asset + '.svg'});
const target = {variables: {}, lists: {}, broadcasts: {}, comments: {}, sounds: [], costumes: [], blocks: {}};
const original = {targets: [{...target, isStage: true, name: 'Stage'}, {...target, isStage: false, name: 'Cat', x: 0,
    costumes: [costume('old')], blocks: {
        flag: {opcode: 'event_whenflagclicked', next: 'move', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
        move: {opcode: 'motion_movesteps', next: null, parent: 'flag', inputs: {STEPS: [1, [4, '10']]}, fields: {}, shadow: false, topLevel: false}
    }}]};

globalThis.mountCommitSelection = async ({locale = 'ja', writable = true, sync = false, displayName,
    dirty = false, sounds = false, twoSprites = false, sideHistory = false, openPanel = !sideHistory, pr = false, merged = false, tabs = false, anonymous = false, hostAuthor,
    otherCommits = 0} = {}) => {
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
    const before = structuredClone(original);
    if (twoSprites) before.targets.push({...structuredClone(before.targets[1]), name: 'Dog'});
    // A quiet tone, long enough to stop by hand.
    const tone = (pitch, seconds) => {
        const count = 8000 * seconds, bytes = new Uint8Array(44 + count * 2), view = new DataView(bytes.buffer);
        for (const [at, value] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) bytes.set(encode(value), at);
        for (const [at, value] of [[4, 36 + count * 2], [16, 16], [24, 8000], [28, 16000], [40, count * 2]]) view.setUint32(at, value, true);
        for (const [at, value] of [[20, 1], [22, 1], [32, 2], [34, 16]]) view.setUint16(at, value, true);
        for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, 300 * Math.sin(i * pitch), true);
        return bytes;
    };
    const sound = (name, asset, seconds) => ({name, assetId: asset, dataFormat: 'wav', md5ext: asset + '.wav', rate: 8000, sampleCount: 8000 * seconds});
    if (sounds) before.targets[1].sounds = [sound('Meow', 'meow1', 30), sound('Gone', 'gone', 1)];
    await prepareInitialRepository({directory: root, operationId: crypto.randomUUID(),
        remote: 'https://github.com/example/commit-selection.git', repositoryId: 1, timestamp: 1_700_000_000,
        author: {name: 'Fixture', email: 'fixture@example.invalid'}, files: [
            {path: 'project.source.json', bytes: source(before)},
            {path: 'sb3-source.json', bytes: encode(JSON.stringify({formatVersion: 1, project: 'project.source.json', assetsDirectory: 'assets'}))},
            {path: 'assets/old.svg', bytes: encode(svg('blue'))},
            ...sounds ? [{path: 'assets/meow1.wav', bytes: tone(.2, 30)}, {path: 'assets/gone.wav', bytes: tone(.3, 1)}] : [],
            {path: 'notes.txt', bytes: encode('first\n')}
        ]});
    if (anonymous) {
        // A repository without user.name and user.email, as in a new browser folder when no account is chosen.
        const config = new TextDecoder().decode(await read('.git/config'));
        await write('.git/config', encode(config.replace(/^\[user\][^[]*/mu, '')));
    }
    const after = structuredClone(before);
    after.targets[1].x = 12;
    after.targets[1].blocks.move.inputs.STEPS = [1, [4, '20']];
    after.targets[1].costumes = [costume('new')];
    if (twoSprites) after.targets[2].blocks.move.inputs.STEPS = [1, [4, '30']];
    if (sounds) {
        after.targets[1].sounds = [sound('Meow', 'meow2', 1), sound('Broken', 'broken', 2)];
        await write('assets/meow2.wav', tone(.4, 1));
        await write('assets/broken.wav', encode('not a sound'));
        globalThis.soundUrls = {created: 0, revoked: 0};
        const {createObjectURL, revokeObjectURL} = URL, live = new Set();
        URL.createObjectURL = blob => {
            const url = createObjectURL.call(URL, blob);
            if (blob.type.startsWith('audio/')) {soundUrls.created++; live.add(url);}
            return url;
        };
        URL.revokeObjectURL = url => {if (live.delete(url)) soundUrls.revoked++; revokeObjectURL.call(URL, url);};
        globalThis.players = [];
        const NativeAudio = globalThis.Audio;
        globalThis.Audio = function () {const player = new NativeAudio(); player.muted = true; players.push(player); return player;};
    }
    await write('project.source.json', source(after));
    await write('assets/new.svg', encode(svg('green')));
    await write('notes.txt', encode('leave this edit out of the commit\n'));
    const initialIndex = Array.from(new Uint8Array(await read('.git/index')));
    const repository = await openRepository(root);
    const initialHead = (await repository.read('')).head;
    const commitFixture = async (paths, message) => {
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git'};
        for (const filepath of paths) await git.add({...options, filepath});
        const oid = await git.commit({...options, message,
            author: {name: 'Fixture', email: 'fixture@example.invalid', timestamp: 1_800_000_000, timezoneOffset: 0}});
        await transaction.commit(() => {});
        return oid;
    };
    globalThis.sharedCommit = initialHead;
    if (otherCommits) {
        // A branch off the first commit, with commits newer than the current branch's; it is on GitHub too.
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git'};
        const {commit: {tree}} = await git.readCommit({...options, oid: initialHead});
        let parent = initialHead;
        for (let index = 1; index <= otherCommits; index++) parent = await git.commit({...options, ref: 'refs/heads/other', parent: [parent], tree,
            message: `other ${index}`, author: {name: 'Fixture', email: 'fixture@example.invalid', timestamp: 1_750_000_000 + index, timezoneOffset: 0}});
        await git.writeRef({...options, ref: 'refs/remotes/origin/other', value: parent, force: true});
        await transaction.commit(() => {});
    }
    const mergeOid = merged ? await commitFixture(['project.source.json', 'assets/new.svg', 'notes.txt'], 'Merge PR #9') : null;
    const mergedPR = {number: 9, title: '歩数を20歩に変更', body_text: '', user: {login: 'fixture'}, changed_files: 1,
        state: 'closed', merged_at: '2026-11-29T08:00:00Z', merge_commit_sha: mergeOid,
        base: {sha: initialHead, ref: 'main', repo: {full_name: 'example/commit-selection'}},
        head: {sha: mergeOid, ref: 'move-faster', repo: {full_name: 'example/commit-selection'}}};
    const tabViews = new Map();
    const tabRoot = document.createElement('section');
    if (tabs) {tabRoot.style.cssText = 'position:relative;z-index:1;display:flex;height:850px;width:100%;background:white'; document.body.append(tabRoot);}
    globalThis.tabRequests = tabViews;
    globalThis.closeGitTestTab = id => {
        const tab = tabViews.get(id);
        if (!tab || tab.request.canClose?.() === false) return false;
        tabViews.delete(id);tab.session.dispose();tab.element.remove();return true;
    };
    let heldNameRead;
    const hold = start => {
        let entered, release;
        const started = new Promise(resolve => {entered = resolve;});
        const resumed = new Promise(resolve => {release = resolve;});
        heldNameRead = {entered, resumed};
        globalThis.releaseHeldGitRefresh = release;
        start();
        return started;
    };
    globalThis.startHeldGitRefresh = () => hold(() => {void panel.refresh();});
    globalThis.startHeldGitBinding = () => hold(() => {globalThis.heldGitBinding = panel.selectRepository(root, root);});
    let listener;
    globalThis.mergeCheckout = {mergeOid, loadedSteps: '10', cancel: false};
    let connection = {status: 'connected', write: true};
    let failSignIn = false;
    globalThis.failNextSignIn = () => {failSignIn = true;};
    globalThis.disconnectTestAccount = async () => {connection = {status: 'disconnected', write: false}; await panel.refresh();};
    globalThis.remoteCalls = [];
    globalThis.setRepositoryDisplayName = name => {displayName = name;};
    let prMode = pr;
    const prState = {source: initialHead, base: initialHead, capability: true};
    globalThis.publicationCalls = [];
    const publicationProgress = {job: null, running: false};
    const publicationListeners = new Set();
    const advertised = () => [{name: 'main', oid: prState.base}, {name: 'feature', oid: prState.source}, {name: 'release', oid: initialHead}];
    const publicationSession = async () => ({connection: {mode: 'cloudflare', proxyOrigin: 'https://commit-log.fixture'},
        bearer: 'fixture-read', expiresAt: Date.now() + 600_000});
    const nativeFetch = globalThis.fetch;
    const packet = text => (new TextEncoder().encode(text).length + 4).toString(16).padStart(4, '0') + text;
    globalThis.fetch = (url, init) => {
        const target = new URL(url);
        if (target.origin === 'https://api.github.com') {
            const route = target.pathname.replace('/repos/example/commit-selection', '');
            if (route === '/pulls') return Promise.resolve(Response.json(merged ? [mergedPR] : []));
            if (merged && route === '/pulls/9') return Promise.resolve(Response.json(mergedPR));
            if (merged && route === '/pulls/9/files') return Promise.resolve(Response.json([{
                filename: 'project.source.json', sha: mergeOid, status: 'modified', additions: 1, deletions: 1,
                patch: '@@ -1 +1 @@\n-10\n+20\n'
            }]));
            return Promise.resolve(Response.json([], {status: 404}));
        }
        if (new URL(url).origin !== 'https://commit-log.fixture') return nativeFetch(url, init);
        publicationCalls.push(['read-refs', String(url)]);
        return Promise.resolve(new Response(packet('# service=git-upload-pack\n') + '0000' +
            packet(prState.base + ' HEAD\0multi_ack symref=HEAD:refs/heads/main\n') +
            advertised().map(branch => packet(branch.oid + ' refs/heads/' + branch.name + '\n')).join('') + '0000',
            {headers: {'content-type': 'application/x-git-upload-pack-advertisement'}}));
    };
    const publication = {prepare: async options => {
        options.guard();publicationCalls.push(['prepare', options.commit.commitOid, options.commit.message]);
        return {remote: 'https://github.com/example/commit-selection.git', defaultBranch: 'main', branches: advertised(),
            head: 'tw-plus/pr-fixture', capabilities: prState.capability ? ['pulls-write'] : [],
            progress: () => publicationProgress, subscribe(listener) {publicationListeners.add(listener);return () => publicationListeners.delete(listener);},
            async submit(draft, current) {
                if (!current()) throw new Error('changed');
                publicationCalls.push(['submit', draft]);publicationProgress.job = {status: 'done', pullNumber: 7};
                for (const listener of publicationListeners) listener();return true;
            }, resume() {publicationCalls.push(['resume']);}};
    }};
    const switchToFeature = async () => {
        const {head} = await repository.read('');
        await write('.git/refs/heads/feature', encode(head + '\n'));
        await write('.git/refs/heads/main', encode(initialHead + '\n'));
        await write('.git/HEAD', encode('ref: refs/heads/feature\n'));
        return head;
    };
    if (pr) await switchToFeature();
    const vm = {};
    const panel = mountGitPanel({vm, document, host: {
        openProject: async () => 'cancelled',
        async reloadProject(directory) {
            if (!merged || mergeCheckout.cancel) return 'cancelled';
            const file = await (await directory.getFileHandle('project.source.json')).getFile();
            mergeCheckout.loadedSteps = JSON.parse(await file.text()).targets[1].blocks.move.inputs.STEPS[1][1];
            listener?.('loaded');
            return 'opened';
        },
        ...merged ? {projectDirectory: () => root, subscribe: callback => {
            listener = callback;
            return () => {listener = undefined;};
        }} : {},
        isProjectDirty: () => dirty, isProjectRunning: () => false,
        repositoryName: async () => {
            const held = heldNameRead; heldNameRead = undefined;
            if (held) {held.entered(); await held.resumed;}
            return displayName;
        },
        openPanel(request) {
            globalThis.gitTabIcon = request.icon;
            if (!tabs) return false;
            const id = request.reference.documentId;
            if (tabViews.has(id)) return true;
            const element = document.createElement('article');element.dataset.gitView = id;
            element.style.cssText = 'position:relative;flex:1;min-width:0;height:100%';tabRoot.append(element);
            const record = {request, element};tabViews.set(id, record);
            record.session = request.mount(element, () => closeGitTestTab(id));
            return true;
        },
        ...sync ? {connectionSettings: {
            modes: ['cloudflare'], getView: () => ({mode: 'cloudflare', write: connection.write,
                state: {status: connection.status, account: {login: 'fixture'}}}),
            getSession: async (remote, write) => {remoteCalls.push({remote, write}); return prMode ? publicationSession() : null;}, select: async () => {},
            connect: async () => {if (failSignIn) {failSignIn = false; throw new Error('GIT_UNAVAILABLE');} connection = {status: 'connected', write: true};},
            disconnect: async () => {}, refresh: async () => {}
        }} : {},
        ...pr ? {pullRequestPublication: () => publication} : {},
        ...writable ? {localWrite: hostAuthor ? {author: () => hostAuthor} : {}} : {}
    }});
    await panel.selectRepository(root, root);
    globalThis.clearGitTestRepository = () => panel.clearRepository();
    globalThis.bindGitTestRepository = () => panel.selectRepository(root, root);
    globalThis.disposeGitTestPanels = () => panel.dispose();
    if (tabs) {
        const branch = document.createElement('nav');branch.id = 'test-branch-menu';branch.style.cssText = 'position:relative;z-index:2;background:white';document.body.prepend(branch);
        render(renderBranchButton(React.createElement, {vm, locale}), branch);
    }
    globalThis.advanceMergeCheckout = async () => {
        after.targets[1].blocks.move.inputs.STEPS[1][1] = '30';
        await write('project.source.json', source(after));
        const oid = await commitFixture(['project.source.json'], 'Later change');
        await panel.refresh();
        return oid;
    };
    globalThis.notifyAnotherProjectLoad = () => listener?.('loaded');
    globalThis.rebindMergeCheckout = () => panel.selectRepository(root, root);
    globalThis.populateHistory = async (count = 60) => {
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git'};
        let head = (await repository.read('')).head;
        const {commit} = await git.readCommit({...options, oid: head});
        for (let index = 1; index <= count; index++) {
            const author = {name: 'Fixture', email: 'fixture@example.invalid', timestamp: 1_700_000_000 + index * 60, timezoneOffset: 0};
            head = await git.writeCommit({...options, commit: {tree: commit.tree, parent: [head], author, committer: author,
                message: `履歴ズーム ${index}\n\n全文ログ ${index}\n`}});
        }
        await git.writeRef({...options, ref: 'refs/heads/main', value: head, force: true});
        await transaction.commit(() => {});
        await panel.refresh();
    };
    globalThis.populateParallelBranches = async count => {
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git'};
        const {commit} = await git.readCommit({...options, oid: initialHead});
        for (let index = 1; index <= count; index++) {
            const author = {name: 'Fixture', email: 'fixture@example.invalid', timestamp: 1_800_000_000 + index * 60, timezoneOffset: 0};
            const oid = await git.writeCommit({...options, commit: {tree: commit.tree, parent: [initialHead], author, committer: author,
                message: `並列するブランチ ${index}\n`}});
            await git.writeRef({...options, ref: `refs/heads/b${index}`, value: oid, force: true});
        }
        await transaction.commit(() => {});
        await panel.refresh();
    };
    if (sideHistory) {
        const side = document.createElement('aside');
        side.id = 'external-history';
        side.style.cssText = 'width:280px;height:420px;overflow:auto;border:1px solid GrayText;position:relative';
        document.body.append(side);
        globalThis.renderSideHistory = (query = '') => render(renderHistoryView(React.createElement, {vm, locale, query}), side);
        renderSideHistory();
    }
    if (openPanel) panel.open(locale);
    globalThis.writeFixtureFile = async (path, text) => {await write(path, encode(text)); await panel.refresh();};
    globalThis.readFixtureFile = path => read(path).then(bytes => new TextDecoder().decode(bytes), () => null);
    globalThis.forgetOrigin = async () => {
        const config = new TextDecoder().decode(await read('.git/config'));
        await write('.git/config', encode(config.replace(/^\[remote "origin"\][^[]*/mu, '')));
        await panel.refresh();
    };
    globalThis.readLastCommits = async () => (await git.log({fs: createMutationFs(root, false).fs, dir: '/', gitdir: '/.git'}))
        .map(({commit}) => ({message: commit.message, tree: commit.tree}));
    globalThis.refreshCommitSelection = () => panel.refresh();
    globalThis.readCommitAuthor = async () => {
        const options = {fs: createMutationFs(root, false).fs, dir: '/', gitdir: '/.git'};
        const [{commit}] = await git.log({...options, depth: 1});
        return {author: commit.author.name + ' <' + commit.author.email + '>',
            configured: await git.getConfig({...options, path: 'user.name'}) ?? null};
    };
    // Simulate a successful fetch/push observation in the disposable local fixture; no GitHub request is sent.
    globalThis.observeRemoteCommit = async ({oid = initialHead, repository = 'example/commit-selection'} = {}) => {
        await write('.git/refs/remotes/origin/main', encode(oid + '\n'));
        await write('.git/tw-plus-remote-check.json', encode(JSON.stringify({version: 1, repository,
            ref: 'refs/remotes/origin/main', oid, checkedAt: Date.parse('2026-11-29T08:00:00Z')})));
        await panel.refresh();
    };
    globalThis.configureSendPreview = async ({kind = 'same', clean = false, connected = true, write: allowWrite = true} = {}) => {
        connection = {status: connected ? 'connected' : 'disconnected', write: allowWrite};
        const {head} = await repository.read('');
        let remoteHead = head;
        if (kind === 'ahead') remoteHead = initialHead;
        if (kind === 'behind' || kind === 'diverged') {
            const transaction = createMutationFs(root, false);
            const options = {fs: transaction.fs, dir: '/', gitdir: '/.git'};
            const parent = kind === 'diverged' ? initialHead : head;
            const {commit} = await git.readCommit({...options, oid: parent});
            const author = {name: 'Remote fixture', email: 'fixture@example.invalid', timestamp: 1_800_000_000, timezoneOffset: 0};
            remoteHead = await git.writeCommit({...options, commit: {tree: commit.tree, parent: [parent], author, committer: author,
                message: 'GitHub側の追加コミット\n'}});
            await transaction.commit(() => {});
        }
        if (clean) {
            const transaction = createMutationFs(root, true);
            await git.checkout({fs: transaction.fs, dir: '/', gitdir: '/.git', ref: 'main', force: true});
            await transaction.commit(() => {});
            const assets = await root.getDirectoryHandle('assets');
            try {await assets.removeEntry('new.svg');} catch {}
        }
        if (kind === 'unknown') {
            try {
                let folder = root;
                for (const part of ['.git', 'refs', 'remotes', 'origin']) folder = await folder.getDirectoryHandle(part);
                await folder.removeEntry('main');
            } catch {}
        } else {
            await write('.git/refs/remotes/origin/main', encode(remoteHead + '\n'));
            await write('.git/tw-plus-remote-check.json', encode(JSON.stringify({version: 1, repository: 'example/commit-selection',
                ref: 'refs/remotes/origin/main', oid: remoteHead, checkedAt: Date.UTC(2026, 10, 29, 8)}) + '\n'));
        }
        await panel.refresh();
    };
    globalThis.configurePRFixture = async ({published = true, base = initialHead, capability = true} = {}) => {
        const {head} = await repository.read('');
        prState.source = published ? head : initialHead;prState.base = base;prState.capability = capability;
        await write('.git/refs/remotes/origin/feature', encode(prState.source + '\n'));
        await write('.git/tw-plus-remote-check.json', encode(JSON.stringify({version: 1, repository: 'example/commit-selection',
            ref: 'refs/remotes/origin/feature', oid: prState.source, checkedAt: Date.UTC(2026, 10, 29, 8)}) + '\n'));
        await panel.refresh();
    };
    globalThis.changeAdvertisedPRSource = published => {prState.source = published ? prState.source : initialHead;};
    globalThis.openPullRequestLog = async () => {
        panel.dispose();
        prMode = true;prState.source = await switchToFeature();
        const snapshot = await repository.read('');
        const host = document.createElement('div');host.className = 'twgit-panel';
        host.style.cssText = 'position:fixed;inset:20px;width:auto;height:auto;container-type:inline-size;--twgit-border:GrayText;--twgit-accent:#5746bd';
        document.body.append(host);
        const draw = selected => render(React.createElement(PullRequestCreation, {repository, snapshot, branch: 'feature', locale,
            connected: true, isCurrent: () => true, selected, onSelect: draw, getSession: publicationSession, publication}), host);
        draw(null);
    };
    globalThis.openRemoteCommitLog = () => {
        panel.dispose();
        const host = document.createElement('div');
        host.className = 'twgit-panel';
        host.style.cssText = 'position:fixed;inset:20px;width:auto;height:auto;padding:12px;overflow:auto';
        document.body.append(host);
        render(React.createElement(CommitAccordion, {locale, commit: {oid: 'a'.repeat(40), author: 'remote author',
            timestamp: NaN, message: 'Remote subject\n\n<script>window.unexpected = true</script>\nAnother line'}}), host);
    };
    globalThis.readRecordedProject = async () => {
        const snapshot = await repository.read('');
        return JSON.parse(new TextDecoder().decode((await repository.readProjectVersion(snapshot.head, '')).get('project.source.json')));
    };
    globalThis.readWorkingProject = async () => JSON.parse(new TextDecoder().decode(await read('project.source.json')));
    globalThis.inspectCommitSelection = async () => {
        const snapshot = await repository.read('');
        const changes = snapshot.head ? await repository.historyChanges(snapshot, snapshot.head) : [];
        return {rootName: root.name, initialIndex, initialHead, index: Array.from(new Uint8Array(await read('.git/index'))), head: snapshot.head,
            committedPaths: changes.map(change => change.path).sort(), changes: snapshot.changes.map(change => change.path)};
    };
};
