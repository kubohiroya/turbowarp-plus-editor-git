import * as git from 'isomorphic-git';
import {createReadOnlyFs, errorCode, GitPanelError, pathParts} from './filesystem.js';
import {createMutationFs} from './mutation-fs.js';
import {planDiscard, readRecorded, type DiscardPlan} from './discard-changes.js';
import {keepDiscarded, readDiscardUndo, type ProjectDiscardPlan} from './discard-project.js';
import {readCommitAmendment} from './commit-amendment.js';
import {inspectBranchDeletion, stageBranchDeletion} from './branch-deletion.js';
import {inspectBranchRename, stageBranchRename} from './branch-rename.js';
import {actorStateDirectory, isActorStatePath} from './version-files.js';
import {planProjectRestore, projectVersionFile} from './project-version.js';
import type {ProjectRestorePlan} from './project-version.js';
import {commitAuthor, type GitAuthor} from './commit-author.js';
import {assertMergeCommitClean, assertMergeCommitTips, prepareMergeCommit, type ValidateMergeProject} from './merge-plan-commit.js';
import type {MergePlan, MergePlanFiles} from './merge-plan.js';

export type {GitAuthor};
export type LocalOperation =
    | {kind: 'stage'; paths: readonly string[]}
    | {kind: 'unstage'; paths: readonly string[]}
    | {kind: 'commit'; message: string; author?: GitAuthor; explicitAuthor?: boolean; selection?: CommitSelection}
    /**
     * Replaces the last commit `head` of the current branch by one with `message` and the files of `selection`, or with the
     * same files without it. It keeps the parents, the author and the author's time; `author` is the committer. Changes
     * staged for other files stay staged. Refuses commits that `readCommitAmendment` refuses.
     */
    | {kind: 'amendCommit'; head: string; message: string; author?: GitAuthor; explicitAuthor?: boolean; selection?: CommitSelection}
    /**
     * Puts the files of `plan` back as in the last commit, in the work tree and in the index, and deletes those that are
     * not in it. Refuses when `planDiscard` no longer reads the same, or refuses one of them.
     */
    | {kind: 'discard'; plan: DiscardPlan}
    /**
     * Writes the files of `plan` in the work tree and takes back what is staged for them. The versions it replaces are
     * kept first, for `undoDiscard`. Refuses when HEAD, the index or the work tree is no longer as planned.
     */
    | {kind: 'discardProject'; plan: ProjectDiscardPlan}
    /** Brings back what the last `discardProject` replaced, while `readDiscardUndo` still offers the commit `oid`. */
    | {kind: 'undoDiscard'; oid: string}
    | {kind: 'restoreProject'; plan: ProjectRestorePlan; author?: GitAuthor; explicitAuthor?: boolean; message?: string}
    | {kind: 'finalizeMergePlan'; plan: MergePlan; files: MergePlanFiles; message: string; author?: GitAuthor; explicitAuthor?: boolean;
        validate: ValidateMergeProject}
    /**
     * Creates `name` at HEAD, at the commit `at`, or at `origin/<name>` with `fromRemote`, and switches to it with
     * `checkout`. With `reuse` (only with `at`), a branch `name` that already points at `at` is switched to instead of
     * failing, and one that points elsewhere fails with `pullRequestBranch` and is never moved.
     */
    | {kind: 'createBranch'; name: string; fromRemote?: boolean; at?: string; checkout: boolean; reuse?: boolean}
    | {kind: 'switchBranch'; name: string}
    /**
     * Deletes the local branch `name` while it still points at `oid`. Without `unmerged`, it is deleted only while its
     * commits are on the current branch, `main` or `origin/<name>`. `.git/config` keeps the branch's settings, if any.
     */
    | {kind: 'deleteBranch'; name: string; oid: string; unmerged: boolean}
    /** Renames the local branch `name` to `to` as `git branch -m` does, while it still points at `oid`. The work tree stays. */
    | {kind: 'renameBranch'; name: string; to: string; oid: string};

/**
 * The local branch a pull request is opened on: `pr/<number>`, a name `git check-ref-format --branch` accepts. It is
 * created at the fetched head (`pullRequestRef(number)`) and is an ordinary branch afterwards.
 */
export const pullRequestBranch = (number: number) => `pr/${number}`;

const missing = (error: unknown) => ['ENOENT', 'ENOTDIR', 'NotFoundError'].includes(errorCode(error) ?? '');

export interface CommitSelection {
    branch: string;
    head: string | null;
    files: readonly CommitFile[];
}

export interface CommitFile {
    path: string;
    /** The version in the working tree, `null` when the file is not there. It is checked and never written. */
    oid: string | null;
    /** What to record in place of the working tree's version; `null` leaves the file out of the commit's tree. */
    content?: Uint8Array | null;
}

interface QueuedCommit {
    explicitAuthor?: boolean;
    selection: CommitSelection;
    timestamp: number;
    prepared(oid: string): Promise<void>;
}

let mutationTail = Promise.resolve();
export function withGitMutationLock<T>(execute: () => Promise<T>) {
    if (globalThis.navigator?.locks) return navigator.locks.request('tw-plus-git-mutation', execute);
    const result = mutationTail.then(execute);
    mutationTail = result.then(() => {}, () => {});
    return result;
}

/**
 * Stages, unstages or commits in the granted repository. Like pull, Git's writes are collected first and applied
 * after the files they replace are checked again; a failure part way puts back what was applied. Only `.git/index`,
 * objects and the current branch ref are written, and the work tree only by the operations that replace its files.
 * `.git/config` is written only by `renameBranch`, for that branch's settings; see also `writeOrigin`.
 */
export async function runLocalOperation(root: FileSystemDirectoryHandle, operation: LocalOperation, guard: () => void) {
    return withGitMutationLock(() => applyLocalOperation(root, operation, guard));
}

/** The queue holds the Git mutation lock from its journal read through its final state write. */
export function applyQueuedCommit(root: FileSystemDirectoryHandle, message: string, author: GitAuthor | undefined,
    guard: () => void, queued: QueuedCommit) {
    return applyLocalOperation(root, {kind: 'commit', message, author, explicitAuthor: queued.explicitAuthor}, guard, queued);
}

async function applyLocalOperation(root: FileSystemDirectoryHandle, operation: LocalOperation, guard: () => void,
    queued?: QueuedCommit) {
    const execute = async () => {
        guard();
        let commitOid: string | undefined;
        let verify: Parameters<ReturnType<typeof createMutationFs>['commit']>[2];
        const switching = operation.kind === 'switchBranch' || (operation.kind === 'createBranch' && operation.checkout);
        const transaction = createMutationFs(root, switching || operation.kind === 'restoreProject' ||
            operation.kind === 'finalizeMergePlan' || operation.kind === 'discard' ||
            operation.kind === 'discardProject' || operation.kind === 'undoDiscard', operation.kind === 'renameBranch');
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git', cache: {}};
        const read = createReadOnlyFs(root).promises;
        const exists = async (path: string) => {
            try {
                await read.stat(path);
                return true;
            } catch (error) {
                if (missing(error)) return false;
                throw error;
            }
        };
        const stage = async (paths: readonly string[]) => {
            // The browser cannot see executable bits or links: staging such a file would change its mode in Git.
            const modes = new Map<string, number>();
            await git.walk({...options, trees: [git.STAGE()], map: async (path, [entry]) => {
                if (entry && path !== '.' && await entry.type() === 'blob') modes.set(path, await entry.mode());
                return true;
            }});
            for (const path of paths) {
                pathParts(path);
                const mode = modes.get(path);
                if (mode !== undefined && mode !== 0o100644) throw new GitPanelError('unsupported');
                if (await exists('/' + path)) await git.add({...options, filepath: path});
                else await git.remove({...options, filepath: path});
            }
        };
        /** Puts the files of a commit into the index: the working tree's versions, or the content built for the commit. */
        const stageSelection = async (selection: CommitSelection) => {
            await stage(selection.files.filter(file => file.content === undefined).map(file => file.path));
            const recorded = new Map(selection.files.map(file => [file.path, file.oid]));
            for (const {path, content} of selection.files) {
                if (content === undefined) continue;
                pathParts(path);
                if (content) {
                    const oid = await git.writeBlob({...options, blob: content});
                    await git.updateIndex({...options, filepath: path, oid, mode: 0o100644, add: true});
                    recorded.set(path, oid);
                } else {
                    await git.remove({...options, filepath: path});
                    recorded.set(path, null);
                }
            }
            await assertIndex(options, selection.head, recorded, true);
        };
        // Another tool is in the middle of a merge, rebase or its own write: leave the repository to it.
        for (const path of ['/.git/index.lock', '/.git/MERGE_HEAD', '/.git/CHERRY_PICK_HEAD', '/.git/REVERT_HEAD',
            '/.git/rebase-merge', '/.git/rebase-apply']) {
            if (await exists(path)) throw new GitPanelError('locked');
        }
        if (operation.kind === 'finalizeMergePlan') {
            const {plan, files, validate} = operation;
            const message = operation.message.trim();
            if (!message) throw new GitPanelError('commitMessage');
            const changes = await prepareMergeCommit(options, plan, files, validate);
            const {current, incoming} = plan.inputs;
            const selected = new Map(changes.map(({path, after}) => [path, after]));
            const before = changes.map(({path, before: oid}) => ({path, oid}));
            const expectCleanIndex = async (fresh: GitReadOptions & {fs: Parameters<typeof assertWorktree>[0]}) => {
                try {
                    await assertIndex(fresh, current.oid, new Map(), false);
                    await assertWorktree(fresh.fs, before);
                } catch (error) {
                    if ((error instanceof GitPanelError && error.code === 'changed') || errorCode(error) === 'EISDIR')
                        throw new GitPanelError('mergeCommitDirty');
                    throw error;
                }
            };
            await expectCleanIndex(options);
            const author = await commitAuthor(options, operation.author, operation.explicitAuthor);
            for (const {path, after} of changes) {
                if (after) continue;
                await options.fs.promises.unlink('/' + path);
                await git.remove({...options, filepath: path});
            }
            for (const {path, relative, after} of changes) {
                if (!after) continue;
                const bytes = files.get(relative)!;
                await mkdirParents(options.fs, path);
                await options.fs.promises.writeFile('/' + path, bytes);
                if (await git.writeBlob({...options, blob: bytes}) !== after) throw new GitPanelError('changed');
                await git.updateIndex({...options, filepath: path, oid: after, mode: 0o100644, add: true});
            }
            await assertIndex(options, current.oid, selected, true);
            commitOid = await git.commit({...options, ref: current.ref, author, committer: operation.explicitAuthor ? author : undefined, parent: [current.oid, incoming.oid],
                message: message + '\n'});
            verify = async phase => {
                const fresh = {...options, fs: createReadOnlyFs(root), cache: {}};
                await assertMergeCommitTips(fresh, plan);
                await assertMergeCommitClean(fresh, phase === 'beforeRefs');
                if (phase === 'beforeRefs') {
                    await assertIndex(fresh, current.oid, selected, true);
                    await assertWorktree(fresh.fs, changes.map(({path, after: oid}) => ({path, oid})));
                } else {
                    await expectCleanIndex(fresh);
                }
            };
        } else if (operation.kind === 'restoreProject') {
            const {plan} = operation;
            const fresh = await planProjectRestore(options, plan.oid, plan.folder);
            if (fresh.branch !== plan.branch || fresh.head !== plan.head ||
                JSON.stringify(fresh.changes) !== JSON.stringify(plan.changes)) throw new GitPanelError('changed');
            if (!fresh.changes.length) throw new GitPanelError('versionIdentical');
            await assertIndex(options, fresh.head, new Map(), false).catch(error => {
                if (error instanceof GitPanelError && error.code === 'changed') throw new GitPanelError('restoreUnsafe');
                throw error;
            });
            const prefix = plan.folder ? plan.folder + '/' : '';
            const statuses = await git.statusMatrix({...options, refresh: false,
                filepaths: plan.folder ? [plan.folder] : undefined,
                filter: path => path.startsWith(prefix) && projectVersionFile(path.slice(prefix.length))});
            if (statuses.some(([, head, worktree]) => head && head !== worktree)) throw new GitPanelError('restoreUnsafe');
            // Every file in actor-states/ is part of the project, so one that Git does not record would join the
            // restored version, or keep a version without documents from opening.
            const known = new Set([...statuses.filter(([, head]) => head).map(([path]) => path), ...fresh.changes.map(({path}) => path)]);
            const unrecordedStates = async (files: Pick<typeof read, 'readdir'>) => {
                const names = await files.readdir('/' + prefix + actorStateDirectory).catch(error => {
                    if (missing(error)) return [];
                    throw error;
                }) as string[];
                return names.map(name => actorStateDirectory + '/' + name)
                    .some(path => isActorStatePath(path) && !known.has(prefix + path));
            };
            if (await unrecordedStates(read)) throw new GitPanelError('restoreUnsafe');

            for (const {path, before, after} of fresh.changes) {
                if (!after || before) continue;
                const parents = pathParts(path);
                parents.pop();
                let directory = '';
                for (const part of parents) {
                    directory += '/' + part;
                    const stat = await options.fs.promises.stat(directory).catch(error => {
                        if (missing(error)) return null;
                        throw error;
                    });
                    if (stat && !stat.isDirectory()) throw new GitPanelError('restoreUnsafe');
                }
                if (await exists('/' + path)) throw new GitPanelError('restoreUnsafe');
            }
            const oldFiles = fresh.changes.map(({path, before: oid}) => ({path, oid}));
            await assertWorktree(options.fs, oldFiles).catch(error => {
                if (error instanceof GitPanelError && error.code === 'changed') throw new GitPanelError('restoreUnsafe');
                throw error;
            });
            const author = await commitAuthor(options, operation.author, operation.explicitAuthor);
            for (const {path, after} of fresh.changes) {
                if (after) {
                    const {blob} = await git.readBlob({...options, oid: after});
                    await mkdirParents(options.fs, path);
                    await options.fs.promises.writeFile('/' + path, blob);
                    await git.updateIndex({...options, filepath: path, oid: after, mode: 0o100644, add: true});
                } else {
                    await options.fs.promises.unlink('/' + path);
                    await git.remove({...options, filepath: path});
                }
            }
            const selected = new Map(fresh.changes.map(({path, after}) => [path, after]));
            await assertIndex(options, fresh.head, selected, true);
            commitOid = await git.commit({...options, author, committer: operation.explicitAuthor ? author : undefined, parent: [fresh.head],
                message: operation.message ? operation.message.trim() + '\n' : `Restore ${plan.folder || 'project'} from ${plan.oid}\n`});
            // A different editor may change the branch or project while our staged writes are applied.
            verify = async phase => {
                const live = {...options, fs: createReadOnlyFs(root), cache: {}};
                if (await git.currentBranch(live) !== fresh.branch ||
                    await git.resolveRef({...live, ref: 'HEAD'}) !== fresh.head) throw new GitPanelError('changed');
                const prepared = phase === 'beforeRefs';
                await assertIndex(live, fresh.head, selected, prepared);
                if (await unrecordedStates(live.fs.promises)) throw new GitPanelError('changed');
                await assertWorktree(live.fs, prepared ? fresh.changes.map(({path, after: oid}) => ({path, oid})) : oldFiles);
                const statuses = await git.statusMatrix({...live, refresh: false,
                    filepaths: plan.folder ? [plan.folder] : undefined,
                    filter: path => path.startsWith(prefix) && projectVersionFile(path.slice(prefix.length))});
                if (statuses.some(([, head, worktree, stage]) =>
                    (head || stage) && worktree !== (prepared ? stage : head))) throw new GitPanelError('changed');
            };
        } else if (operation.kind === 'createBranch' || operation.kind === 'switchBranch') {
            const name = operation.name.trim();
            const local = `refs/heads/${name}`;
            if (switching) {
                // Like pull: switching rewrites the work tree, so it starts from a clean one.
                if ((await git.statusMatrix({...options, refresh: false})).some(([, head, worktree, stage]) =>
                    head !== worktree || head !== stage)) throw new GitPanelError('switchUnsafe');
            }
            if (operation.kind === 'createBranch') {
                let object: string;
                if (operation.reuse && operation.at === undefined) throw new GitPanelError('invalid');
                if (operation.at !== undefined) {
                    if (operation.fromRemote || !/^[0-9a-f]{40}$/.test(operation.at)) throw new GitPanelError('invalid');
                    object = await git.readCommit({...options, oid: operation.at})
                        .then(() => operation.at!, () => {throw new GitPanelError('invalid');});
                } else if (operation.fromRemote) {
                    try {
                        object = await git.resolveRef({...options, ref: `refs/remotes/origin/${name}`});
                    } catch {
                        throw new GitPanelError('invalid');
                    }
                } else {
                    object = await git.resolveRef({...options, ref: 'HEAD'}).catch(() => {throw new GitPanelError('unsupported');});
                }
                let existing: string | undefined;
                if (operation.reuse && (await git.listBranches(options)).includes(name)) {
                    existing = await git.resolveRef({...options, ref: local});
                    // Never move a branch the person may have recorded on: only the same commit is reused.
                    if (existing !== object) throw new GitPanelError('pullRequestBranch');
                }
                if (existing === undefined) {
                    // Git keeps branches as files under refs/heads, so `pr` and `pr/7` cannot both exist.
                    const conflict = (await git.listBranches(options)).some(branch =>
                        branch !== name && (name.startsWith(`${branch}/`) || branch.startsWith(`${name}/`)));
                    if (conflict) throw new GitPanelError('branchConflict');
                }
                if (existing === undefined) try {
                    // The ref first: isomorphic-git's checkout of a missing branch would write tracking config.
                    await git.branch({...options, ref: name, object, checkout: false});
                } catch (error) {
                    const code = (error as {code?: string})?.code;
                    if (code === 'AlreadyExistsError') throw new GitPanelError('branchExists');
                    if (code === 'InvalidRefNameError') throw new GitPanelError('branchName');
                    throw error;
                }
            } else if (!(await git.listBranches(options)).includes(name)) {
                throw new GitPanelError('invalid');
            }
            if (switching) {
                // Executable bits, links and submodules cannot be written from the browser.
                const commit = await git.resolveRef({...options, ref: local});
                await git.walk({...options, trees: [git.TREE({ref: commit})], map: async (path, [entry]) => {
                    if (!entry || path === '.') return true;
                    const type = await entry.type();
                    if (type === 'tree') return true;
                    if (type !== 'blob' || await entry.mode() !== 0o100644) throw new GitPanelError('unsupported');
                    return true;
                }});
                await git.checkout({...options, ref: name});
                if (await git.currentBranch(options) !== name) throw new GitPanelError('changed');
            }
        } else if (operation.kind === 'deleteBranch') {
            const deletion = await inspectBranchDeletion(options, operation.name);
            if (deletion.oid !== operation.oid || deletion.unmerged && !operation.unmerged) throw new GitPanelError('changed');
            await stageBranchDeletion(options, operation.name);
        } else if (operation.kind === 'renameBranch') {
            const rename = await inspectBranchRename(options, operation.name);
            if (rename.oid !== operation.oid) throw new GitPanelError('changed');
            await stageBranchRename(options, rename, operation.to);
        } else if (operation.kind === 'discard') {
            const {plan} = operation;
            const fresh = await planDiscard(options, plan.files.map(file => file.path));
            if (fresh.refused.length) throw new GitPanelError('discardRefused');
            if (fresh.branch !== plan.branch || fresh.head !== plan.head ||
                JSON.stringify(fresh.files) !== JSON.stringify(plan.files)) throw new GitPanelError('changed');
            for (const {path, head, index, worktree} of fresh.files) {
                if (head) continue;
                if (worktree) await options.fs.promises.unlink('/' + path);
                if (index) await git.remove({...options, filepath: path});
            }
            for (const {path, head, index, worktree} of fresh.files) {
                if (!head) continue;
                if (worktree !== head) {
                    await mkdirParents(options.fs, path);
                    await options.fs.promises.writeFile('/' + path, (await git.readBlob({...options, oid: head})).blob);
                }
                if (index !== head) await git.updateIndex({...options, filepath: path, oid: head, mode: 0o100644, add: true});
            }
        } else if (operation.kind === 'discardProject') {
            const {plan} = operation;
            const {branch, head, committed, staged} = await readRecorded(options);
            if (branch !== plan.branch || head !== plan.head) throw new GitPanelError('changed');
            for (const {path, head: before, index} of plan.files) {
                pathParts(path);
                const versions = [committed.get(path), staged.get(path)];
                if (versions.some(version => version && version.mode !== 0o100644)) throw new GitPanelError('unsupported');
                if ((versions[0]?.oid ?? null) !== before || (versions[1]?.oid ?? null) !== index) throw new GitPanelError('changed');
            }
            await assertWorktree(options.fs, plan.files.map(({path, worktree: oid}) => ({path, oid})));
            for (const {path, after, worktree} of plan.files) {
                if (!after && worktree) await options.fs.promises.unlink('/' + path);
            }
            for (const {path, head: before, index, worktree, after, content} of plan.files) {
                if (after && after !== worktree) {
                    await mkdirParents(options.fs, path);
                    await options.fs.promises.writeFile('/' + path, content ?? (await git.readBlob({...options, oid: after})).blob);
                }
                if (before && index !== before) await git.updateIndex({...options, filepath: path, oid: before, mode: 0o100644, add: true});
                else if (!before && index) await git.remove({...options, filepath: path});
            }
            // Its own step, finished before the first file is replaced: stopping part way must not lose a version.
            const keeping = createMutationFs(root, false);
            await keepDiscarded({...options, fs: keeping.fs, cache: {}}, plan);
            guard();
            await keeping.commit(guard);
        } else if (operation.kind === 'undoDiscard') {
            const undo = await readDiscardUndo(options);
            if (undo?.oid !== operation.oid) throw new GitPanelError('changed');
            for (const {path, before, after} of undo.files) {
                if (!before && after) await options.fs.promises.unlink('/' + path);
            }
            for (const {path, before, after} of undo.files) {
                if (!before || before === after) continue;
                await mkdirParents(options.fs, path);
                await options.fs.promises.writeFile('/' + path, (await git.readBlob({...options, oid: before})).blob);
            }
        } else if (operation.kind === 'amendCommit') {
            const message = operation.message.trim(), {selection} = operation;
            if (!message) throw new GitPanelError('commitMessage');
            const {branch, oid, commit} = await readCommitAmendment(options);
            if (oid !== operation.head || selection && (selection.branch !== branch || selection.head !== oid))
                throw new GitPanelError('changed');
            const now = new Date();
            // Without a time of its own, isomorphic-git would give the committer the author's.
            const committer = {...await commitAuthor(options, operation.author, operation.explicitAuthor),
                timestamp: Math.floor(now.getTime() / 1000), timezoneOffset: now.getTimezoneOffset()};
            let restoreIndex: (() => Promise<void>) | undefined;
            if (selection) {
                await assertWorktree(options.fs, selection.files);
                restoreIndex = await prepareSelectedCommit(options, selection);
                await stageSelection(selection);
            }
            commitOid = await git.commit({...options, message: message + '\n', author: commit.author, committer,
                parent: commit.parent, tree: selection ? undefined : commit.tree});
            await restoreIndex?.();
            if (selection) await assertWorktree(createReadOnlyFs(root), selection.files);
        } else if (operation.kind === 'stage') {
            await stage(operation.paths);
        } else if (operation.kind === 'unstage') {
            for (const path of operation.paths) {
                pathParts(path);
                await git.resetIndex({...options, filepath: path});
            }
        } else {
            const message = operation.message.trim();
            if (!message) throw new GitPanelError('commitMessage');
            const ref = await git.currentBranch(options);
            if (!ref) throw new GitPanelError('unsupported');
            const {name, email} = await commitAuthor(options, operation.author, operation.explicitAuthor);
            if (queued) {
                const {head, branch, files} = queued.selection;
                if (ref !== branch || await readLocalRef(options, 'HEAD') !== head) throw new GitPanelError('changed');
                const selected = new Map(files.map(file => [file.path, file.oid]));
                await assertIndex(options, head, selected, false);
                await assertWorktree(options.fs, files);
                await stage([...selected.keys()]);
                await assertIndex(options, head, selected, true);
            }
            const selection = operation.selection;
            let restoreIndex: (() => Promise<void>) | undefined;
            if (selection) {
                if (ref !== selection.branch || await readLocalRef(options, 'HEAD') !== selection.head)
                    throw new GitPanelError('changed');
                await assertWorktree(options.fs, selection.files);
                restoreIndex = await prepareSelectedCommit(options, selection);
                await stageSelection(selection);
            }
            const staged = (await git.statusMatrix({...options, refresh: false})).some(([, head, , stage]) => head !== stage);
            if (!staged) throw new GitPanelError('nothingStaged');
            const author = queued ? {name, email, timestamp: queued.timestamp, timezoneOffset: 0} : {name, email};
            commitOid = await git.commit({...options, message: message + '\n', author,
                committer: queued || operation.explicitAuthor ? author : undefined});
            await restoreIndex?.();
            if (selection) await assertWorktree(createReadOnlyFs(root), selection.files);
            if (queued) {
                await queued.prepared(commitOid);
                // A journal write can yield to another editor or a command-line tool.
                await assertWorktree(createReadOnlyFs(root), queued.selection.files);
            }
        }
        guard();
        await transaction.commit(guard, false, verify);
        return commitOid;
    };
    return execute();
}

async function mkdirParents(fs: ReturnType<typeof createMutationFs>['fs'], path: string) {
    let directory = '';
    for (const part of pathParts(path).slice(0, -1)) {
        directory += '/' + part;
        try {await fs.promises.mkdir(directory);}
        catch (error) {if (errorCode(error) !== 'EEXIST') throw error;}
    }
}

const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

async function prepareSelectedCommit(options: GitReadOptions, selection: CommitSelection) {
    const included = new Set(selection.files.map(file => file.path));
    const other: {path: string; head: IndexVersion; index: IndexVersion}[] = [];
    await git.walk({...options, trees: [git.TREE({ref: selection.head ?? emptyTree}), git.STAGE()],
        map: async (path, [headEntry, indexEntry]) => {
            if (path === '.') return;
            const head = await indexVersion(headEntry), index = await indexVersion(indexEntry);
            if (head?.oid === index?.oid && head?.mode === index?.mode) return;
            if (included.has(path)) {
                if ((head && head.mode !== 0o100644) || (index && index.mode !== 0o100644))
                    throw new GitPanelError('unsupported');
                return;
            }
            other.push({path, head, index});
        }});
    const write = async (path: string, version: IndexVersion) => {
        const args = {...options, dir: '/', filepath: path};
        if (version) await git.updateIndex({...args, ...version, add: true});
        else await git.updateIndex({...args, remove: true, force: true});
    };
    // Build the commit with the selected files, then restore the other index entries in the same transaction.
    for (const {path, head} of other) await write(path, head);
    return async () => {
        for (const {path, index} of other) await write(path, index);
    };
}

type IndexVersion = {oid: string; mode: number} | null;
async function indexVersion(entry: {type(): Promise<string>; oid(): Promise<string>; mode(): Promise<number>} | null): Promise<IndexVersion> {
    return entry && await entry.type() !== 'tree' ? {oid: await entry.oid(), mode: await entry.mode()} : null;
}

type GitReadOptions = Omit<Parameters<typeof git.resolveRef>[0], 'ref'>;

export async function readLocalRef(options: GitReadOptions, ref: string) {
    try {return await git.resolveRef({...options, ref});}
    catch (error) {
        if (errorCode(error) !== 'NotFoundError') throw error;
        return null;
    }
}

async function assertWorktree(fs: {promises: Pick<ReturnType<typeof createReadOnlyFs>['promises'], 'readFile'>},
    files: CommitSelection['files']) {
    for (const {path, oid} of files) {
        let actual: string | null = null;
        try {
            const bytes = await fs.promises.readFile('/' + path) as Uint8Array;
            actual = (await git.hashBlob({object: bytes})).oid;
        } catch (error) {
            if (!missing(error)) throw error;
        }
        if (actual !== oid) throw new GitPanelError('changed');
    }
}

/** Refuse unrelated staged changes and any staged version that the approved worktree bytes would replace. */
async function assertIndex(options: GitReadOptions, head: string | null, selected: Map<string, string | null>, prepared: boolean) {
    const seen = new Set<string>();
    await git.walk({...options, trees: [git.TREE({ref: head ?? emptyTree}), git.STAGE()],
        map: async (path, [before, staged]) => {
            if (path === '.') return true;
            const beforeType = await before?.type();
            const stagedType = await staged?.type();
            const old = before && beforeType !== 'tree' ? {oid: await before.oid(), mode: await before.mode()} : null;
            const next = staged && stagedType !== 'tree' ? {oid: await staged.oid(), mode: await staged.mode()} : null;
            const differs = old?.oid !== next?.oid || old?.mode !== next?.mode;
            if (selected.has(path)) {
                seen.add(path);
                if ((old && old.mode !== 0o100644) || (next && next.mode !== 0o100644)) throw new GitPanelError('unsupported');
            }
            if ((differs || (prepared && selected.has(path))) &&
                (!selected.has(path) || selected.get(path) !== (next?.oid ?? null))) throw new GitPanelError('changed');
            return true;
        }});
    if (prepared && [...selected].some(([path, oid]) => oid !== null && !seen.has(path))) throw new GitPanelError('changed');
}
