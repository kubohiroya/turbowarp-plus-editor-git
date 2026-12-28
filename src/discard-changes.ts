import * as git from 'isomorphic-git';
import {errorCode, GitPanelError, pathParts} from './filesystem.js';
import type {createReadOnlyFs} from './filesystem.js';
import type {createMutationFs} from './mutation-fs.js';
import {extensionsManifestName, readProjectFiles, type ProjectFileKind} from './project-files.js';

/** Why the changes of one file cannot be discarded: its part in the project, its mode, or a folder in its place. */
export type DiscardRefusal = ProjectFileKind | 'mode' | 'folder';
export interface DiscardFile {
    path: string;
    /** The file's blob in the last commit, in the index and in the work tree; `null` where it does not exist. */
    head: string | null;
    index: string | null;
    worktree: string | null;
    /** Whether the project uses the file, so an open project has to be read again. */
    project: boolean;
}
/** Going back to the last commit. A file without `head` is deleted, and nothing keeps its contents. */
export interface DiscardPlan {
    branch: string | null;
    head: string | null;
    files: DiscardFile[];
    refused: {path: string; reason: DiscardRefusal}[];
}
export type GitOptions = {fs: Pick<ReturnType<typeof createReadOnlyFs>, 'promises'> | ReturnType<typeof createMutationFs>['fs'];
    dir: string; gitdir: string; cache: object};
type Version = {oid: string; mode: number};

const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const projectFile = 'project.source.json';
const missing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '');

export interface Recorded {
    branch: string | null;
    head: string | null;
    committed: ReadonlyMap<string, Version>;
    staged: ReadonlyMap<string, Version>;
}
/** The files of the last commit and of the index. */
export async function readRecorded(options: GitOptions): Promise<Recorded> {
    const branch = await git.currentBranch(options) || null;
    const head = await git.resolveRef({...options, ref: 'HEAD'}).catch(error => {
        if (errorCode(error) === 'NotFoundError') return null;
        throw error;
    });
    const committed = new Map<string, Version>(), staged = new Map<string, Version>();
    await git.walk({...options, trees: [git.TREE({ref: head ?? emptyTree}), git.STAGE()], map: async (path, entries) => {
        if (path === '.') return;
        for (const [index, entry] of entries.entries()) {
            if (entry && await entry.type() !== 'tree') (index ? staged : committed).set(path, {oid: await entry.oid(), mode: await entry.mode()});
        }
    }});
    return {branch, head, committed, staged};
}

/** Use the same reading for the confirmation and for applying it. Paths without a change are in neither list. */
export async function planDiscard(options: GitOptions, paths: readonly string[]): Promise<DiscardPlan> {
    for (const path of paths) {
        const parts = pathParts(path);
        if (!parts.length || parts.join('/') !== path || parts.some(part => part.toLowerCase() === '.git' || /[\\\x00-\x1f\x7f]/u.test(part)))
            throw new GitPanelError('invalid');
    }
    const read = async (path: string) => {
        try {return await options.fs.promises.readFile('/' + path) as Uint8Array;}
        catch (error) {if (missing(error)) return null; throw error;}
    };
    const stat = async (path: string) => {
        try {return await options.fs.promises.stat('/' + path);}
        catch (error) {if (missing(error)) return null; throw error;}
    };
    const {branch, head, committed, staged} = await readRecorded(options);

    const text = async (path: string, current: boolean) => {
        const bytes = current ? await read(path) : null;
        if (bytes) return new TextDecoder().decode(bytes);
        const version = committed.get(path);
        return version ? new TextDecoder().decode((await git.readBlob({...options, oid: version.oid})).blob) : null;
    };
    const folders = new Map<string, Promise<{current: ReturnType<typeof readProjectFiles>; previous: ReturnType<typeof readProjectFiles>} | null>>();
    const readFolder = async (prefix: string) => {
        if (!committed.has(prefix + projectFile) && !staged.has(prefix + projectFile) && !(await stat(prefix + projectFile))?.isFile()) return null;
        // A project file that another tool deleted counts as it was committed, since that is what it goes back to.
        const version = async (current: boolean) => {
            const manifest = await text(prefix + 'sb3-source.json', current);
            return readProjectFiles({manifest, project: await text(prefix + projectFile, current),
                extensions: await text(prefix + extensionsManifestName(manifest), current)});
        };
        const current = await version(true);
        return {current, previous: committed.has(prefix + projectFile) ? await version(false) : current};
    };
    /** The project folders that hold the file, with its path in each. */
    const projects = async (path: string) => {
        const parts = pathParts(path), found = [];
        for (let depth = 0; depth < parts.length; depth++) {
            const prefix = parts.slice(0, depth).map(part => part + '/').join('');
            if (!folders.has(prefix)) folders.set(prefix, readFolder(prefix));
            const folder = await folders.get(prefix);
            if (folder) found.push({...folder, relative: path.slice(prefix.length)});
        }
        return found;
    };

    const files: DiscardFile[] = [], refused: DiscardPlan['refused'] = [];
    for (const path of [...new Set(paths)].sort()) {
        const before = committed.get(path), index = staged.get(path);
        if ((await stat(path))?.isDirectory()) {refused.push({path, reason: 'folder'}); continue;}
        const bytes = await read(path);
        const worktree = bytes && (await git.hashBlob({object: bytes})).oid;
        if (before?.oid === index?.oid && before?.mode === index?.mode && (before?.oid ?? null) === worktree) continue;
        const refuse = async (): Promise<DiscardRefusal | null> => {
            // The browser cannot see or write executable bits and links.
            if ([before, index].some(version => version && version.mode !== 0o100644)) return 'mode';
            const parts = pathParts(path).slice(0, -1);
            for (let depth = 1; depth <= parts.length; depth++) {
                const parent = parts.slice(0, depth).join('/');
                // A file in the folder's place, or a repository of its own.
                if (before ? (await stat(parent))?.isFile() : await stat(parent + '/.git')) return 'folder';
            }
            for (const {current, previous, relative} of await projects(path)) {
                const now = current.kind(relative), kind = now ?? previous.kind(relative);
                if (!kind) continue;
                if (kind === 'state') {
                    // Its text can go back. Whether the file exists has to agree with the project data, which stays as it is.
                    if (before && worktree) continue;
                    if (before ? current.usesStates : current.usesStates === false) continue;
                    return kind;
                }
                // The one exception: a file the project still needs, deleted by another tool.
                if (before && !worktree && now && now !== 'unreadable') continue;
                return kind;
            }
            return null;
        };
        const reason = await refuse();
        if (reason) refused.push({path, reason});
        else files.push({path, head: before?.oid ?? null, index: index?.oid ?? null, worktree,
            project: (await projects(path)).some(({current, relative}) => current.kind(relative) !== null)});
    }
    return {branch, head, files, refused};
}
