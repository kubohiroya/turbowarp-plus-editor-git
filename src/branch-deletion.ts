import * as git from 'isomorphic-git';
import {errorCode, GitPanelError} from './filesystem.js';
import type {createReadOnlyFs} from './filesystem.js';
import type {createMutationFs} from './mutation-fs.js';

/** What deleting a local branch would leave behind, read from local refs only. */
export interface BranchDeletion {
    name: string;
    /** The commit the branch points at. Pass it back to delete exactly what was confirmed. */
    oid: string;
    /** The first line of that commit's message. */
    message: string;
    /** The branches that were checked for its commits: the current one, `main` and `origin/<name>`, where they exist. */
    checked: string[];
    /** Those of `checked` whose own history has the branch's latest commit, and so every commit of the branch. */
    containing: string[];
    /** Commits of the branch that none of `checked` has. Zero when it is merged. */
    unmerged: number;
}
type ReadFs = Pick<ReturnType<typeof createReadOnlyFs>, 'promises'> | ReturnType<typeof createMutationFs>['fs'];
type GitOptions = {fs: ReadFs; dir: string; gitdir: string; cache: object};
const missing = (error: unknown) => ['ENOENT', 'ENOTDIR', 'NotFoundError'].includes(errorCode(error) ?? '');

/** Whether a linked worktree has the branch checked out. Git refuses to delete such a branch, and so does the panel. */
async function usedByWorktree({fs, gitdir}: GitOptions, ref: string) {
    let names: string[];
    try {names = await fs.promises.readdir(`${gitdir}/worktrees`);}
    catch (error) {if (missing(error)) return false; throw error;}
    for (const name of names) {
        try {
            const head = await fs.promises.readFile(`${gitdir}/worktrees/${name}/HEAD`, 'utf8');
            if (String(head).trim() === `ref: ${ref}`) return true;
        } catch (error) {if (!missing(error)) throw error;}
    }
    return false;
}

/**
 * Reads what deleting the local branch `name` would leave behind. Refuses the current branch and one that a linked
 * worktree has checked out. A squash-merged branch reads as unmerged: its commits are on no other branch.
 */
export async function inspectBranchDeletion(options: GitOptions, name: string): Promise<BranchDeletion> {
    const ref = `refs/heads/${name}`;
    if (!(await git.listBranches(options)).includes(name)) throw new GitPanelError('invalid');
    const current = await git.currentBranch(options);
    if (current === name) throw new GitPanelError('branchCurrent');
    if (await usedByWorktree(options, ref)) throw new GitPanelError('branchInUse');
    const resolve = async (target: string) => {
        try {return await git.resolveRef({...options, ref: target});}
        catch (error) {if (missing(error)) return null; throw error;}
    };
    const known = new Map<string, string[] | null>();
    const parents = async (oid: string) => {
        let value = known.get(oid);
        if (value === undefined) {
            try {value = (await git.readCommit({...options, oid})).commit.parent;}
            // A shallow clone stops before the parents it does not have.
            catch (error) {if (!missing(error)) throw error; value = null;}
            known.set(oid, value);
        }
        return value;
    };
    const oid = await resolve(ref);
    if (!oid) throw new GitPanelError('invalid');
    const targets = new Map([[current || 'HEAD', 'HEAD'], [`origin/${name}`, `refs/remotes/origin/${name}`]]);
    if (name !== 'main') targets.set('main', 'refs/heads/main');
    const checked: string[] = [], containing: string[] = [], reached = new Set<string>();
    for (const [label, target] of targets) {
        const tip = await resolve(target);
        if (!tip) continue;
        checked.push(label);
        // Each branch is followed on its own: the message names the ones that really have the commits.
        const history = new Set([tip]);
        for (const commit of history) {
            if (history.has(oid)) break;
            for (const parent of await parents(commit) ?? []) history.add(parent);
        }
        if (history.has(oid)) containing.push(label);
        for (const commit of history) reached.add(commit);
    }
    let unmerged = 0;
    const branch = new Set([oid]);
    for (const commit of branch) {
        if (reached.has(commit)) continue;
        const next = await parents(commit);
        if (!next) continue;
        unmerged++;
        for (const parent of next) branch.add(parent);
    }
    const {commit} = await git.readCommit({...options, oid});
    return {name, oid, message: commit.message.split('\n')[0], checked, containing, unmerged};
}

/**
 * Stages the removal of a local branch as `git branch -D` does, except for its section in `.git/config`, which the
 * panel never writes: the ref (loose and packed), its reflog, and the folders left empty by a name with slashes.
 */
export async function stageBranchDeletion(options: GitOptions & {fs: ReturnType<typeof createMutationFs>['fs']}, name: string) {
    await git.deleteRef({...options, ref: `refs/heads/${name}`});
    const {promises} = options.fs;
    try {await promises.unlink(`${options.gitdir}/logs/refs/heads/${name}`);}
    catch (error) {if (!missing(error)) throw error;}
    for (const base of [`${options.gitdir}/refs/heads`, `${options.gitdir}/logs/refs/heads`]) {
        for (let parts = name.split('/').slice(0, -1); parts.length; parts = parts.slice(0, -1)) {
            try {await promises.rmdir(`${base}/${parts.join('/')}`);}
            catch (error) {
                if (errorCode(error) === 'ENOTEMPTY') break;
                if (!missing(error)) throw error;
            }
        }
    }
}
