// SPDX-License-Identifier: MPL-2.0
import * as git from 'isomorphic-git';
import {GitPanelError} from './filesystem.js';
import {lockInitialRepository} from './initial-commit-directory.js';
import {createInitialCommitFs} from './initial-commit-fs.js';

const branch = 'main';
const missing = (error: unknown) => (error as DOMException)?.name === 'NotFoundError';

async function hasEntry(root: FileSystemDirectoryHandle, name: string) {
    for (const read of [() => root.getDirectoryHandle(name), () => root.getFileHandle(name)]) {
        try {
            await read();
            return true;
        } catch (error) {
            if (!missing(error) && (error as DOMException)?.name !== 'TypeMismatchError') throw error;
        }
    }
    return false;
}

async function writeBytes(handle: FileSystemFileHandle, bytes: Uint8Array<ArrayBuffer>) {
    const writer = await handle.createWritable();
    try {
        await writer.write(bytes);
        await writer.close();
    } catch (error) {
        await writer.abort().catch(() => {});
        throw error;
    }
}

/**
 * Turns `root` into an empty Git repository: `.git` with the branch `main` and no commits, remote or Git config of
 * its own, as `git init` does. The files already in `root` stay as they are and are not staged; the first commit is
 * made from the Git panel. Refuses with `exists` when `root` already has a `.git` entry, and removes its partial
 * `.git` again when writing it fails.
 */
export async function initializeLocalRepository(root: FileSystemDirectoryHandle, {signal}: {signal?: AbortSignal} = {}):
    Promise<{branch: typeof branch}> {
    signal?.throwIfAborted();
    const {fs, entries} = createInitialCommitFs();
    await git.init({fs, dir: '/', gitdir: '/.git', defaultBranch: branch});
    // Directories come first; HEAD last, so a folder without HEAD is never taken for a repository.
    const weight = ({path, bytes}: {path: string; bytes: Uint8Array | null}) =>
        bytes === null ? 0 : path === '/.git/HEAD' ? 2 : 1;
    const snapshot = entries().filter(entry => entry.path !== '/.git')
        .sort((left, right) => weight(left) - weight(right) || left.path.split('/').length - right.path.split('/').length);
    return lockInitialRepository(async () => {
        signal?.throwIfAborted();
        if (await hasEntry(root, '.git')) throw new GitPanelError('exists');
        const gitDirectory = await root.getDirectoryHandle('.git', {create: true});
        const handles = new Map<string, FileSystemDirectoryHandle>([['/.git', gitDirectory]]);
        try {
            for (const {path, bytes} of snapshot) {
                signal?.throwIfAborted();
                const split = path.lastIndexOf('/');
                const parent = handles.get(path.slice(0, split));
                if (!parent) throw new GitPanelError('invalid');
                const name = path.slice(split + 1);
                if (bytes === null) handles.set(path, await parent.getDirectoryHandle(name, {create: true}));
                else await writeBytes(await parent.getFileHandle(name, {create: true}), bytes);
            }
        } catch (error) {
            await root.removeEntry('.git', {recursive: true}).catch(() => {});
            throw error;
        }
        return {branch};
    }, signal);
}
