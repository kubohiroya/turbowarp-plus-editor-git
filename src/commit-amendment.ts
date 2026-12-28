import * as git from 'isomorphic-git';
import {classifyCommitPublication} from './commit-publication.js';
import {errorCode, GitPanelError} from './filesystem.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {readRemoteCheck} from './remote-check.js';
import type {createMutationFs} from './mutation-fs.js';
import type {createReadOnlyFs} from './filesystem.js';

/** The last commit of the current branch, when it can be replaced by a corrected one. */
export interface CommitAmendment {
    branch: string;
    oid: string;
    message: string;
}
type GitOptions = {fs: Pick<ReturnType<typeof createReadOnlyFs>, 'promises'> | ReturnType<typeof createMutationFs>['fs'];
    dir: string; gitdir: string; cache: object};

/**
 * Commits sent for a pull request go to a branch of their own on GitHub, without a remote-tracking branch here. This ref
 * keeps what was sent, so such a commit is not taken for one that is only on this device.
 */
export const sentCommitRef = (id: string) => `refs/tw-plus/sent/${id}`;

async function publicationState(options: GitOptions, oid: string) {
    const parents = async (commit: string) => {
        try {return (await git.readCommit({...options, oid: commit})).commit.parent;}
        catch (error) {if (errorCode(error) === 'NotFoundError') return null; throw error;}
    };
    const read = async (prefix: string) => {
        const tips: {ref: string; oid: string}[] = [];
        for (const name of await git.listRefs({...options, filepath: prefix})) {
            if (name === 'HEAD') continue;
            const ref = `${prefix}/${name}`;
            tips.push({ref, oid: await git.resolveRef({...options, ref})});
        }
        return tips;
    };
    const tracking = await read('refs/remotes/origin'), sent = await read('refs/tw-plus/sent');
    const known = [...tracking, ...sent].map(tip => tip.oid);
    const state = known.length ? (await classifyCommitPublication([oid], known, parents))[oid] : 'unpushed';
    if (state !== 'unpushed') return state;
    const origin = await git.getConfig({...options, path: 'remote.origin.url'});
    // Without a remote and without anything fetched, there is nowhere the commit could have been sent.
    if (!origin) return 'unpushed';
    if (!gitHubRepositoryFromOrigin(origin)) return 'unknown';
    // As for the history's colors, the remote-tracking branches count only after they were checked with this GitHub origin.
    for (const tip of tracking) if (await readRemoteCheck(options.fs, origin, tip.ref, tip.oid)) return 'unpushed';
    return 'unknown';
}

/**
 * Reads the commit HEAD's branch points at for correcting it, or refuses: a merge, a commit that records pair work
 * (its record belongs to this commit ID), one that is on GitHub, and one that may be.
 */
export async function readCommitAmendment(options: GitOptions) {
    const branch = await git.currentBranch(options);
    if (!branch) throw new GitPanelError('unsupported');
    const oid = await git.resolveRef({...options, ref: 'HEAD'}).catch(error => {
        if (errorCode(error) === 'NotFoundError') throw new GitPanelError('unsupported');
        throw error;
    });
    const {commit} = await git.readCommit({...options, oid});
    if (commit.parent.length > 1) throw new GitPanelError('amendMerge');
    if (/^Pair-Session:/mu.test(commit.message)) throw new GitPanelError('amendPair');
    const state = await publicationState(options, oid);
    if (state === 'pushed') throw new GitPanelError('amendSent');
    if (state === 'unknown') throw new GitPanelError('amendUnknown');
    return {branch, oid, commit};
}
