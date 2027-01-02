import type {BranchDeletionResult, BranchRenameResult, RemoteBranchDeletionResult} from './branch-button.js';
import type {BranchDeletion} from './branch-deletion.js';
import type {BranchRename} from './branch-rename.js';
import type {HistoryActionResult} from './history-graph-view.js';
import type {LocalOperation} from './local-operations.js';
import type {RemoteBranchDeletion} from './remote-branch.js';
import type {GetRemoteSession} from './remote-operations.js';
import type {Repository} from './repository.js';

export type BranchOperation = Extract<LocalOperation, {kind: 'createBranch' | 'switchBranch'}>;

interface BranchActions {
    selection(): {repository: Repository | null; project: string | null};
    writable: boolean;
    getSession?: GetRemoteSession;
    inspect(read: () => Promise<void>): Promise<HistoryActionResult>;
    localOperation(request: LocalOperation | (() => Promise<LocalOperation>), notice: string | undefined,
        isCurrent: () => boolean): Promise<HistoryActionResult>;
    connected(repository: Repository, work: (guard: () => void, signal: AbortSignal) => Promise<unknown>,
        refresh: boolean): Promise<HistoryActionResult>;
    assertNotQueued(repository: Repository, name: string): Promise<void>;
    prompts: {
        switched: string;
        branchCreated: string;
        missing(): Promise<boolean>;
        rename(details: BranchRename): Promise<string | null>;
        remove(details: BranchDeletion): Promise<boolean>;
        removeRemote(details: RemoteBranchDeletion): Promise<HistoryActionResult>;
    };
}

/** Bind each command, its confirmation and any subsequent Undo to the original repository. */
export function createBranchActions(options: BranchActions) {
    const {selection, writable, prompts, inspect, localOperation, getSession, assertNotQueued} = options;
    const changeBranch = async (operation: BranchOperation): Promise<HistoryActionResult> => {
        const repository = selection().repository;
        const project = selection().project;
        const switching = operation.kind === 'switchBranch' || operation.checkout;
        if (!repository || !writable) return {done: false};
        const isCurrent = () => selection().repository === repository && selection().project === project;
        // Tell before switching when the open project folder is not on the branch.
        const at = operation.kind === 'createBranch' ? operation.at : undefined;
        if (switching && project && !(operation.kind === 'createBranch' && !operation.fromRemote && !at) &&
            !await (at ? repository.hasFolder(at, project, 'commit') :
                repository.hasFolder(operation.name, project, operation.kind === 'createBranch' && operation.fromRemote)) &&
            (!isCurrent() || !await prompts.missing())) return {done: false};
        if (!isCurrent()) return {done: false};
        return localOperation(operation, switching ? prompts.switched : prompts.branchCreated, isCurrent);
    };
    const deleteBranch = async (name: string): Promise<BranchDeletionResult> => {
        const repository = selection().repository;
        if (!repository || !writable) return {done: false};
        const isCurrent = () => selection().repository === repository;
        let deletion: BranchDeletion | undefined;
        const inspected = await inspect(async () => {deletion = await repository.branchDeletion(name);});
        if (!inspected.done) return inspected;
        if (!deletion) return {done: false};
        const {oid, unmerged} = deletion;
        if (!isCurrent() || !await prompts.remove(deletion) || !isCurrent()) return {done: false};
        // The commit confirmed above is the one deleted: a branch that moved meanwhile stays.
        const result = await localOperation({kind: 'deleteBranch', name, oid, unmerged: unmerged > 0}, undefined, isCurrent);
        return result.done ? {done: true, name, oid,
            undo: () => localOperation({kind: 'createBranch', name, at: oid, checkout: false}, undefined, isCurrent)} : result;
    };
    const deleteRemoteBranch = async (name: string): Promise<RemoteBranchDeletionResult> => {
        const repository = selection().repository;
        if (!repository || !writable || !getSession) return {done: false};
        let deletion: RemoteBranchDeletion | undefined;
        const inspected = await options.connected(repository, async (guard, signal) => {
            deletion = await repository.remoteBranchDeletion(name, getSession, guard, signal);
        }, false);
        if (!inspected.done) return inspected;
        if (!deletion) return {done: false};
        if (selection().repository !== repository) return {done: false};
        const confirmed = await prompts.removeRemote(deletion);
        if (!confirmed.done) return confirmed;
        const {oid, gone} = deletion;
        const result = await options.connected(repository, (guard, signal) => repository.deleteRemoteBranch({name, oid, gone}, getSession, guard, signal), true);
        return result.done ? {done: true, name, oid, ...!gone && {undo: () => options.connected(repository, (guard, signal) =>
            repository.restoreRemoteBranch(name, oid, getSession, guard, signal), true)}} : result;
    };
    const renameBranch = async (name: string): Promise<BranchRenameResult> => {
        const repository = selection().repository;
        if (!repository || !writable) return {done: false};
        const isCurrent = () => selection().repository === repository;
        const change = (from: string, to: string, oid: string) => localOperation(async () => {
            await assertNotQueued(repository, from);
            return {kind: 'renameBranch', name: from, to, oid};
        }, undefined, isCurrent);
        let rename: BranchRename | undefined;
        const inspected = await inspect(async () => {
            await assertNotQueued(repository, name);
            rename = await repository.branchRename(name);
        });
        if (!inspected.done) return inspected;
        if (!rename || !isCurrent()) return {done: false};
        const to = await prompts.rename(rename);
        if (to === null || !isCurrent()) return {done: false};
        const result = await change(name, to, rename.oid);
        return result.done ? {done: true, name, to, undo: async () => {
            if (!isCurrent()) return {done: false};
            // Commits made since then stay on the branch.
            let oid: string | undefined;
            const read = await inspect(async () => {oid = (await repository.branchRename(to)).oid;});
            return oid ? change(to, name, oid) : read;
        }} : result;
    };
    return {changeBranch, deleteBranch, deleteRemoteBranch, renameBranch};
}
