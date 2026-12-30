import * as git from 'isomorphic-git';
import {branchCoverage, stageRefDeletion, type BranchCoverage} from './branch-deletion.js';
import {GitPanelError} from './filesystem.js';
import {createGitHubPullRequests, gitHubRepositoryFromOrigin, type PullRequestUse} from './github-pull-requests.js';
import {createGitHubReviewApi} from './github-review-api.js';
import {withGitMutationLock} from './local-operations.js';
import {createMutationFs} from './mutation-fs.js';
import {inspectPublicationRepository, pushNewRef} from './publish-ref.js';
import {pushWithoutForce} from './remote-operations.js';
import type {GetRemoteSession} from './remote-operations.js';
import {createGitSmartHttp, remoteUrl} from './smart-http.js';

const tracking = (name: string) => `refs/remotes/origin/${name}`;

/** What deleting a branch on GitHub would do, read from GitHub and from local objects. */
export interface RemoteBranchDeletion extends BranchCoverage {
    name: string;
    /** `owner/name` of the repository on GitHub. */
    repository: string;
    /** The commit the branch points at. Pass it back to delete exactly what was confirmed. */
    oid: string;
    /** The first line of that commit's message. */
    message: string;
    /** GitHub no longer has the branch: only `origin/<name>` is left here. */
    gone: boolean;
    /** The open pull requests from or into the branch, or `null` when they could not be read. */
    pullRequests: PullRequestUse[] | null;
}
interface RemoteBranchOptions {
    root: FileSystemDirectoryHandle;
    getSession: GetRemoteSession;
    guard: () => void;
    signal?: AbortSignal;
    fetch?: typeof globalThis.fetch;
}

/** Pages of 20, newest first, that are read over the connection for a repository that is not public. */
const connectionPages = 10;

async function openPullRequests(remote: string, repository: string, branch: string,
    {getSession, signal = new AbortController().signal, fetch}: RemoteBranchOptions): Promise<PullRequestUse[] | null> {
    try {
        return await createGitHubPullRequests(repository, fetch).using(branch, signal);
    } catch {
        signal.throwIfAborted();
    }
    // Without public access, the connection lists every pull request, open or not, and leaves out a head's repository.
    try {
        const api = createGitHubReviewApi({remote, getSession, fetch});
        const found: PullRequestUse[] = [];
        for (let page = 1; page <= connectionPages; page++) {
            const {items, more} = await api.pullRequests(page, signal);
            for (const {number, title, status, headRef, baseRef} of items) {
                if (['merged', 'closed'].includes(status) || headRef !== branch && baseRef !== branch) continue;
                // A fork can have a branch of the same name.
                if (baseRef === branch || (await api.pullRequest(number, signal)).head.repository?.toLowerCase() === repository.toLowerCase())
                    found.push({number, title});
            }
            if (!more) return found;
        }
        return found.length ? found : null;
    } catch {
        signal.throwIfAborted();
        return null;
    }
}

/** Refuses GitHub's default branch, and one that moved since it was fetched: its new commits are not known here. */
export async function inspectRemoteBranch(options: RemoteBranchOptions, name: string): Promise<RemoteBranchDeletion> {
    const {root, getSession, guard, signal, fetch} = options;
    const local = {fs: createMutationFs(root, false).fs, dir: '/', gitdir: '/.git', cache: {}};
    if (name === 'HEAD' || !(await git.listBranches({...local, remote: 'origin'})).includes(name)) throw new GitPanelError('invalid');
    const oid = await git.resolveRef({...local, ref: tracking(name)});
    const {remote, defaultBranch, branches} = await inspectPublicationRepository({root, getSession, guard, signal, fetch});
    const repository = gitHubRepositoryFromOrigin(remote);
    if (!repository) throw new GitPanelError('session');
    if (name === defaultBranch) throw new GitPanelError('remoteBranchDefault');
    const published = branches.find(branch => branch.name === name);
    if (published && published.oid !== oid) throw new GitPanelError('remoteBranchMoved');
    const pullRequests = published ? await openPullRequests(remote, repository, name, options) : [];
    guard();
    const current = await git.currentBranch(local);
    const targets = new Map([[current || 'HEAD', 'HEAD'], [name, `refs/heads/${name}`]]);
    const trunk = defaultBranch ?? 'main';
    if (trunk !== name) targets.set(`origin/${trunk}`, tracking(trunk));
    const {commit} = await git.readCommit({...local, oid});
    return {name, repository, oid, message: commit.message.split('\n')[0], gone: !published, pullRequests,
        ...await branchCoverage(local, oid, targets)};
}

/**
 * Deletes the branch `name` on GitHub while it still points at `oid`, and then `origin/<name>` here; with `gone`, only
 * the latter. The local branch, the work tree and `.git/config` stay.
 */
export async function deleteRemoteBranch({root, getSession, guard, signal, fetch}: RemoteBranchOptions,
    {name, oid, gone}: Pick<RemoteBranchDeletion, 'name' | 'oid' | 'gone'>) {
    return withGitMutationLock(async () => {
        guard();
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git', cache: {}};
        if (await git.resolveRef({...options, ref: tracking(name)}) !== oid) throw new GitPanelError('changed');
        if (!gone) {
            const remote = await git.getConfig({...options, path: 'remote.origin.url'});
            const session = remote && await getSession(remote, true);
            if (!session) throw new GitPanelError('session');
            const transport = createGitSmartHttp({remote: remoteUrl(remote), connection: session.connection,
                getSession: () => getSession(remote, true), signal, fetch});
            const ref = `refs/heads/${name}`;
            try {
                await pushWithoutForce({...options, ...transport, remote: 'origin', ref: tracking(name), remoteRef: ref, delete: true, signal,
                    onPrePush({remoteRef}) {
                        guard();
                        // GitHub deletes the ref only while it is still at this commit.
                        if (remoteRef.ref !== ref || remoteRef.oid !== oid) throw new GitPanelError('remoteBranchMoved');
                        return true;
                    }});
            } catch (error) {
                if (error instanceof GitPanelError && error.code === 'pushUnknown') throw new GitPanelError('remoteBranchUnknown');
                throw error;
            }
        }
        await stageRefDeletion(options, tracking(name));
        // GitHub has already deleted it: a panel that moved on meanwhile must not keep the old origin/<name>.
        await transaction.commit(gone ? guard : () => {});
    });
}

/** Creates the branch `name` on GitHub again at `oid`, and `origin/<name>` here. Refuses one that is there again. */
export async function restoreRemoteBranch({root, getSession, guard, signal, fetch}: RemoteBranchOptions, name: string, oid: string) {
    return withGitMutationLock(async () => {
        const transaction = createMutationFs(root, false);
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git', cache: {}};
        const remote = await git.getConfig({...options, path: 'remote.origin.url'});
        if (!remote) throw new GitPanelError('session');
        try {
            await pushNewRef({root, remote, oid, ref: `refs/heads/${name}`, getSession, guard, signal, fetch});
        } catch (error) {
            if (error instanceof GitPanelError && error.code === 'diverged') throw new GitPanelError('remoteBranchMoved');
            throw error;
        }
        await git.writeRef({...options, ref: tracking(name), value: oid, force: true});
        await transaction.commit(() => {});
    });
}
