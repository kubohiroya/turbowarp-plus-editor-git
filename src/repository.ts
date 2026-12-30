import * as git from 'isomorphic-git';
import {createTwoFilesPatch} from 'diff';
import {createReadOnlyFs, errorCode, GitPanelError, pathParts, readOptional, sameBytes} from './filesystem.js';
import {runPullRequestFetch, runRemoteOperation} from './remote-operations.js';
import {writeOrigin} from './origin-settings.js';
export {originInput} from './origin-settings.js';
import {readRemoteCheck} from './remote-check.js';
import {classifyCommitPublication} from './commit-publication.js';
import type {CommitPublication} from './commit-publication.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {createProjectSourceDiff} from './project-source-patch.js';
import type {ProjectSourceReviewFile} from './project-source-review.js';
import {runLocalOperation} from './local-operations.js';
import type {CommitFile, LocalOperation} from './local-operations.js';
import {planDiscard, type DiscardPlan} from './discard-changes.js';
import {planProjectDiscard, readDiscardUndo, type DiscardUndo, type ProjectDiscardPlan, type ProjectRows} from './discard-project.js';
import {readCommitAmendment, type CommitAmendment} from './commit-amendment.js';
import {inspectBranchDeletion} from './branch-deletion.js';
import {inspectBranchRename} from './branch-rename.js';
import {deleteRemoteBranch, inspectRemoteBranch, restoreRemoteBranch, type RemoteBranchDeletion} from './remote-branch.js';
import type {GetRemoteSession, RemoteOperation} from './remote-operations.js';
import {assetLimit, assetsDirectoryParts, folderSettingsLimit, isAssetName} from './project-asset-paths.js';
import type {ProjectAssetLoader, ProjectVersion} from './project-assets.js';
import type {FileVersion} from './change-marks.js';
import {projectDirectories, projectSourceFiles} from './version-files.js';
import {planProjectRestore, projectScope, projectVersionFile} from './project-version.js';
import {composeManifest, composeProject} from './partial-project.js';
import type {ProjectChangeList} from './project-change-model.js';
import {createMergePlan, mergeRepositoryFilePrefix, type MergePlan, type MergePlanBranch, type MergePlanFiles} from './merge-plan.js';
import {prepareMergeCommit, type ValidateMergeProject} from './merge-plan-commit.js';
import {projectAssetNames, type FileVersions} from './project-folder-merge.js';
import {parseSourceProject} from './project-source-merge.js';

export {createReadOnlyFs, GitPanelError} from './filesystem.js';
export {pullRequestRef} from './remote-operations.js';
export type {PullRequestFetch} from './remote-operations.js';
export type ChangeGroup = 'staged' | 'unstaged' | 'untracked' | 'commit';
export interface FileChange {
    path: string;
    group: ChangeGroup;
    before: string | null;
    after: string | null;
    worktree: boolean;
    /** Compare the saved file with HEAD even when the index has a different version. */
    fromHead?: boolean;
    oldMode: number | null;
    newMode: number | null;
    /** For `commit` changes, the commit compared with its first parent. */
    commit?: string;
}
/** A version of the pull request's base to compare with: GitHub's base commit when known, else a branch on origin. */
export interface PullRequestBase {
    /** The base commit GitHub reported, used when the fetch brought it. */
    sha?: string;
    /** The base branch, read from `refs/remotes/origin/<branch>` when `sha` is missing or not local. */
    branch?: string;
}
export interface PullRequestFiles {
    /** The base that was compared: the branch it was named by, if any, and its commit. */
    base: {ref: string | null; sha: string};
    head: string;
    /** The merge base of `base.sha` and `head`, like GitHub's three-dot comparison; `null` for unrelated histories. */
    mergeBase: string | null;
    /** Every changed path from the merge base to the head, with project data as a project-source diff. */
    files: ProjectSourceReviewFile[];
}
export interface Commit {
    oid: string;
    message: string;
    fullMessage?: string;
    author: string;
    timestamp: number;
}
type Entry = FileVersion;
/** Where one version of a file is read from: a commit or tree, the index, or the working tree. */
type Source = {kind: 'tree'; ref: string} | {kind: 'index'} | {kind: 'worktree'};
/**
 * Two versions of a project folder as a person sees them: the last commit and the working tree, so changes split
 * across the index and the working tree read as one; or one commit and its first parent.
 */
export type ProjectComparison = {kind: 'worktree'} | {kind: 'commit'; commit: string};
/** A ref drawn next to a commit in the history: a local branch, `origin/<name>`, or HEAD when it is detached. */
export interface HistoryRef {
    kind: 'branch' | 'remote' | 'head';
    /** The branch name; `origin/<name>` for remote branches; `HEAD` for a detached HEAD. */
    name: string;
    /** The branch HEAD is on, or the detached HEAD. */
    current: boolean;
}
export interface HistoryCommit {
    oid: string;
    parents: string[];
    /** The first line of the message. */
    message: string;
    /** Complete message, including its body, for the expanded log. */
    fullMessage?: string;
    author: string;
    /** Author time in seconds. */
    timestamp: number;
    refs: HistoryRef[];
}
/** Where `history` continues. It only works with the repository that returned it. */
export type HistoryCursor = {readonly continues: 'history'};
export interface HistoryPage {
    commits: HistoryCommit[];
    /** Pass as `after` to read the next page; `null` when every commit has been read. */
    cursor: HistoryCursor | null;
}
/** Commits read per history page unless asked otherwise. */
export const historyPageSize = 50;
const projectSourceLimit = 16 * 1024 * 1024;
type Metadata = Map<string, Uint8Array | null>;
/** The branch fields of a snapshot. */
export type BranchRefs = Pick<Snapshot, 'branch' | 'head' | 'branches' | 'remoteBranches' | 'originBranches'>;
export type HeadFile = Pick<BranchRefs, 'branch' | 'head'> & {bytes: Uint8Array | null};
export interface Snapshot {
    branch: string | undefined;
    head: string | null;
    branches: string[];
    /** Branches fetched from `origin` that have no local branch of the same name yet. */
    remoteBranches: string[];
    /** Every branch fetched from `origin`, also those with a local branch of the same name. */
    originBranches: string[];
    commits: Commit[];
    changes: FileChange[];
    trackedPaths: string[];
    headChanges: FileChange[];
    scope: string;
    metadata: Metadata;
    /** Size and time fingerprint taken before the read. Compare it with `probe(scope)` to see later changes. */
    probe: string;
    /**
     * How the current branch stands against `refs/remotes/origin/<branch>` as of the last fetch, from local refs only.
     * `unknown` when there is no current branch or no tracking ref yet.
     */
    upstream: UpstreamRelation;
}
export interface UpstreamRelation {
    state: 'same' | 'ahead' | 'behind' | 'diverged' | 'unknown';
    /**
     * Commits on the local branch that the tracking branch lacks, and the reverse. Zero when unknown. Counting reads at
     * most `upstreamWalkLimit` (1000) commits; past that, a side that has commits of its own reports exactly that limit,
     * meaning "this many or more". The state itself comes from the merge base and stays exact.
     */
    ahead: number;
    behind: number;
}
export interface FileDiff {
    binary: boolean;
    patch: string;
    /**
     * Both versions as text, for views that read the content instead of the patch. A missing version is empty.
     * Absent for binary content and above the text limit, except for project.source.json up to 16 MiB.
     */
    text?: {before: string; after: string};
    beforeSize: number;
    afterSize: number;
    tooLarge: boolean;
}
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/u.test(value);
const validBranch = (name: string) => /^[^\s~^:?*[\\]+$/u.test(name) && !name.startsWith('/') && !name.endsWith('/') &&
    !name.endsWith('.lock') && !name.includes('..') && !name.includes('//') && !name.includes('@{');
const textLimit = 1024 * 1024;
const inScope = (path: string, scope: string) => !scope || path === scope || path.startsWith(scope + '/');
// Above this many work-tree files, probes only watch Git metadata. Edits then need a manual refresh.
const probeLimit = 5000;
/** Most commits read to count how far a branch is ahead of or behind its tracking branch. */
export const upstreamWalkLimit = 1000;
const trackingRef = (branchRef: string) => 'refs/remotes/origin/' + branchRef.slice('refs/heads/'.length);
const sameMetadata = (a: Metadata, b: Metadata) => a.size === b.size && [...a].every(([path, bytes]) => sameBytes(bytes, b.get(path) ?? null));

// Roots opened by the host are deliberately the same object as the project when it is at the root.
export const resolveFromRoot = (root: FileSystemDirectoryHandle, directory: FileSystemDirectoryHandle):
Promise<string[] | null> => root === directory ? Promise.resolve([]) : root.resolve(directory);

export async function openRepository(root: FileSystemDirectoryHandle) {
    // Linked worktrees and submodules may point outside the granted directory.
    try {await root.getDirectoryHandle('.git');} catch (error) {
        if (['NotFoundError', 'TypeMismatchError'].includes((error as DOMException).name)) throw new GitPanelError('invalid');
        throw error;
    }
    const fs = createReadOnlyFs(root);
    let tail = Promise.resolve();
    const serial = <T>(operation: () => Promise<T>) => {
        const result = tail.then(operation);
        tail = result.then(() => {}, () => {});
        return result;
    };
    const options = {fs, dir: '/', gitdir: '/.git'};
    let cache = {};
    let pushNeedsFetch = false;
    const statusTrackingRef = async (branch: string, reader = fs) => {
        const remote = await git.getConfig({...options, fs: reader, path: 'branch.' + branch + '.remote'});
        if (remote && remote !== 'origin') return undefined;
        const merge = await git.getConfig({...options, fs: reader, path: 'branch.' + branch + '.merge'});
        if (!merge) return trackingRef('refs/heads/' + branch);
        if (merge.startsWith('refs/heads/') && validBranch(merge.slice('refs/heads/'.length))) return trackingRef(merge);
    };
    const metadata = async (includeConfiguredTracking = false): Promise<Metadata> => {
        const head = await readOptional(fs, '/.git/HEAD');
        if (!head) throw new GitPanelError('invalid');
        const text = new TextDecoder().decode(head).trim();
        const paths = ['/.git/HEAD', '/.git/index', '/.git/packed-refs', '/.git/shallow', '/.git/config'];
        if (text.startsWith('ref: refs/heads/')) {
            const ref = text.slice(5);
            pathParts(ref);
            paths.push('/.git/' + ref, '/.git/' + trackingRef(ref));
            const tracking = includeConfiguredTracking && await statusTrackingRef(ref.slice('refs/heads/'.length));
            if (tracking && tracking !== trackingRef(ref)) paths.push('/.git/' + tracking);
        } else if (!/^[0-9a-f]{40}$/.test(text)) throw new GitPanelError('invalid');
        const result: Metadata = new Map();
        for (const path of paths) {
            if (await readOptional(fs, path + '.lock')) throw new GitPanelError('changed');
            result.set(path, await readOptional(fs, path));
        }
        return result;
    };
    await metadata();

    const fileAt = async (parts: string[]) => {
        let directory = root;
        for (const name of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(name);
        return (await directory.getFileHandle(parts[parts.length - 1])).getFile();
    };
    const optionalFile = async (path: string) => {
        try {return await fileAt(pathParts(path));} catch (error) {
            if (['NotFoundError', 'TypeMismatchError'].includes((error as DOMException).name)) return null;
            throw error;
        }
    };
    const stamp = (file: File | null) => file ? `${file.size}:${file.lastModified}` : '-';
    /**
     * Fingerprints Git metadata and the work tree in `scope` from sizes and modification times, without
     * reading file contents other than HEAD and, when following the configured tracking ref, config.
     * Returns 'locked' while Git holds a lock on that metadata.
     */
    const probe = async (scope = '', includeConfiguredTracking = false): Promise<string> => {
        const parts = pathParts(scope);
        const headFile = await optionalFile('.git/HEAD');
        if (!headFile) return 'locked';
        const head = (await headFile.text()).trim();
        const paths = ['.git/HEAD', '.git/index', '.git/packed-refs', '.git/shallow', '.git/config'];
        if (head.startsWith('ref: refs/heads/')) {
            try {pathParts(head.slice(5));} catch {return 'locked';}
            const ref = head.slice(5);
            paths.push('.git/' + ref, '.git/' + trackingRef(ref));
            const tracking = includeConfiguredTracking &&
                await statusTrackingRef(ref.slice('refs/heads/'.length), createReadOnlyFs(root));
            if (tracking && tracking !== trackingRef(ref)) paths.push('.git/' + tracking);
        }
        const lines: string[] = [];
        for (const path of paths) {
            if (await optionalFile(path + '.lock')) return 'locked';
            lines.push(`${path} ${stamp(await optionalFile(path))}`);
        }
        let start: FileSystemDirectoryHandle | null = root;
        try {for (const name of parts) start = await start.getDirectoryHandle(name);} catch {start = null;}
        const files: string[] = [];
        const visit = async (directory: FileSystemDirectoryHandle, prefix: string): Promise<boolean> => {
            const entries = (directory as FileSystemDirectoryHandle & {values(): AsyncIterable<FileSystemHandle>}).values();
            for await (const entry of entries) {
                const path = prefix + entry.name;
                if (path === '.git') continue;
                if (entry.kind === 'directory') {
                    if (!await visit(entry as FileSystemDirectoryHandle, path + '/')) return false;
                } else {
                    files.push(`${path} ${stamp(await (entry as FileSystemFileHandle).getFile())}`);
                    if (files.length > probeLimit) return false;
                }
            }
            return true;
        };
        const prefix = parts.length ? parts.join('/') + '/' : '';
        const complete = start ? await visit(start, prefix) : true;
        if (complete) lines.push(...files.sort());
        else lines.push('work tree not watched');
        return lines.join('\n');
    };

    const entries = async (ref: string | null, scope: string,
        include: (path: string) => boolean = () => true, rejectSpecial = true): Promise<Map<string, Entry>> => {
        const tree = ref === null ? git.STAGE() : git.TREE({ref});
        const result = await git.walk({
            ...options, cache, trees: [tree],
            map: async (path, [entry]) => {
                if (path !== '.' && !inScope(path, scope) && !scope.startsWith(path + '/')) return null;
                if (!entry || await entry.type() === 'tree' || !include(path)) return;
                const mode = await entry.mode();
                if (rejectSpecial && (mode === 0o160000 || mode === 0o120000)) throw new GitPanelError('unsupported');
                return {path, oid: await entry.oid(), mode};
            }
        }) as {path: string; oid: string; mode: number}[];
        return new Map(result.map(({path, oid, mode}) => [path, {oid, mode}]));
    };
    /**
     * Compares `refs/heads/<branch>` with `refs/remotes/origin/<branch>` from local refs only. Counts by painting
     * commits from both tips in committer-time order until every queued commit is reachable from both, like
     * `git rev-list --left-right --count`, reading at most `upstreamWalkLimit` commits.
     */
    const upstreamRelation = async (branch: string | undefined, head: string | null,
        configuredRef?: string | null, outgoing?: {commits: HistoryCommit[]; complete: boolean}): Promise<UpstreamRelation> => {
        const unknown: UpstreamRelation = {state: 'unknown', ahead: 0, behind: 0};
        const ref = configuredRef === undefined && branch ? trackingRef('refs/heads/' + branch) : configuredRef;
        if (!branch || !head || !ref) return unknown;
        pathParts(ref);
        try {
            const remote = await git.resolveRef({...options, ref});
            if (remote === head) {
                if (outgoing) outgoing.complete = true;
                return {state: 'same', ahead: 0, behind: 0};
            }
            const bases = await git.findMergeBase({...options, cache, oids: [head, remote]}) as string[];
            const hasAhead = !bases.includes(head), hasBehind = !bases.includes(remote);
            const local = 1, tracking = 2, both = 3;
            const flags = new Map<string, number>([[head, local], [remote, tracking]]);
            const time = async (oid: string) => (await git.readCommit({...options, cache, oid})).commit;
            const queue: {oid: string; time: number; parents: string[]}[] = [];
            const enqueue = async (oid: string) => {
                const commit = await time(oid);
                queue.push({oid, time: commit.committer.timestamp, parents: commit.parent});
            };
            await enqueue(head); await enqueue(remote);
            let read = 2;
            let complete = true;
            while (queue.some(item => flags.get(item.oid) !== both)) {
                if (read >= upstreamWalkLimit) {complete = false; break;}
                queue.sort((a, b) => b.time - a.time);
                const item = queue.shift()!;
                const flag = flags.get(item.oid)!;
                for (const parent of item.parents) {
                    const previous = flags.get(parent) ?? 0;
                    if ((previous | flag) === previous) continue;
                    flags.set(parent, previous | flag);
                    if (!queue.some(entry => entry.oid === parent)) {await enqueue(parent); read++;}
                }
            }
            let ahead = 0, behind = 0;
            for (const flag of flags.values()) {
                if (flag === local) ahead++;
                else if (flag === tracking) behind++;
            }
            if (!complete) {
                ahead = hasAhead ? upstreamWalkLimit : 0;
                behind = hasBehind ? upstreamWalkLimit : 0;
            }
            if (outgoing) {
                outgoing.complete = complete;
                // Only a completed reachability walk can classify every local-only commit safely.
                if (complete) for (const [oid, flag] of flags) if (flag === local) {
                    const commit = await time(oid);
                    outgoing.commits.push({oid, parents: commit.parent, message: commit.message.split('\n')[0],
                        fullMessage: commit.message, author: commit.author.name, timestamp: commit.author.timestamp, refs: []});
                }
            }
            return {state: hasAhead && hasBehind ? 'diverged' : hasAhead ? 'ahead' : hasBehind ? 'behind' : 'same',
                ahead: hasAhead ? Math.max(ahead, 1) : 0, behind: hasBehind ? Math.max(behind, 1) : 0};
        } catch (error) {
            // No tracking ref yet, or history missing from a shallow clone.
            if (errorCode(error) === 'NotFoundError') return unknown;
            throw error;
        }
    };
    const assertSnapshot = async (snapshot: Snapshot) => {
        if (!sameMetadata(snapshot.metadata, await metadata())) throw new GitPanelError('changed');
    };
    const readHead = async (): Promise<Pick<BranchRefs, 'branch' | 'head'>> => {
        let head: string | null;
        try {head = await git.resolveRef({...options, ref: 'HEAD'});} catch (error) {
            if (errorCode(error) !== 'NotFoundError') throw error;
            head = null;
        }
        const branch = await git.currentBranch(options);
        return {branch: branch || undefined, head};
    };
    const readRefs = async (): Promise<BranchRefs> => {
        const {branch, head} = await readHead();
        const branches = await git.listBranches(options);
        const originBranches = (await git.listBranches({...options, remote: 'origin'})).filter(name => name !== 'HEAD').sort();
        return {branch, head, branches, remoteBranches: originBranches.filter(name => !branches.includes(name)), originBranches};
    };
    const mergePlanBranches = async (current: string): Promise<MergePlanBranch[]> => {
        const local = await git.listBranches(options);
        const remote = await git.listBranches({...options, remote: 'origin'});
        return [
            ...local.filter(name => name !== current).map(name => ({
                name, ref: 'refs/heads/' + name
            })),
            ...remote.filter(name => name !== 'HEAD').map(name => ({
                name: 'origin/' + name, ref: 'refs/remotes/origin/' + name
            }))
        ];
    };

    const planMerge = async (folder: string, expected: {branch: string; head: string}, from: string) => {
        const scope = projectScope(folder);
        fs.clearReads();
        const before = await readHead();
        if (before.branch !== expected.branch || before.head !== expected.head) throw new GitPanelError('changed');
        const incomingBranch = (await mergePlanBranches(before.branch)).find(branch => branch.ref === from);
        if (!incomingBranch) throw new GitPanelError('changed');
        const incoming = await git.resolveRef({...options, ref: incomingBranch.ref});
        const mergeCache = {};
        const bases = await git.findMergeBase({...options, cache: mergeCache, oids: [expected.head, incoming]});
        if (!bases.length) throw new GitPanelError('mergePlanNoBase');
        if (bases.length > 1) throw new GitPanelError('mergePlanMultipleBases');
        const [base] = bases;
        const prefix = scope ? scope + '/' : '';
        const trees = await Promise.all([base, expected.head, incoming].map(oid => entries(oid, '', undefined, false)));
        const paths = new Set(trees.flatMap(tree => [...tree.keys()]));
        if (paths.size > 20_000) throw new GitPanelError('large');
        const blobs = new Map<string, Uint8Array<ArrayBuffer>>();
        let size = 0;
        const read = async (entry: Entry | undefined) => {
            if (!entry) return null;
            if (entry.mode !== 0o100644) throw new GitPanelError('unsupported');
            const prior = blobs.get(entry.oid);
            if (prior) return prior;
            const {blob} = await git.readBlob({...options, cache: mergeCache, oid: entry.oid});
            size += blob.byteLength;
            if (size > 100 * 1024 * 1024) throw new GitPanelError('large');
            const bytes = Uint8Array.from(blob);
            blobs.set(entry.oid, bytes);
            return bytes;
        };
        const versions = new Map<string, FileVersions>();
        for (const path of paths) {
            const inProject = path.startsWith(prefix);
            const relative = inProject ? path.slice(prefix.length) : path;
            projectScope(relative);
            if (!inProject && trees[0].get(path)?.oid === trees[2].get(path)?.oid &&
                trees[0].get(path)?.mode === trees[2].get(path)?.mode) continue;
            // A reserved key prefixes repository-relative paths outside the project. Player snapshots omit these files.
            versions.set(inProject ? relative : mergeRepositoryFilePrefix + relative, {
                base: await read(trees[0].get(path)),
                current: await read(trees[1].get(path)),
                incoming: await read(trees[2].get(path))
            });
        }
        const plan = await createMergePlan(scope, {
            base,
            current: {name: expected.branch, ref: 'refs/heads/' + expected.branch, oid: expected.head},
            incoming: {...incomingBranch, oid: incoming}
        }, versions, true);
        await fs.checkReads();
        fs.clearReads();
        const after = await readHead();
        if (after.branch !== before.branch || after.head !== before.head ||
            await git.resolveRef({...options, ref: incomingBranch.ref}) !== incoming) throw new GitPanelError('changed');
        return plan;
    };
    const readHeadFile = async (path: string, limit: number): Promise<HeadFile> => {
        const parts = pathParts(path);
        const name = parts.pop();
        if (!name || [name, ...parts].includes('.git')) throw new GitPanelError('unsupported');
        fs.clearReads();
        const {head, branch} = await readHead();
        let bytes: Uint8Array | null = null;
        if (head) {
            let oid = head;
            for (const part of parts) {
                const {tree} = await git.readTree({...options, cache, oid});
                const entry = tree.find(item => item.path === part);
                oid = entry?.type === 'tree' ? entry.oid : '';
                if (!oid) break;
            }
            if (oid) {
                const {tree} = await git.readTree({...options, cache, oid});
                const entry = tree.find(item => item.path === name);
                if (entry && entry.type !== 'tree') {
                    if (entry.mode !== '100644' && entry.mode !== '100755') throw new GitPanelError('unsupported');
                    bytes = (await git.readBlob({...options, cache, oid: entry.oid})).blob;
                    if (bytes.byteLength > limit) throw new GitPanelError('large');
                }
            }
        }
        fs.clearReads();
        const current = await readHead();
        if (current.head !== head || current.branch !== branch) throw new GitPanelError('changed');
        return {head, branch, bytes};
    };
    const readRestorePlan = async (oid: string, folder: string) => {
        fs.clearReads();
        const before = await readHead();
        const plan = await planProjectRestore({...options, cache}, oid, folder);
        const after = await readHead();
        if (before.head !== plan.head || before.branch !== plan.branch ||
            after.head !== plan.head || after.branch !== plan.branch) throw new GitPanelError('changed');
        await fs.checkReads();
        return plan;
    };
    const readProjectVersion = async (oid: string, folder: string) => {
        const scope = projectScope(folder);
        if (!isSha(oid)) throw new GitPanelError('invalid');
        fs.clearReads();
        await git.readCommit({...options, cache, oid});
        const prefix = scope ? scope + '/' : '';
        const tracked = await entries(oid, scope, path => path.startsWith(prefix) &&
            projectVersionFile(path.slice(prefix.length)));
        if (!tracked.has(prefix + 'project.source.json')) throw new GitPanelError('versionMissing');
        const files = new Map<string, Uint8Array<ArrayBuffer>>();
        let total = 0;
        for (const [path, entry] of tracked) {
            const relative = path.slice(prefix.length);
            const {blob} = await git.readBlob({...options, cache, oid: entry.oid});
            total += blob.byteLength;
            if (total > 100 * 1024 * 1024 || files.size >= 20_000) throw new GitPanelError('large');
            files.set(relative, Uint8Array.from(blob));
        }
        await fs.checkReads();
        return files;
    };
    /** Verifies the saved sb3-toolchain inputs, including files hidden by .gitignore. */
    const projectCheckoutFingerprint = async (folder: string, expected: Pick<BranchRefs, 'branch' | 'head'>) => {
        const scope = projectScope(folder);
        if (!expected.head) return null;
        fs.clearReads();
        const before = await metadata();
        const head = await readHead();
        if (head.head !== expected.head || head.branch !== expected.branch) return null;

        const prefix = scope ? scope + '/' : '';
        const inputs = [...projectSourceFiles, 'block-palette.json'];
        const tracked = await entries(head.head, scope, path => path.startsWith(prefix) &&
            (inputs.includes(path.slice(prefix.length)) || projectDirectories.some(dir => path.startsWith(prefix + dir + '/'))));
        const names = new Set(await fs.promises.readdir('/' + scope));
        const paths = inputs.filter(name => names.has(name));
        if (!paths.includes('project.source.json')) return null;
        for (const dir of projectDirectories.filter(name => names.has(name))) {
            const fileNames = await fs.promises.readdir('/' + prefix + dir);
            paths.push(...fileNames.map(name => dir + '/' + name));
        }
        if (paths.length !== tracked.size || paths.length > 20_000) return null;

        let total = 0;
        const fingerprint = [];
        for (const path of paths.sort()) {
            const absolute = '/' + prefix + path;
            const entry = tracked.get(prefix + path);
            if (!entry) return null;
            const stat = await fs.promises.stat(absolute);
            total += stat.size;
            if (!stat.isFile() || total > 100 * 1024 * 1024) return null;
            const bytes = await fs.promises.readFile(absolute) as Uint8Array;
            if ((await git.hashBlob({object: bytes})).oid !== entry.oid) return null;
            fingerprint.push([path, stat.size, stat.mtimeMs]);
        }
        if (!sameMetadata(before, await metadata())) return null;
        await fs.checkReads();
        return JSON.stringify(fingerprint);
    };
    const commitMergeRelation = async (oid: string, head: string, signal: AbortSignal) => {
        signal.throwIfAborted();
        const mergeCache = {};
        const readParents = async (tip: string) => {
            signal.throwIfAborted();
            try {return (await git.readCommit({...options, cache: mergeCache, oid: tip})).commit.parent;}
            catch (error) {if (errorCode(error) === 'NotFoundError') return null; throw error;}
        };
        if (head === oid && !await readParents(oid)) return 'unknown' as const;
        const states = await classifyCommitPublication([oid], [head], readParents);
        if (states[oid] === 'pushed') return head === oid ? 'exact' as const : 'included' as const;
        return states[oid] === 'unpushed' ? 'missing' as const : 'unknown' as const;
    };
    const read = async (scope = '', filepaths?: string[]): Promise<Snapshot> => {
        scope = pathParts(scope).join('/');
        fs.clearReads();
        cache = {};
        // Taken first, so a change during the read differs from the stored value and triggers another read.
        const fingerprint = await probe(scope);
        const before = await metadata();
        const {branch, head, branches, remoteBranches, originBranches} = await readRefs();
        const commits = head ? (await git.log({...options, cache, ref: head, depth: 50})).map(({oid, commit}) => ({
            oid, message: commit.message, author: commit.author.name, timestamp: commit.author.timestamp
        })) : [];
        const upstream = await upstreamRelation(branch || undefined, head);
        const {changes, committed} = await readChanges(scope, head, filepaths);
        const headChanges = head ? await commitChanges(head, scope, committed) : [];
        if (!sameMetadata(before, await metadata())) throw new GitPanelError('changed');
        await fs.checkReads();
        return {branch, head, branches, remoteBranches, originBranches, commits, changes, trackedPaths: [...committed.keys()], headChanges,
            scope, metadata: before, probe: fingerprint,
            upstream};
    };
    const readChanges = async (scope: string, head: string | null, filepaths?: string[]) => {
        const matrix = await git.statusMatrix({...options, cache, refresh: false,
            filepaths: filepaths ?? [scope || '.'], ignored: Boolean(filepaths)});
        const staged = await entries(null, scope);
        const committed = await entries(head || emptyTree, scope);
        const changes: FileChange[] = [];
        for (const [path, headState, workState, stageState] of matrix) {
            const previous = committed.get(path);
            const next = staged.get(path);
            if (headState !== stageState || previous?.mode !== next?.mode) {
                changes.push({path, group: 'staged', before: previous?.oid ?? null, after: next?.oid ?? null,
                    worktree: false, oldMode: previous?.mode ?? null, newMode: next?.mode ?? null});
            }
            if (workState !== stageState) {
                const bytes = workState ? await fs.promises.readFile('/' + path) as Uint8Array : null;
                const oid = bytes ? (await git.hashBlob({object: bytes})).oid : null;
                changes.push({path, group: !next && bytes ? 'untracked' : 'unstaged',
                    before: next?.oid ?? null, after: oid, worktree: true,
                    oldMode: next?.mode ?? null, newMode: bytes ? (next?.mode ?? 0o100644) : null});
            }
        }
        return {changes, committed};
    };
    const readFileStatus = async (scope: string, fingerprint: string, includeUpstream: boolean) => {
        fs.clearReads();
        cache = {};
        const before = await metadata(true);
        const {branch, head} = await readHead();
        const {changes, committed} = await readChanges(scope, head);
        const remote = includeUpstream ? await git.getConfig({...options, path: 'remote.origin.url'}) : undefined;
        let upstream = new Map<string, Entry>();
        let pushed: string | undefined;
        let upstreamBranch: string | undefined;
        if (remote && branch && !pushNeedsFetch) {
            const tracking = await statusTrackingRef(branch);
            if (tracking) {
                try {
                    const oid = await git.resolveRef({...options, ref: tracking});
                    upstream = oid === head ? committed : await entries(oid, scope);
                    pushed = oid;
                    upstreamBranch = tracking.slice('refs/remotes/origin/'.length);
                } catch {
                    // The tracking ref or some of its objects are not available locally.
                }
            }
        }
        if (!sameMetadata(before, await metadata(true))) throw new GitPanelError('changed');
        await fs.checkReads();
        if (fingerprint !== await probe(scope, true)) throw new GitPanelError('changed');
        return {changes, committed, upstream, branch, upstreamBranch, pushed, remote};
    };
    interface HistoryNode {commit: HistoryCommit; time: number; children: number; expanded: boolean}
    interface HistoryWalk {nodes: Map<string, HistoryNode>; pending: Set<HistoryNode>; frontier: Set<HistoryNode>}
    const walks = new WeakMap<HistoryCursor, HistoryWalk>();
    /**
     * Reads commits reachable from the local branches, `origin/*` and HEAD, newest committer time first, like
     * `git log --all --date-order` limited to those refs. A commit is listed only after every child read so far, and
     * only once no commit still to be read is newer, keeping a page's worth read ahead, so a child stays above its
     * parents unless committer times run backwards by more than that.
     */
    const history = async ({limit = historyPageSize, after}: {limit?: number; after?: HistoryCursor | null} = {}): Promise<HistoryPage> => {
        fs.clearReads();
        if (!(limit >= 1)) limit = historyPageSize;
        let walk = after ? walks.get(after) : undefined;
        // Each cursor continues once; the walk it names moves on.
        if (after && !walk) throw new GitPanelError('changed');
        if (after) walks.delete(after);
        const readNode = async (oid: string): Promise<HistoryNode | null> => {
            try {
                const {commit} = await git.readCommit({...options, cache, oid});
                return {commit: {oid, parents: commit.parent, message: commit.message.split('\n')[0], fullMessage: commit.message, author: commit.author.name,
                    timestamp: commit.author.timestamp, refs: []}, time: commit.committer.timestamp, children: 0, expanded: false};
            } catch (error) {
                // A shallow clone stops before the parents it does not have.
                if (errorCode(error) === 'NotFoundError') return null;
                throw error;
            }
        };
        if (!walk) {
            walk = {nodes: new Map(), pending: new Set(), frontier: new Set()};
            const tips: {ref: string; label: HistoryRef}[] = [];
            const branch = await git.currentBranch(options);
            for (const name of (await git.listBranches(options)).sort()) {
                tips.push({ref: `refs/heads/${name}`, label: {kind: 'branch', name, current: name === branch}});
            }
            for (const name of (await git.listBranches({...options, remote: 'origin'})).sort()) {
                if (name !== 'HEAD') tips.push({ref: `refs/remotes/origin/${name}`, label: {kind: 'remote', name: `origin/${name}`, current: false}});
            }
            if (!branch) tips.push({ref: 'HEAD', label: {kind: 'head', name: 'HEAD', current: true}});
            for (const {ref, label} of tips) {
                let oid: string;
                try {oid = await git.resolveRef({...options, ref});} catch (error) {
                    if (errorCode(error) === 'NotFoundError') continue;
                    throw error;
                }
                let node = walk.nodes.get(oid);
                if (!node) {
                    const read = await readNode(oid);
                    if (!read) continue;
                    node = read;
                    walk.nodes.set(oid, node);
                    walk.pending.add(node);
                    walk.frontier.add(node);
                }
                node.commit.refs.push(label);
            }
        }
        const {nodes, pending, frontier} = walk;
        const expand = async (node: HistoryNode) => {
            frontier.delete(node);
            node.expanded = true;
            for (const parent of new Set(node.commit.parents)) {
                let next = nodes.get(parent);
                if (!next) {
                    const read = await readNode(parent);
                    if (!read) continue;
                    next = read;
                    nodes.set(parent, next);
                    pending.add(next);
                    frontier.add(next);
                }
                if (pending.has(node) && pending.has(next)) next.children++;
            }
        };
        const newer = (a: HistoryNode, b: HistoryNode) => a.time !== b.time ? a.time > b.time : a.commit.oid > b.commit.oid;
        const pick = (items: Iterable<HistoryNode>, accept: (node: HistoryNode) => boolean) => {
            let best: HistoryNode | null = null;
            for (const node of items) if (accept(node) && (!best || newer(node, best))) best = node;
            return best;
        };
        const commits: HistoryCommit[] = [];
        while (commits.length < limit) {
            let ready = pick(pending, node => node.children === 0);
            let latest = pick(frontier, () => true);
            // Read on while something unread may be newer than the next commit, keeping a page read ahead.
            while (latest && (!ready || !ready.expanded || latest.time >= ready.time || pending.size < limit * 2)) {
                await expand(latest);
                ready = pick(pending, node => node.children === 0);
                latest = pick(frontier, () => true);
            }
            if (!ready) break;
            pending.delete(ready);
            for (const parent of new Set(ready.commit.parents)) {
                const node = nodes.get(parent);
                if (node && pending.has(node) && ready.expanded) node.children--;
            }
            commits.push(ready.commit);
        }
        await fs.checkReads();
        if (!pending.size) return {commits, cursor: null};
        const cursor: HistoryCursor = Object.freeze({continues: 'history' as const});
        walks.set(cursor, walk);
        return {commits, cursor};
    };
    const commitChanges = async (oid: string, scope: string, after: Map<string, Entry>): Promise<FileChange[]> => {
        const {commit} = await git.readCommit({...options, cache, oid});
        let before: Map<string, Entry>;
        try {
            before = await entries(commit.parent[0] || emptyTree, scope);
        } catch (error) {
            // The first parent can be absent in a shallow repository.
            if (errorCode(error) === 'NotFoundError') return [];
            throw error;
        }
        const result: FileChange[] = [];
        for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
            const a = before.get(path), b = after.get(path);
            if (a?.oid !== b?.oid || a?.mode !== b?.mode) result.push({
                path, group: 'commit', before: a?.oid ?? null, after: b?.oid ?? null,
                oldMode: a?.mode ?? null, newMode: b?.mode ?? null, worktree: false, commit: oid
            });
        }
        return result;
    };
    const historyChanges = async (snapshot: Snapshot, oid: string): Promise<FileChange[]> => {
        fs.clearReads();
        await assertSnapshot(snapshot);
        const result = await commitChanges(oid, snapshot.scope, await entries(oid, snapshot.scope));
        await assertSnapshot(snapshot);
        await fs.checkReads();
        return result;
    };
    const readDiff = async (snapshot: Snapshot, change: FileChange, draft?: Uint8Array | null): Promise<FileDiff> => {
        fs.clearReads();
        await assertSnapshot(snapshot);
        pathParts(change.path);
        const before = change.before ? (await git.readBlob({...options, cache, oid: change.before})).blob : new Uint8Array();
        let after: Uint8Array = new Uint8Array();
        if (draft !== undefined) {
            after = draft ?? after;
        } else if (change.after) {
            if (change.worktree) {
                const bytes = await readOptional(fs, '/' + change.path);
                if (!bytes || (await git.hashBlob({object: bytes})).oid !== change.after) throw new GitPanelError('changed');
                after = bytes;
            } else after = (await git.readBlob({...options, cache, oid: change.after})).blob;
        } else if (change.worktree && await readOptional(fs, '/' + change.path)) throw new GitPanelError('changed');
        await assertSnapshot(snapshot);
        await fs.checkReads();
        const size = Math.max(before.byteLength, after.byteLength);
        const tooLarge = size > textLimit;
        const binary = before.includes(0) || after.includes(0);
        const base = {beforeSize: before.byteLength, afterSize: after.byteLength, binary, tooLarge};
        // Project sources are compared as blocks, which stays usable well past the text diff limit.
        const sourceLimit = change.path.split('/').pop() === 'project.source.json' ? 16 * 1024 * 1024 : textLimit;
        if (binary || size > sourceLimit) return {...base, patch: ''};
        const decoder = new TextDecoder('utf-8', {fatal: true});
        let oldText: string, newText: string;
        try {oldText = decoder.decode(before); newText = decoder.decode(after);} catch {
            return {...base, binary: true, patch: ''};
        }
        if ((change.worktree || draft !== undefined) && await git.getConfig({...options, path: 'core.autocrlf'}) === 'true') {
            newText = newText.replace(/\r\n/g, '\n');
        }
        const text = {before: oldText, after: newText};
        if (tooLarge) return {...base, patch: '', text};
        // The path is rendered separately, so newline characters cannot alter patch headers.
        const patch = createTwoFilesPatch(change.before ? 'a/file' : '/dev/null', change.after ? 'b/file' : '/dev/null',
            oldText, newText, undefined, undefined, {context: 3, timeout: 1000});
        return patch === undefined ? {...base, tooLarge: true, patch: '', text} :
            {...base, patch: 'diff --git a/file b/file\n' + patch.replace(/^=+\n/, ''), text};
    };
    const readUnsavedDiff = async (snapshot: Snapshot, path: string, draft: Uint8Array | null) => {
        const parts = pathParts(path);
        if (!parts.length || parts.join('/') !== path || parts.some(part => part.toLowerCase() === '.git') ||
            !inScope(path, snapshot.scope)) throw new GitPanelError('invalid');
        fs.clearReads();
        await assertSnapshot(snapshot);
        const entry = snapshot.head ? (await entries(snapshot.head, path)).get(path) : undefined;
        const change: FileChange = {path, group: entry ? 'unstaged' : 'untracked', before: entry?.oid ?? null,
            after: draft === null ? null : (await git.hashBlob({object: draft})).oid, worktree: false,
            oldMode: entry?.mode ?? null, newMode: draft === null ? null : entry?.mode ?? 0o100644};
        return {change, diff: await readDiff(snapshot, change, draft)};
    };
    const sourceOf = async (snapshot: Snapshot, change: FileChange, version: ProjectVersion): Promise<Source | null> => {
        if (change[version] === null) return null;
        if (change.fromHead && version === 'before') return snapshot.head ? {kind: 'tree', ref: snapshot.head} : null;
        switch (change.group) {
        case 'staged': return version === 'after' ? {kind: 'index'} : snapshot.head ? {kind: 'tree', ref: snapshot.head} : null;
        case 'unstaged': return version === 'after' ? {kind: 'worktree'} : {kind: 'index'};
        case 'untracked': return version === 'after' ? {kind: 'worktree'} : null;
        case 'commit': {
            if (!change.commit) return null;
            if (version === 'after') return {kind: 'tree', ref: change.commit};
            const parent = (await git.readCommit({...options, cache, oid: change.commit})).commit.parent[0];
            return parent ? {kind: 'tree', ref: parent} : null;
        }
        }
    };
    /** Reads one regular file of one version, or `null` when it is missing or larger than the limit. */
    const readVersion = async (source: Source, path: string, limit: number): Promise<Uint8Array | null> => {
        if (source.kind === 'worktree') {
            const stat = await fs.promises.stat('/' + path).catch(() => null);
            if (!stat?.isFile() || stat.size > limit) return null;
            const bytes = await readOptional(fs, '/' + path);
            return bytes && bytes.byteLength <= limit ? bytes : null;
        }
        const entry = (await entries(source.kind === 'tree' ? source.ref : null, path)).get(path);
        if (!entry || (entry.mode !== 0o100644 && entry.mode !== 0o100755)) return null;
        const {blob} = await git.readBlob({...options, cache, oid: entry.oid});
        return blob.byteLength <= limit ? blob : null;
    };
    const comparisonSource = async (snapshot: Snapshot, comparison: ProjectComparison, version: ProjectVersion): Promise<Source | null> => {
        if (comparison.kind === 'worktree') return version === 'after' ? {kind: 'worktree'} : snapshot.head ? {kind: 'tree', ref: snapshot.head} : null;
        if (version === 'after') return {kind: 'tree', ref: comparison.commit};
        const parent = (await git.readCommit({...options, cache, oid: comparison.commit})).commit.parent[0];
        return parent ? {kind: 'tree', ref: parent} : null;
    };
    const readAsset = (snapshot: Snapshot, change: FileChange, version: ProjectVersion, md5ext: string, signal: AbortSignal) =>
        readFolderAsset(snapshot, pathParts(change.path).slice(0, -1), () => sourceOf(snapshot, change, version), md5ext, signal);
    const readFolderAsset = async (snapshot: Snapshot, folder: string[], resolve: () => Promise<Source | null>, md5ext: string,
        signal: AbortSignal) => {
        if (signal.aborted) return null;
        fs.clearReads();
        await assertSnapshot(snapshot);
        const source = await resolve();
        if (!source) return null;
        const settings = await readVersion(source, [...folder, 'sb3-source.json'].join('/'), folderSettingsLimit);
        const directory = assetsDirectoryParts(settings && new TextDecoder().decode(settings));
        if (!directory || signal.aborted) return null;
        const bytes = await readVersion(source, [...folder, ...directory, md5ext].join('/'), assetLimit);
        await fs.checkReads();
        return bytes && !signal.aborted ? new Blob([bytes as Uint8Array<ArrayBuffer>]) : null;
    };
    /** Reads the project file and the assets directory of both versions of a project folder. */
    const readProject = async (snapshot: Snapshot, folder: string, comparison: ProjectComparison) => {
        fs.clearReads();
        await assertSnapshot(snapshot);
        const parts = pathParts(folder);
        const read = async (version: ProjectVersion) => {
            const source = await comparisonSource(snapshot, comparison, version);
            if (!source) return {source: null, assetsDirectory: 'assets'};
            const bytes = await readVersion(source, [...parts, 'project.source.json'].join('/'), projectSourceLimit);
            const settings = await readVersion(source, [...parts, 'sb3-source.json'].join('/'), folderSettingsLimit);
            const directory = assetsDirectoryParts(settings && new TextDecoder().decode(settings));
            let text: string | null = null;
            if (bytes) {
                try {text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);} catch {
                    throw new GitPanelError('unsupported');
                }
            }
            return {source: text, assetsDirectory: directory ? directory.join('/') : 'assets'};
        };
        const before = await read('before'), after = await read('after');
        await assertSnapshot(snapshot);
        await fs.checkReads();
        return {before: before.source, after: after.source, assetsDirectory: {before: before.assetsDirectory, after: after.assetsDirectory}};
    };
    /**
     * The files that record only the selected rows of a project folder, with `others` from the working tree. The
     * project file and `sb3-source.json` are built for the commit; the assets and extension files follow the rows.
     * `validate` throws for a version that cannot be opened. It is not asked when the last commit already is one.
     */
    const selectProjectElements = async (snapshot: Snapshot, folder: string, list: ProjectChangeList, keys: ReadonlySet<string>,
        others: readonly string[], validate?: (files: Map<string, Uint8Array<ArrayBuffer>>) => void): Promise<CommitFile[]> => {
        const scope = projectScope(folder);
        const {before, after, assetsDirectory} = await readProject(snapshot, folder, {kind: 'worktree'});
        if (before === null || after === null || !snapshot.head) throw new GitPanelError('changed');
        const partial = composeProject(before, after, list, keys);
        if (partial.problems.length) throw new GitPanelError('partialInvalid');
        const prefix = scope ? scope + '/' : '';
        const encode = (text: string) => new TextEncoder().encode(text);
        const work = async (path: string) => {
            try {return Uint8Array.from(await fs.promises.readFile('/' + path) as Uint8Array);}
            catch (error) {
                if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') return null;
                throw error;
            }
        };
        const files = new Map<string, CommitFile>();
        const add = async (path: string, content?: Uint8Array | null) => {
            const bytes = await work(path);
            const oid = bytes && (await git.hashBlob({object: bytes})).oid;
            files.set(path, content === undefined ? {path, oid} : {path, oid, content});
        };
        const pending = new Map(snapshot.changes.map(change => [change.path, change]));
        for (const path of others) await add(path);
        await add(prefix + 'project.source.json', encode(partial.text));
        // The rows were chosen from this version of the project file.
        if (files.get(prefix + 'project.source.json')!.oid !== pending.get(prefix + 'project.source.json')?.after) throw new GitPanelError('changed');

        const tracked = await entries(snapshot.head, scope);
        const directory = assetsDirectory.after;
        for (const name of partial.assets) {
            const path = `${prefix}${directory}/${name}`;
            if (!tracked.has(path)) await add(path);
        }
        for (const name of partial.baseAssets) {
            const path = `${prefix}${assetsDirectory.before}/${name}`;
            if (!partial.assets.has(name) && tracked.has(path)) await add(path, null);
        }
        const manifestPath = prefix + 'sb3-source.json';
        const manifestEntry = tracked.get(manifestPath);
        const manifest = await work(manifestPath);
        if (manifestEntry && manifest) {
            const {blob} = await git.readBlob({...options, cache, oid: manifestEntry.oid});
            const text = new TextDecoder().decode(blob);
            const project = parseSourceProject(after);
            const composed = composeManifest(text, new TextDecoder().decode(manifest), partial.assets,
                new Set([...partial.baseAssets, ...projectAssetNames(project)]));
            if (composed !== text) await add(manifestPath, encode(composed));
        }
        if (partial.extensions) for (const path of pending.keys()) {
            if (path === prefix + 'embedded-extensions.json' || path.startsWith(prefix + 'extensions/')) await add(path);
        }
        if (validate) {
            const version = async () => {
                const result = new Map<string, Uint8Array<ArrayBuffer>>();
                for (const [path, entry] of tracked) {
                    if (path.startsWith(prefix) && projectVersionFile(path.slice(prefix.length))) {
                        result.set(path.slice(prefix.length), Uint8Array.from((await git.readBlob({...options, cache, oid: entry.oid})).blob));
                    }
                }
                return result;
            };
            const recorded = await version();
            let valid = true;
            try {validate(new Map(recorded));} catch {valid = false;}
            for (const {path, content} of files.values()) {
                const relative = path.slice(prefix.length);
                if (!path.startsWith(prefix) || !projectVersionFile(relative)) continue;
                const bytes = content === undefined ? await work(path) : content;
                if (bytes) recorded.set(relative, Uint8Array.from(bytes));
                else recorded.delete(relative);
            }
            if (valid) try {validate(recorded);} catch {throw new GitPanelError('partialInvalid');}
        }
        await assertSnapshot(snapshot);
        await fs.checkReads();
        return [...files.values()];
    };
    const hasCommit = async (oid: string) => {
        try {
            await git.readCommit({...options, cache, oid});
            return true;
        } catch {
            return false;
        }
    };
    type TreeChange = {path: string; before: Entry | null; after: Entry | null};
    /** Lists the paths that differ between two trees, skipping subtrees with the same object. */
    const treeChanges = async (before: string, after: string): Promise<TreeChange[]> => {
        const file = async (entry: git.WalkerEntry | null) => entry && await entry.type() !== 'tree' ?
            {oid: await entry.oid(), mode: await entry.mode()} : null;
        const changes = await git.walk({...options, cache, trees: [git.TREE({ref: before}), git.TREE({ref: after})],
            map: async (path, [a, b]) => {
                if (path === '.') return;
                if (a && b && await a.oid() === await b.oid() && await a.mode() === await b.mode()) return null;
                const change = {path, before: await file(a), after: await file(b)};
                // A tree on either side is walked on; a file on the other side is a change of its own.
                return change.before || change.after ? change : undefined;
            }}) as TreeChange[];
        return changes.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
    };
    const readBlobText = async (entry: Entry | null) => {
        if (!entry) return '{"targets":[]}\n';
        if (entry.mode !== 0o100644 && entry.mode !== 0o100755) throw new GitPanelError('unsupported');
        const {blob} = await git.readBlob({...options, cache, oid: entry.oid});
        if (blob.byteLength > projectSourceLimit) throw new GitPanelError('large');
        return new TextDecoder('utf-8', {fatal: true}).decode(blob);
    };
    const readTreeAsset = async (ref: string, folder: string[], md5ext: string, signal: AbortSignal) => {
        if (signal.aborted) return null;
        const source: Source = {kind: 'tree', ref};
        const settings = await readVersion(source, [...folder, 'sb3-source.json'].join('/'), folderSettingsLimit);
        const directory = assetsDirectoryParts(settings && new TextDecoder().decode(settings));
        if (!directory || signal.aborted) return null;
        const bytes = await readVersion(source, [...folder, ...directory, md5ext].join('/'), assetLimit);
        return bytes && !signal.aborted ? new Blob([bytes as Uint8Array<ArrayBuffer>]) : null;
    };
    const pullRequestAssets = (versions: Record<ProjectVersion, {ref: string; path: string} | null>): ProjectAssetLoader =>
        ({version, md5ext, signal}) => {
            const location = versions[version];
            if (!location || !isAssetName(md5ext) || signal.aborted) return Promise.resolve(null);
            return serial(() => readTreeAsset(location.ref, pathParts(location.path).slice(0, -1), md5ext, signal)).catch(() => null);
        };
    /** Compares a fetched pull request head with its merge base, from local Git objects only. */
    const readPullRequest = async (head: string, base: PullRequestBase): Promise<PullRequestFiles> => {
        if (!isSha(head) || !await hasCommit(head)) throw new GitPanelError('pullRequestNotFound');
        let sha: string | undefined;
        if (isSha(base.sha) && await hasCommit(base.sha)) sha = base.sha;
        else if (base.branch !== undefined && validBranch(base.branch)) {
            try {
                sha = await git.resolveRef({...options, ref: 'refs/remotes/origin/' + base.branch});
            } catch {
                // Reported below.
            }
        }
        if (!sha || !await hasCommit(sha)) throw new GitPanelError('baseMissing');
        const [mergeBase = null] = await git.findMergeBase({...options, cache, oids: [sha, head]}) as string[];
        const changes = await treeChanges(mergeBase ?? emptyTree, head);
        // Pair a removed and an added file with the same content as a rename, like GitHub's exact renames.
        const added = new Map<string, TreeChange[]>();
        for (const change of changes) if (!change.before && change.after) added.set(change.after.oid, [...added.get(change.after.oid) ?? [], change]);
        const renamed = new Map<TreeChange, TreeChange>();
        for (const change of changes) {
            const candidates = change.before && !change.after ? added.get(change.before.oid) : undefined;
            const target = candidates?.find(candidate => !renamed.has(candidate));
            if (target) renamed.set(target, change);
        }
        const removedByRename = new Set(renamed.values());
        const files: ProjectSourceReviewFile[] = [];
        for (const change of changes) {
            if (removedByRename.has(change)) continue;
            const from = renamed.get(change);
            const before = from?.before ?? change.before;
            const previousPath = from?.path;
            const status = !before ? 'added' : !change.after ? 'removed' : 'updated';
            if (change.path.split('/').pop() !== 'project.source.json') {
                files.push({path: change.path, previousPath, status});
                continue;
            }
            try {
                const patch = createProjectSourceDiff(await readBlobText(before), await readBlobText(change.after));
                const loadAsset = pullRequestAssets({
                    before: before && mergeBase ? {ref: mergeBase, path: previousPath ?? change.path} : null,
                    after: change.after ? {ref: head, path: change.path} : null
                });
                files.push({path: change.path, previousPath, patch, loadAsset});
            } catch {
                files.push({path: change.path, previousPath, status, unavailable: true});
            }
        }
        return {base: {ref: base.branch ?? null, sha}, head, mergeBase, files};
    };
    // Walk the same two revisions used by the diff, excluding every commit reachable from the base.
    const pullRequestCommits = async (head: string, base: string, signal: AbortSignal) => {
        if (!isSha(head) || !isSha(base)) throw new GitPanelError('invalid');
        const excluded = new Set<string>();
        const pending = [base];
        while (pending.length) {
            signal.throwIfAborted();
            const oid = pending.pop()!;
            if (excluded.has(oid)) continue;
            if (excluded.size >= 10000) throw new GitPanelError('unsupported');
            const {commit} = await git.readCommit({...options, cache, oid});
            excluded.add(oid);
            pending.push(...commit.parent);
        }
        const commits: Commit[] = [];
        pending.push(head);
        while (pending.length) {
            signal.throwIfAborted();
            const oid = pending.pop()!;
            if (excluded.has(oid)) continue;
            if (commits.length === 250) return {commits: commits.reverse(), limited: true};
            const {commit} = await git.readCommit({...options, cache, oid});
            excluded.add(oid);
            commits.push({oid, message: commit.message, author: commit.author.name, timestamp: commit.author.timestamp});
            pending.push(...commit.parent);
        }
        return {commits: commits.reverse(), limited: false};
    };
    const directoryAt = async (path: string) => {
        let directory = root;
        for (const part of pathParts(path)) directory = await directory.getDirectoryHandle(part);
        return directory;
    };
    const browse = async (path = '') => {
        path = pathParts(path).join('/');
        const directory = await directoryAt(path);
        const children: string[] = [];
        let isProject = false;
        for await (const entry of (directory as FileSystemDirectoryHandle & {values(): AsyncIterable<FileSystemHandle>}).values()) {
            if (entry.kind === 'directory' && entry.name !== '.git') children.push(entry.name);
            if (entry.kind === 'file' && entry.name === 'project.source.json') isProject = true;
        }
        return {path, children: children.sort(), isProject};
    };
    const openProject = async (path: string) => {
        const parts = pathParts(path);
        let directory = root;
        for (const part of parts) {
            directory = await directory.getDirectoryHandle(part);
            for await (const entry of (directory as FileSystemDirectoryHandle & {values(): AsyncIterable<FileSystemHandle>}).values()) {
                if (entry.name === '.git') throw new GitPanelError('invalid');
            }
        }
        const parentParts = await resolveFromRoot(root, directory);
        if (parentParts === null || parentParts.join('/') !== parts.join('/')) throw new GitPanelError('invalid');
        await directory.getFileHandle('project.source.json');
        return directory;
    };
    /** The project of a repository is at its root: `''` when the root has a project, otherwise `null`. */
    const defaultProject = async (rootFolder: Awaited<ReturnType<typeof browse>>) => {
        if (!rootFolder.isProject) return null;
        try {
            await openProject('');
            return '';
        } catch (error) {
            if (error instanceof GitPanelError && error.code === 'invalid') return null;
            if (error instanceof DOMException && ['NotFoundError', 'TypeMismatchError', 'NotAllowedError'].includes(error.name)) return null;
            throw error;
        }
    };
    return {root, openProject, browse, defaultProject, probe,
        readHead: () => serial(readHead),
        readOrigin: () => serial(() => git.getConfig({...options, path: 'remote.origin.url'})),
        /** The author this repository's Git settings name, or null when user.name or user.email is missing. */
        readConfiguredAuthor: () => serial(async () => {
            const read = async (path: string) => {
                const value = await git.getConfig({...options, path});
                return typeof value === 'string' && value.trim() ? value.trim() : undefined;
            };
            const name = await read('user.name'), email = await read('user.email');
            return name && email ? {name, email} : null;
        }),
        /** Reads only local Git metadata and commit objects, without a fetch or a working-tree scan. */
        readSummary: () => serial(async () => {
            fs.clearReads();
            cache = {};
            const before = await metadata(true);
            const {branch, head} = await readHead();
            const ref = branch ? await statusTrackingRef(branch) : undefined;
            const upstream = await upstreamRelation(branch, head, ref ?? null);
            const origin = await git.getConfig({...options, path: 'remote.origin.url'});
            const remoteHead = ref && upstream.state !== 'unknown' ? await git.resolveRef({...options, ref}) : undefined;
            const checkedAt = remoteHead ? await readRemoteCheck(fs, origin, ref!, remoteHead) : undefined;
            if (!sameMetadata(before, await metadata(true))) throw new GitPanelError('changed');
            return {origin, branch, trackingBranch: ref?.replace(/^refs\/remotes\//, ''), upstream, checkedAt};
        }),
        /** Read every source commit outside a specific PR base, without changing branches or replaying commits. */
        readPullRequestComparison: (base: string) => serial(async () => {
            if (!isSha(base)) throw new GitPanelError('invalid');
            fs.clearReads();
            cache = {};
            const before = await metadata(true);
            const {branch, head} = await readHead();
            const outgoing = {commits: [] as HistoryCommit[], complete: false};
            const relation = await upstreamRelation(branch, head, base, outgoing);
            await fs.checkReads();
            if (!sameMetadata(before, await metadata(true))) throw new GitPanelError('changed');
            return {branch, head, base, relation, commits: outgoing.commits, complete: outgoing.complete};
        }),
        /** Local-only preview of the complete branch push, including commits on merged parent paths. */
        readSendStatus: () => serial(async () => {
            fs.clearReads();
            cache = {};
            const before = await metadata(true);
            const {branch, head} = await readHead();
            const ref = branch ? await statusTrackingRef(branch) : undefined;
            const outgoing = {commits: [] as HistoryCommit[], complete: false};
            const upstream = await upstreamRelation(branch, head, ref ?? null, outgoing);
            const origin = await git.getConfig({...options, path: 'remote.origin.url'});
            const remoteHead = ref && upstream.state !== 'unknown' ? await git.resolveRef({...options, ref}) : undefined;
            const checkedAt = remoteHead ? await readRemoteCheck(fs, origin, ref!, remoteHead) : undefined;
            await fs.checkReads();
            if (!sameMetadata(before, await metadata(true))) throw new GitPanelError('changed');
            // Another program's remotes are told and never changed.
            const otherRemotes = (await git.listRemotes(options)).map(({remote}) => remote).filter(name => name !== 'origin');
            return {origin, branch, head, trackingBranch: ref?.replace(/^refs\/remotes\//, ''), upstream, checkedAt,
                commits: outgoing.commits, complete: outgoing.complete, otherRemotes};
        }),
        /** Sets, changes or removes `origin`; see `writeOrigin`. */
        writeOrigin: (change: {from: string | undefined; to: string | null}, guard: () => void) => serial(async () => {
            await writeOrigin(root, change, guard);
            cache = {};
            pushNeedsFetch = false;
        }),
        remoteOperation: (operation: RemoteOperation, getSession: GetRemoteSession, guard: () => void, signal?: AbortSignal,
            offerMergePlan = false, publicProxyOrigin?: string) =>
            serial(async () => {
                if (operation === 'push' && pushNeedsFetch) throw new GitPanelError('pushUnknown');
                try {
                    const result = await runRemoteOperation(root, operation, getSession, guard, signal, offerMergePlan, publicProxyOrigin);
                    if (operation === 'fetch') pushNeedsFetch = false;
                    return result;
                } catch (error) {
                    if (operation === 'push' && error instanceof GitPanelError &&
                        (error.code === 'pushUnknown' || error.code === 'pushRefresh')) pushNeedsFetch = true;
                    throw error;
                }
            }),
        /**
         * Fetches a pull request's head (`refs/pull/<number>/head`, which also covers pull requests from forks) and every
         * branch over the connection; see `runPullRequestFetch`. Only Git objects and refs are written.
         */
        fetchPullRequest: (number: number, getSession: GetRemoteSession, guard: () => void, signal?: AbortSignal) =>
            serial(async () => {
                const result = await runPullRequestFetch(root, number, getSession, guard, signal);
                cache = {};
                return result;
            }),
        /**
         * Reads the changes of a fetched pull request head against a base, from local Git objects: the changed paths
         * from the merge base to the head, and each project file's diff with assets read from the same commits.
         */
        readPullRequest: (head: string, base: PullRequestBase) => serial(() => readPullRequest(head, base)),
        pullRequestCommits: (head: string, base: string, signal: AbortSignal) =>
            serial(() => pullRequestCommits(head, base, signal)),
        /** The files of a commit that records only the selected rows of the project folder. Writes nothing. */
        selectProjectElements: (snapshot: Snapshot, folder: string, list: ProjectChangeList, keys: ReadonlySet<string>,
            others: readonly string[], validate?: (files: Map<string, Uint8Array<ArrayBuffer>>) => void) =>
            serial(() => selectProjectElements(snapshot, folder, list, keys, others, validate)),
        /** Stages, unstages or commits; see `runLocalOperation`. `guard` throws to stop before each write. */
        localOperation: (operation: LocalOperation, guard: () => void) => serial(async () => {
            // After an unclear push, only a fetch tells whether the commit is on GitHub.
            if (operation.kind === 'amendCommit' && pushNeedsFetch) throw new GitPanelError('amendUnknown');
            return runLocalOperation(root, operation, guard);
        }),
        /** What discarding the changes of `paths` would do, and which of them it refuses, for `localOperation`'s `discard`. */
        planDiscard: (paths: readonly string[]) => serial(async (): Promise<DiscardPlan> => {
            fs.clearReads();
            const plan = await planDiscard({...options, cache: {}}, paths);
            await fs.checkReads();
            return plan;
        }),
        /**
         * What going back to the last commit with a project folder would write, for `localOperation`'s `discardProject`:
         * all of the project's files, or only `rows` of its change list. `validate` throws for a version that cannot be opened.
         */
        planProjectDiscard: (snapshot: Snapshot, folder: string, rows?: ProjectRows,
            validate?: (files: Map<string, Uint8Array<ArrayBuffer>>) => void) => serial(async (): Promise<ProjectDiscardPlan> => {
            fs.clearReads();
            await assertSnapshot(snapshot);
            const plan = await planProjectDiscard({...options, cache: {}}, folder, snapshot.changes.map(change => change.path), rows, validate);
            await assertSnapshot(snapshot);
            await fs.checkReads();
            return plan;
        }),
        /** What the last `discardProject` replaced, while `undoDiscard` can still bring it back. */
        readDiscardUndo: () => serial((): Promise<DiscardUndo | null> => {
            fs.clearReads();
            return readDiscardUndo({...options, cache: {}});
        }),
        /** The last commit, for correcting it with `amendCommit`. Rejects with the reason when it cannot be corrected. */
        commitAmendment: () => serial(async (): Promise<CommitAmendment> => {
            fs.clearReads();
            const {branch, oid, commit} = await readCommitAmendment({...options, cache: {}});
            if (pushNeedsFetch) throw new GitPanelError('amendUnknown');
            return {branch, oid, message: commit.message.trim()};
        }),
        /** What deleting a local branch would leave behind, for asking before `localOperation` deletes it. */
        branchDeletion: (name: string) => serial(() => {
            fs.clearReads();
            return inspectBranchDeletion({...options, cache: {}}, name);
        }),
        /** What deleting the branch `name` on GitHub would do, for asking before `deleteRemoteBranch`. */
        remoteBranchDeletion: (name: string, getSession: GetRemoteSession, guard: () => void, signal?: AbortSignal) => serial(() => {
            fs.clearReads();
            return inspectRemoteBranch({root, getSession, guard, signal}, name);
        }),
        /** Deletes a branch on GitHub as `remoteBranchDeletion` read it, and `origin/<name>` here. */
        deleteRemoteBranch: (deletion: Pick<RemoteBranchDeletion, 'name' | 'oid' | 'gone'>, getSession: GetRemoteSession, guard: () => void,
            signal?: AbortSignal) => serial(() => deleteRemoteBranch({root, getSession, guard, signal}, deletion)),
        /** Creates a deleted branch on GitHub again at the commit it pointed at. */
        restoreRemoteBranch: (name: string, oid: string, getSession: GetRemoteSession, guard: () => void, signal?: AbortSignal) =>
            serial(() => restoreRemoteBranch({root, getSession, guard, signal}, name, oid)),
        /** The branch and its destination on GitHub, for asking for a new name before `localOperation` renames it. */
        branchRename: (name: string) => serial(() => {
            fs.clearReads();
            return inspectBranchRename({...options, cache: {}}, name);
        }),
        /**
         * Whether a local branch, `origin/<name>` with `remote`, or the commit `name` with `remote` set to `'commit'`,
         * has the folder `path` (the root always exists).
         */
        hasFolder: (name: string, path: string, remote: boolean | 'commit' = false) => serial(async () => {
            const ref = remote === 'commit' ? name : remote ? `refs/remotes/origin/${name}` : `refs/heads/${name}`;
            if (!path) return true;
            try {
                const {tree} = await git.readTree({...options, oid: await git.resolveRef({...options, ref}), filepath: path});
                return tree.length > 0;
            } catch {
                return false;
            }
        }),
        read: (scope?: string, filepaths?: string[]) => serial(() => read(scope, filepaths)),
        /** Reads the saved files against the index, HEAD and the last known upstream, under one folder. */
        readFileStatus: (scope: string, fingerprint: string, {includeUpstream = true} = {}) =>
            serial(() => readFileStatus(pathParts(scope).join('/'), fingerprint, includeUpstream)),
        /**
         * The current branch, HEAD and the branch names, read from refs only. Cheap enough to follow branch changes made
         * by other tools while nothing else is read; `read` returns the same fields.
         */
        refs: () => serial(() => {
            fs.clearReads();
            return readRefs();
        }),
        /** Reads a regular file from the latest local commit. Missing paths and unborn branches have null bytes. */
        readHeadFile: (path: string, limit: number) => serial(() => readHeadFile(path, limit)),
        readDiff: (snapshot: Snapshot, change: FileChange) => serial(() => readDiff(snapshot, change)),
        readUnsavedDiff: (snapshot: Snapshot, path: string, draft: Uint8Array | null) =>
            serial(() => readUnsavedDiff(snapshot, path, draft)),
        planProjectRestore: (oid: string, folder: string) => serial(() => readRestorePlan(oid, folder)),
        projectCheckoutFingerprint: (folder: string, expected: Pick<BranchRefs, 'branch' | 'head'>) =>
            serial(() => projectCheckoutFingerprint(folder, expected)),
        readProjectVersion: (oid: string, folder: string) => serial(() => readProjectVersion(oid, folder)),
        mergePlanBranches: (currentBranch: string) => serial(() => {
            fs.clearReads();
            return mergePlanBranches(currentBranch);
        }),
        planMerge: (folder: string, expected: {branch: string; head: string}, from: string) =>
            serial(() => planMerge(folder, expected, from)),
        prepareMergeCommit: (plan: MergePlan, files: MergePlanFiles, validate: ValidateMergeProject) =>
            serial(() => prepareMergeCommit({...options, fs: createReadOnlyFs(root), cache: {}}, plan, files, validate)),
        /** Compare commits with observed origin branches, without fetching or modifying Git data. */
        readCommitPublication: (oids: readonly string[]) => serial(async (): Promise<CommitPublication> => {
            if (!oids.every(isSha)) throw new GitPanelError('invalid');
            fs.clearReads();
            cache = {};
            const unknown = Object.fromEntries(oids.map(oid => [oid, 'unknown' as const]));
            const readTips = async () => {
                const tips: {ref: string; oid: string}[] = [];
                for (const name of (await git.listBranches({...options, remote: 'origin'})).sort()) {
                    if (name === 'HEAD') continue;
                    const ref = 'refs/remotes/origin/' + name;
                    try {tips.push({ref, oid: await git.resolveRef({...options, ref})});}
                    catch (error) {if (errorCode(error) !== 'NotFoundError') throw error;}
                }
                return tips;
            };
            const origin = await git.getConfig({...options, path: 'remote.origin.url'});
            const tips = await readTips();
            const result: CommitPublication = {states: unknown, refs: tips.map(tip => tip.ref.replace('refs/remotes/', ''))};
            if (origin && gitHubRepositoryFromOrigin(origin) && !pushNeedsFetch) {
                for (const tip of tips) {
                    const checkedAt = await readRemoteCheck(fs, origin, tip.ref, tip.oid);
                    if (checkedAt) {result.checkedAt = checkedAt; result.checkedBranch = tip.ref.replace('refs/remotes/', ''); break;}
                }
                // A valid receipt ties the observed refs to this GitHub origin. Old folders need a fetch first.
                if (result.checkedAt) result.states = await classifyCommitPublication(oids, tips.map(tip => tip.oid), async oid => {
                    try {return (await git.readCommit({...options, cache, oid})).commit.parent;}
                    catch (error) {if (errorCode(error) === 'NotFoundError') return null; throw error;}
                });
            }
            if (origin !== await git.getConfig({...options, path: 'remote.origin.url'}) ||
                JSON.stringify(tips) !== JSON.stringify(await readTips())) throw new GitPanelError('changed');
            await fs.checkReads();
            return result;
        }),
        /** Checks the selected merge commit against the same local head the UI is displaying. */
        readLocalMergeRelation: (oid: string, expected: Pick<BranchRefs, 'branch' | 'head'>, signal: AbortSignal) => serial(async () => {
            if (!isSha(oid) || !isSha(expected.head)) return 'unknown' as const;
            signal.throwIfAborted();
            fs.clearReads();
            const matchesHead = async () => {
                const {branch, head} = await readHead();
                return branch === expected.branch && head === expected.head;
            };
            if (!await matchesHead()) return 'unknown' as const;
            const relation = await commitMergeRelation(oid, expected.head, signal);
            await fs.checkReads();
            if (!await matchesHead()) return 'unknown' as const;
            return relation;
        }),
        /** Checks the merge against a previously opened commit, regardless of the current checkout. */
        readCommitMergeRelation: (oid: string, head: string, signal: AbortSignal) => serial(async () => {
            if (!isSha(oid) || !isSha(head)) return 'unknown' as const;
            fs.clearReads();
            const relation = await commitMergeRelation(oid, head, signal);
            await fs.checkReads();
            return relation;
        }),
        /** Read a selected commit even when it is outside the loaded history page. */
        readCommitInfo: (oid: string) => serial(async (): Promise<HistoryCommit> => {
            if (!isSha(oid)) throw new GitPanelError('invalid');
            fs.clearReads();
            const {commit} = await git.readCommit({...options, cache, oid});
            await fs.checkReads();
            return {oid, message: commit.message.split('\n')[0], fullMessage: commit.message,
                author: commit.author.name, timestamp: commit.author.timestamp, parents: commit.parent, refs: []};
        }),
        historyChanges: (snapshot: Snapshot, oid: string) => serial(() => historyChanges(snapshot, oid)),
        /**
         * Reads one page of the commits reachable from the local branches, `origin/*` and a detached HEAD, newest first
         * with each child above its parents, and the refs at each. Pass the returned `cursor` as `after` for the next page.
         */
        history: (options?: {limit?: number; after?: HistoryCursor | null}) => serial(() => history(options)),
        /**
         * Reads the assets of both versions of a selected project file, for thumbnails. Staged changes compare HEAD with
         * the index, unstaged ones the index with the working tree, untracked ones nothing with the working tree, and
         * commit changes the first parent with the commit. Each version's sb3-source.json names its assets directory.
         * Reads never write, and resolve `null` for anything missing, invalid, larger than 10 MiB or changed since the snapshot.
         */
        assetLoader: (snapshot: Snapshot, change: FileChange): ProjectAssetLoader => ({version, md5ext, signal}) =>
            !isAssetName(md5ext) || signal.aborted ? Promise.resolve(null) :
                serial(() => readAsset(snapshot, change, version, md5ext, signal)).catch(() => null),
        /**
         * Reads the project file of a folder in both versions of a comparison, with each version's assets directory.
         * `null` stands for a version without the file. Throws `changed` when the repository changed since the snapshot.
         */
        readProject: (snapshot: Snapshot, folder: string, comparison: ProjectComparison) =>
            serial(() => readProject(snapshot, folder, comparison)),
        /** Reads the assets of a folder in both versions of a comparison, like `assetLoader`. */
        projectAssetLoader: (snapshot: Snapshot, folder: string, comparison: ProjectComparison): ProjectAssetLoader =>
            ({version, md5ext, signal}) => !isAssetName(md5ext) || signal.aborted ? Promise.resolve(null) :
                serial(() => readFolderAsset(snapshot, pathParts(folder), () => comparisonSource(snapshot, comparison, version),
                    md5ext, signal)).catch(() => null)
    };
}
export type Repository = Awaited<ReturnType<typeof openRepository>>;
