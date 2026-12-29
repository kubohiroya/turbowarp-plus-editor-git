import * as git from 'isomorphic-git';
import {errorCode, GitPanelError} from './filesystem.js';
import {withGitMutationLock} from './local-operations.js';
import {createMutationFs} from './mutation-fs.js';
import {remoteCheckPath} from './remote-check.js';
import {remoteUrl} from './smart-http.js';

/** What was read from the previous origin, or sent to it. It says nothing about another one. */
const originRefs = ['refs/remotes/origin', 'refs/pull/origin', 'refs/tw-plus/sent'];

/**
 * The normalized GitHub HTTPS address in what a person pasted: the page's address, with or without `.git` or a slash at
 * the end. Null for anything else, such as SSH, another site, or an address with a user name or a token in it.
 */
export function originInput(value: string): string | null {
    try {return remoteUrl(value.trim().replace(/\/+$/u, ''));} catch {return null;}
}

/**
 * Points `origin` of the granted repository at `to`, or removes it with `to: null`, as `git remote set-url` and
 * `git remote remove` do. `from` is the address the person saw; a different one is left alone (`changed`). With it go
 * the remote-tracking branches, the record of what was sent, and the settings that let local branches follow the
 * previous origin. Commits, local branches, files and other remotes stay. Nothing is sent to GitHub.
 */
export function writeOrigin(root: FileSystemDirectoryHandle, {from, to}: {from: string | undefined; to: string | null},
    guard: () => void) {
    return withGitMutationLock(async () => {
        guard();
        const next = to === null ? null : remoteUrl(to);
        const transaction = createMutationFs(root, false, true);
        const {promises: fs} = transaction.fs;
        const options = {fs: transaction.fs, dir: '/', gitdir: '/.git', cache: {}};
        const read = (path: string) => git.getConfig({...options, path});
        const present = await read('remote.origin.url') as string | undefined;
        if ((present || undefined) !== (from || undefined)) throw new GitPanelError('changed');
        if (next === null && !present) return;
        if (present) {
            for (const prefix of originRefs) {
                for (const name of await git.listRefs({...options, filepath: prefix}))
                    await git.deleteRef({...options, ref: `${prefix}/${name}`});
                await removeFolders(`/.git/${prefix}`);
            }
            await fs.unlink(remoteCheckPath).catch(error => {if (errorCode(error) !== 'ENOENT') throw error;});
            for (const branch of await git.listBranches(options)) {
                if (await read(`branch.${branch}.remote`) !== 'origin') continue;
                for (const key of ['remote', 'merge']) if (await read(`branch.${branch}.${key}`) !== undefined)
                    await git.setConfig({...options, path: `branch.${branch}.${key}`, value: undefined});
            }
        }
        if (next === null) await git.deleteRemote({...options, remote: 'origin'});
        else if (!present) await git.addRemote({...options, remote: 'origin', url: next, force: true});
        else {
            await git.setConfig({...options, path: 'remote.origin.url', value: next});
            // Another program would go on sending to the previous place.
            if (await read('remote.origin.pushurl') !== undefined)
                await git.setConfig({...options, path: 'remote.origin.pushurl', value: undefined});
        }
        await transaction.commit(guard);

        // An empty folder left in place of a branch would block a branch of that name on the new origin.
        async function removeFolders(path: string): Promise<void> {
            let names: string[];
            try {names = await fs.readdir(path);}
            catch (error) {if (['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '')) return; throw error;}
            for (const name of names) await removeFolders(`${path}/${name}`);
            if (!(await fs.readdir(path)).length) await fs.rmdir(path);
        }
    });
}
