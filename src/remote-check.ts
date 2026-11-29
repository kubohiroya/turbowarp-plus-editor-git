import * as git from 'isomorphic-git';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';

export const remoteCheckPath = '/.git/tw-plus-remote-check.json';
type ReadFs = {promises: {
    stat(path: string): Promise<{size: number}>;
    readFile(path: string): Promise<unknown>;
}};
type WriteFs = git.PromiseFsClient & {promises: {writeFile(path: string, value: Uint8Array<ArrayBuffer>): Promise<unknown>}};

/** Staged with confirmed refs; the stored time must never be inferred from local file modification dates. */
export async function recordRemoteCheck(options: {fs: WriteFs}, remote: string, ref: string, checkedAt = Date.now()) {
    const repository = gitHubRepositoryFromOrigin(remote);
    if (!repository || !ref.startsWith('refs/remotes/origin/')) return;
    const oid = await git.resolveRef({...options, dir: '/', gitdir: '/.git', ref});
    await options.fs.promises.writeFile(remoteCheckPath, new TextEncoder().encode(JSON.stringify({
        version: 1, repository, ref, oid, checkedAt
    }) + '\n'));
}

/** A changed origin or tracking ref invalidates the previous observation instead of claiming a fresh check. */
export async function readRemoteCheck(fs: ReadFs, remote: string | undefined, ref: string, oid: string) {
    const repository = gitHubRepositoryFromOrigin(remote);
    if (!repository) return;
    try {
        if ((await fs.promises.stat(remoteCheckPath)).size > 4096) return;
        const bytes = await fs.promises.readFile(remoteCheckPath);
        if (!(bytes instanceof Uint8Array)) return;
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (data?.version === 1 && data.repository === repository && data.ref === ref &&
            data.oid === oid && Number.isSafeInteger(data.checkedAt) && data.checkedAt > 0 &&
            data.checkedAt <= 8.64e15) return data.checkedAt as number;
    } catch { /* An old folder or malformed optional metadata has no known check time. */ }
}
