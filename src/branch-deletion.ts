import * as git from 'isomorphic-git';
import {errorCode, GitPanelError} from './filesystem.js';
import type {createReadOnlyFs} from './filesystem.js';
import type {createMutationFs} from './mutation-fs.js';

/** Which other branches have the commits of a branch, read from local refs only. */
export interface BranchCoverage {
    /** The branches that were checked for its commits, where they exist. */
    checked: string[];
    /** Those of `checked` whose own history has the branch's latest commit, and so every commit of the branch. */
    containing: string[];
    /** Commits of the branch that none of `checked` has. Zero when it is merged. */
    unmerged: number;
}
/** What deleting a local branch would leave behind. The current branch, `main` and `origin/<name>` are checked. */
export interface BranchDeletion extends BranchCoverage {
    name: string;
    /** The commit the branch points at. Pass it back to delete exactly what was confirmed. */
    oid: string;
    /** The first line of that commit's message. */
    message: string;
}
type ReadFs = Pick<ReturnType<typeof createReadOnlyFs>, 'promises'> | ReturnType<typeof createMutationFs>['fs'];
type GitOptions = {fs: ReadFs; dir: string; gitdir: string; cache: object};
const missing = (error: unknown) => ['ENOENT', 'ENOTDIR', 'NotFoundError'].includes(errorCode(error) ?? '');

/** Whether a linked worktree has the branch checked out. The panel neither deletes nor renames such a branch. */
export async function usedByWorktree({fs, gitdir}: GitOptions, ref: string) {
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

const resolver = (options: GitOptions) => async (target: string) => {
    try {return await git.resolveRef({...options, ref: target});}
    catch (error) {if (missing(error)) return null; throw error;}
};

/** Looks for the history of the commit `oid` in each of `targets`, names to refs. A missing ref is not checked. */
export async function branchCoverage(options: GitOptions, oid: string, targets: ReadonlyMap<string, string>): Promise<BranchCoverage> {
    const resolve = resolver(options);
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
    return {checked, containing, unmerged};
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
    const oid = await resolver(options)(ref);
    if (!oid) throw new GitPanelError('invalid');
    const targets = new Map([[current || 'HEAD', 'HEAD'], [`origin/${name}`, `refs/remotes/origin/${name}`]]);
    if (name !== 'main') targets.set('main', 'refs/heads/main');
    const {commit} = await git.readCommit({...options, oid});
    return {name, oid, message: commit.message.split('\n')[0], ...await branchCoverage(options, oid, targets)};
}

/**
 * Stages the removal of a local branch as `git branch -D` does, except for its section in `.git/config`, which stays:
 * the ref (loose and packed), its reflog, and the folders left empty by a name with slashes.
 */
export const stageBranchDeletion = (options: GitOptions & {fs: ReturnType<typeof createMutationFs>['fs']}, name: string) =>
    stageRefDeletion(options, `refs/heads/${name}`);

/** Stages the removal of a ref under `refs/heads/` or `refs/remotes/origin/`; see `stageBranchDeletion`. */
export async function stageRefDeletion(options: GitOptions & {fs: ReturnType<typeof createMutationFs>['fs']}, ref: string) {
    await git.deleteRef({...options, ref});
    const {promises} = options.fs;
    try {await promises.unlink(`${options.gitdir}/logs/${ref}`);}
    catch (error) {if (!missing(error)) throw error;}
    const [, base, name] = /^(refs\/(?:heads|remotes\/origin))\/(.+)$/u.exec(ref) ?? [];
    if (!name) throw new GitPanelError('invalid');
    for (const folder of [`${options.gitdir}/${base}`, `${options.gitdir}/logs/${base}`]) {
        for (let parts = name.split('/').slice(0, -1); parts.length; parts = parts.slice(0, -1)) {
            try {await promises.rmdir(`${folder}/${parts.join('/')}`);}
            catch (error) {
                if (errorCode(error) === 'ENOTEMPTY') break;
                if (!missing(error)) throw error;
            }
        }
    }
}
