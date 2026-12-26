// SPDX-License-Identifier: MPL-2.0
import * as git from 'isomorphic-git';
import type {TreeEntry} from 'isomorphic-git';
import {errorCode, GitPanelError} from './filesystem.js';
import {commitAuthor, savedCommitAuthor, type GitAuthor} from './commit-author.js';
import {createMutationFs} from './mutation-fs.js';
import {pushWithoutForce} from './remote-operations.js';
import type {GetRemoteSession} from './remote-operations.js';
import {createGitSmartHttp, MAX_GIT_REQUEST_BYTES, remoteUrl} from './smart-http.js';
import type {PublicationRepository} from './publish-ref.js';
export {inspectPublicationRepository} from './publish-ref.js';

export const MAX_PAGES_ASSET_BYTES = 16 * 1024 * 1024;
export const MAX_PAGES_ASSETS_BYTES = MAX_GIT_REQUEST_BYTES - 1024 * 1024;
export interface PagesAssetFile {readonly path: string; readonly sha256: string; readonly bytes: Uint8Array}
export interface PagesAssetPublicationRequest {
    remote: string;
    branch: string;
    base: string;
    folder: '/' | '/docs';
    files: readonly PagesAssetFile[];
    guard?(): void;
    signal?: AbortSignal;
}
export interface PagesAssetPublicationResult {
    readonly commit: string;
    readonly changed: boolean;
    readonly paths: readonly string[];
}
/** A host binds a repository and its existing GitHub connection. No token is exposed to the screen. */
export interface PagesAssetPublicationPort {
    inspect(signal?: AbortSignal): Promise<PublicationRepository>;
    publish(request: PagesAssetPublicationRequest): Promise<PagesAssetPublicationResult>;
}

/** Publish only content-addressed assets, using a temporary Git overlay and a compare-before-push guard. */
export async function publishPagesAssets({root, remote, branch, base, folder, files, getSession,
    guard = () => {}, signal, fetch, author, localAuthor}: PagesAssetPublicationRequest & {
    root: FileSystemDirectoryHandle;
    getSession: GetRemoteSession;
    /** The account chosen for commits. It is used as given, over the repository's Git settings. */
    author?: GitAuthor;
    /** Fills what the repository's Git settings lack. */
    localAuthor?: GitAuthor;
    fetch?: typeof globalThis.fetch;
}): Promise<PagesAssetPublicationResult> {
    const check = () => { signal?.throwIfAborted(); guard(); };
    check();
    if (!/^[0-9a-f]{40}$/u.test(base) || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,249}$/u.test(branch) ||
        branch.includes('..') || branch.endsWith('.') || branch.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock')) ||
        (folder !== '/' && folder !== '/docs') || !files.length || files.length > 1024) throw new GitPanelError('invalid');
    // Validate sizes before copying, then keep caller edits away from the bytes eventually pushed.
    let total = 0;
    const snapshot = files.map(file => {
        if (!(file.bytes instanceof Uint8Array)) throw new GitPanelError('invalid');
        if (file.bytes.length > MAX_PAGES_ASSET_BYTES) throw new GitPanelError('large');
        if (!/^tw-plus-assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}$/u.test(file.path) ||
            file.path.slice(15, 79) !== file.sha256) throw new GitPanelError('invalid');
        total += file.bytes.length;
        if (total > MAX_PAGES_ASSETS_BYTES) throw new GitPanelError('large');
        return {...file, bytes: file.bytes.slice()};
    });
    const unique = new Map<string, typeof snapshot[number]>();
    for (const file of snapshot) {
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', file.bytes)),
            byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== file.sha256) throw new GitPanelError('invalid');
        unique.set(file.path, file);
        check();
    }
    const {fs} = createMutationFs(root, false);
    const options = {fs, dir: '/', gitdir: '/.git', cache: {}};
    const configured = await git.getConfig({...options, path: 'remote.origin.url'});
    if (!configured || remoteUrl(configured) !== remoteUrl(remote)) throw new GitPanelError('session');
    const {name, email} = await commitAuthor(options, author ?? localAuthor ?? savedCommitAuthor(), !!author);
    if (/[<>\r\n]/u.test(name + email)) throw new GitPanelError('author');
    const session = await getSession(configured, true);
    if (!session) throw new GitPanelError('session');
    check();
    const transport = createGitSmartHttp({remote, connection: session.connection,
        getSession: () => getSession(configured, true), signal, fetch});
    const ref = 'refs/heads/' + branch;
    const refs = await git.listServerRefs({...transport, forPush: true, protocolVersion: 1});
    if (refs.find(entry => entry.ref === ref)?.oid !== base) throw new GitPanelError('changed');
    check();
    const readTree = async (oid: string) => (await git.readTree({...options, oid})).tree;
    const rootTree = await readTree(base).catch(async error => {
        if (errorCode(error) !== 'NotFoundError') throw error;
        const result = await git.fetch({...options, ...transport, remote: 'origin', ref, remoteRef: ref,
            singleBranch: true, tags: false});
        if (result.fetchHead !== base) throw new GitPanelError('changed');
        check();
        return readTree(base);
    });
    const directory = async (entries: TreeEntry[], path: string) => {
        const entry = entries.find(item => item.path === path);
        if (entry && entry.type !== 'tree') throw new GitPanelError('unsupported');
        return entry ? readTree(entry.oid) : [];
    };
    const source = folder === '/docs' ? await directory(rootTree, 'docs') : rootTree;
    const assets = await directory(source, 'tw-plus-assets');
    const next = new Map(assets.map(entry => [entry.path, entry]));
    let changed = false;
    for (const file of unique.values()) {
        check();
        const path = file.path.slice('tw-plus-assets/'.length);
        const existing = next.get(path);
        const oid = await git.writeBlob({...options, blob: file.bytes});
        if (existing) {
            // A content address is immutable; a different file or a symlink is not ours to overwrite.
            if (existing.mode !== '100644' || existing.oid !== oid) throw new GitPanelError('unsupported');
        } else {
            next.set(path, {path, oid, type: 'blob', mode: '100644'});
            changed = true;
        }
    }
    check();
    const paths = [...unique.keys()].map(path => folder === '/docs' ? 'docs/' + path : path);
    if (!changed) return {commit: base, changed: false, paths};
    const replace = (entries: TreeEntry[], path: string, oid: string) => git.writeTree({...options,
        tree: [...entries.filter(item => item.path !== path), {path, oid, type: 'tree', mode: '040000'}]});
    const assetTree = await git.writeTree({...options, tree: [...next.values()]});
    const sourceTree = await replace(source, 'tw-plus-assets', assetTree);
    const tree = folder === '/docs' ? await replace(rootTree, 'docs', sourceTree) : sourceTree;
    const signature = {name, email, timestamp: Math.floor(Date.now() / 1000), timezoneOffset: new Date().getTimezoneOffset()};
    const commit = await git.writeCommit({...options, commit: {tree, parent: [base], author: signature, committer: signature,
        message: 'Publish selected project assets to GitHub Pages\n'}});
    check();
    const result = await pushWithoutForce({...options, ...transport, remote: 'origin', ref: commit, remoteRef: ref, signal,
        onPrePush({remoteRef}) {
            check();
            if (remoteRef.ref !== ref || remoteRef.oid !== base) throw new GitPanelError('changed');
            return true;
        }}).catch(error => {
        if (error instanceof GitPanelError && error.code === 'pushUnknown') {
            Object.assign(error, {publication: {commit, changed: true, paths}});
        }
        throw error;
    });
    if (!result.refs[ref]?.ok) throw Object.assign(new GitPanelError('pushUnknown'), {
        publication: {commit, changed: true, paths}
    });
    return {commit, changed: true, paths};
}
