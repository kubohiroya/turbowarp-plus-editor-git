import * as git from 'isomorphic-git';
import {stageBranchDeletion, usedByWorktree} from './branch-deletion.js';
import {errorCode, GitPanelError} from './filesystem.js';
import type {createReadOnlyFs} from './filesystem.js';
import type {createMutationFs} from './mutation-fs.js';

type ReadFs = Pick<ReturnType<typeof createReadOnlyFs>, 'promises'> | ReturnType<typeof createMutationFs>['fs'];
type GitOptions = {fs: ReadFs; dir: string; gitdir: string; cache: object};
type BranchNameProblem = 'branchName' | 'branchExists' | 'branchConflict' | 'branchCase';
const missing = (error: unknown) => ['ENOENT', 'ENOTDIR', 'NotFoundError'].includes(errorCode(error) ?? '');

/** What renaming a local branch changes, read from local files only. */
export interface BranchRename {
    name: string;
    /** The commit the branch points at. Pass it back to rename exactly what was confirmed. */
    oid: string;
    /** Every local branch, for checking the new name while it is typed. */
    branches: string[];
    /**
     * `kept`: the branch is set to follow the branch `remote` on GitHub, and goes on doing so. `apart`: `origin/<name>`
     * was fetched, and the renamed branch no longer goes there. `none`: nothing on GitHub is known for it.
     */
    destination: {kind: 'kept' | 'apart'; remote: string} | {kind: 'none'};
}

/** Whether Git can use `name` for a branch, by the rules of `git check-ref-format --branch`; `HEAD` and `@` read as HEAD. */
const validName = (name: string) => name !== '' && name !== 'HEAD' && name !== '@' && !name.startsWith('-') &&
    !/[\u0000-\u0020\u007f~^:?*[\\]|\.\.|@\{|\.$/u.test(name) &&
    name.split('/').every(part => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'));

/**
 * Why the branch `from` cannot take the name `to`, or `null`. A name that only differs in upper and lower case from one
 * in use is refused: most device folders hold both as the same file, and writing one would replace the other.
 */
export function branchNameProblem(from: string, to: string, branches: readonly string[]): BranchNameProblem | null {
    if (!validName(to)) return 'branchName';
    if (branches.includes(to)) return 'branchExists';
    const folders = (name: string) => name.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'));
    const wanted = folders(to);
    for (const branch of branches) {
        // `from` counts too: its file is still there when the new one is written.
        if (to.startsWith(`${branch}/`) || branch.startsWith(`${to}/`)) return 'branchConflict';
        if (folders(branch).some(used => wanted.some(name => name !== used && name.toLowerCase() === used.toLowerCase()))) return 'branchCase';
    }
    return null;
}

export async function inspectBranchRename(options: GitOptions, name: string): Promise<BranchRename> {
    const branches = await git.listBranches(options);
    if (!branches.includes(name)) throw new GitPanelError('invalid');
    if (await usedByWorktree(options, `refs/heads/${name}`)) throw new GitPanelError('branchInUse');
    const oid = await git.resolveRef({...options, ref: `refs/heads/${name}`});
    const remote = await git.getConfig({...options, path: `branch.${name}.remote`});
    const merge = await git.getConfig({...options, path: `branch.${name}.merge`});
    let destination: BranchRename['destination'] = {kind: 'none'};
    if (typeof merge === 'string' && merge.startsWith('refs/heads/')) {
        if (!remote || remote === 'origin') destination = {kind: 'kept', remote: merge.slice('refs/heads/'.length)};
    } else if ((!remote || remote === 'origin') && (await git.listBranches({...options, remote: 'origin'})).includes(name)) {
        destination = {kind: 'apart', remote: name};
    }
    return {name, oid, branches, destination};
}

/**
 * Moves the `[branch "<from>"]` sections of `.git/config` to `to` and leaves every other line as it is. Sections left
 * under `to` by a branch that is gone are dropped, or the renamed branch would follow that branch's destination.
 */
export function renameBranchConfig(text: string, from: string, to: string) {
    const quoted = (name: string) => name.replace(/["\\]/g, '\\$&');
    let dropping = false;
    return (text.match(/[^\n]*\n|[^\n]+$/g) ?? []).map(line => {
        const header = /^\s*\[/.test(line) ? /^(\s*\[\s*branch\s+")((?:[^"\\]|\\.)*)("\s*\])/i.exec(line) : undefined;
        if (header !== undefined) dropping = header?.[2] === quoted(to);
        if (dropping) return '';
        return header?.[2] === quoted(from) ? header[1] + quoted(to) + header[3] + line.slice(header[0].length) : line;
    }).join('');
}

/** Stages `git branch -m <name> <to>`: the ref, its reflog, its settings in `.git/config`, and HEAD on that branch. */
export async function stageBranchRename(options: GitOptions & {fs: ReturnType<typeof createMutationFs>['fs']},
    {name, oid, branches}: BranchRename, to: string) {
    const problem = branchNameProblem(name, to, branches);
    if (problem) throw new GitPanelError(problem);
    const {promises} = options.fs;
    const current = await git.currentBranch(options) === name;
    await git.writeRef({...options, ref: `refs/heads/${to}`, value: oid});
    if (current) await git.writeRef({...options, ref: 'HEAD', value: `refs/heads/${to}`, symbolic: true, force: true});
    const logs = `${options.gitdir}/logs/refs/heads`;
    try {
        const log = await promises.readFile(`${logs}/${name}`) as Uint8Array;
        const parts = to.split('/').slice(0, -1);
        for (let index = 1; index <= parts.length; index++) {
            await promises.mkdir(`${logs}/${parts.slice(0, index).join('/')}`).catch(error => {
                if (errorCode(error) !== 'EEXIST') throw error;
            });
        }
        await promises.writeFile(`${logs}/${to}`, log);
    } catch (error) {
        if (!missing(error)) throw error;
    }
    const config = await promises.readFile(`${options.gitdir}/config`, 'utf8') as string;
    const renamed = renameBranchConfig(config, name, to);
    if (renamed !== config) await promises.writeFile(`${options.gitdir}/config`, renamed);
    await stageBranchDeletion(options, name);
}
