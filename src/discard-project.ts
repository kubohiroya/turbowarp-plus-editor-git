import * as git from 'isomorphic-git';
import {errorCode, GitPanelError} from './filesystem.js';
import {readRecorded, type GitOptions, type Recorded} from './discard-changes.js';
import {composeManifest, composeProject, projectElements} from './partial-project.js';
import {definitionDefault, organizeProjectChanges, type ProjectChangeList} from './project-change-model.js';
import {extensionsManifestName, readProjectFiles} from './project-files.js';
import {projectAssetNames} from './project-folder-merge.js';
import {equal, isRecord, parseProjectSource} from './project-source-patch.js';
import {formatProjectSource, parseSourceProject, type SourceTarget} from './project-source-merge.js';
import {assetsDirectoryParts} from './project-asset-paths.js';
import {projectScope, projectVersionFile} from './project-version.js';
import {actorStateDirectory, isActorStatePath} from './version-files.js';

export interface ProjectDiscardFile {
    path: string;
    /** The file's blob in the last commit, in the index and in the work tree; `null` where it does not exist. */
    head: string | null;
    index: string | null;
    worktree: string | null;
    /** The blob the work tree gets, `null` to delete the file. */
    after: string | null;
    /** The bytes of `after` where the last commit does not have them. */
    content?: Uint8Array;
}
/** Going back to the last commit with the project, or with selected rows of it, as one step. */
export interface ProjectDiscardPlan {
    branch: string;
    head: string;
    folder: string;
    files: ProjectDiscardFile[];
    /** Names of variables, lists and messages that come back because the restored code uses them. */
    definitions: string[];
    /** The extension settings go back although they were not selected, because the restored code needs them. */
    addedExtensions: boolean;
}
export interface ProjectRows {list: ProjectChangeList; keys: ReadonlySet<string>}
type Validate = (files: Map<string, Uint8Array<ArrayBuffer>>) => void;

const missing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes(errorCode(error) ?? '');
const decode = (bytes: Uint8Array | null) => bytes && new TextDecoder().decode(bytes);
const encode = (text: string) => new TextEncoder().encode(text);
const hash = async (bytes: Uint8Array) => (await git.hashBlob({object: bytes})).oid;
const reader = (options: GitOptions) => async (path: string) => {
    try {return await options.fs.promises.readFile('/' + path) as Uint8Array;}
    catch (error) {if (missing(error)) return null; throw error;}
};

/**
 * What going back to the last commit would write. Without `rows` the project's files go back together. With them, only
 * those rows do: the project file is composed as for a commit of rows, with the two versions in each other's place.
 * `changed` are the paths that differ from the last commit, untracked files included.
 */
export async function planProjectDiscard(options: GitOptions, folder: string, changed: readonly string[], rows?: ProjectRows,
    validate?: Validate): Promise<ProjectDiscardPlan> {
    const scope = projectScope(folder), prefix = scope ? scope + '/' : '';
    const recorded = await readRecorded(options);
    const {branch, head, committed, staged} = recorded;
    if (!branch) throw new GitPanelError('unsupported');
    if (!head || !committed.has(prefix + 'project.source.json')) throw new GitPanelError('versionMissing');
    const read = reader(options);
    const old = async (path: string) => {
        const entry = committed.get(path);
        return entry ? (await git.readBlob({...options, oid: entry.oid})).blob : null;
    };
    const version = async (load: typeof read) => {
        const manifest = decode(await load(prefix + 'sb3-source.json'));
        return {manifest, project: decode(await load(prefix + 'project.source.json')),
            extensions: decode(await load(prefix + extensionsManifestName(manifest)))};
    };
    const now = await version(read), then = await version(old);
    const current = readProjectFiles(now), previous = readProjectFiles(then);
    /** Which file of the project a path is, in either version; a file that cannot be told apart is not one. */
    const kind = (path: string) => {
        if (!path.startsWith(prefix)) return null;
        const relative = path.slice(prefix.length), used = current.kind(relative);
        return used && used !== 'unreadable' ? used : previous.kind(relative);
    };
    const states = async () => {
        const names = await options.fs.promises.readdir('/' + prefix + actorStateDirectory).catch(error => {
            if (missing(error)) return [];
            throw error;
        }) as string[];
        // Every document there joins the project, also one that Git ignores.
        return names.map(name => actorStateDirectory + '/' + name).filter(isActorStatePath).map(path => prefix + path);
    };
    const projectPaths = [...new Set([...changed, ...await states()])].filter(path => kind(path));

    /** The new bytes by path; `null` deletes the file, and `undefined` takes the last commit's version. */
    const results = new Map<string, Uint8Array | null | undefined>();
    let definitions: string[] = [], addedExtensions = false;
    if (!rows) for (const path of projectPaths) results.set(path, undefined);
    else {
        if (now.project === null || then.project === null) throw new GitPanelError('changed');
        const directory = (manifest: string | null) => (assetsDirectoryParts(manifest) ?? ['assets']).join('/');
        const assetsNow = directory(now.manifest), assetsThen = directory(then.manifest);
        const reversed = organizeProjectChanges({folder, before: parseProjectSource(now.project), after: parseProjectSource(then.project),
            assetsDirectory: {before: assetsNow, after: assetsThen}, files: changed.map(path => ({path, group: 'unstaged' as const}))});
        const partial = composeProject(now.project, then.project, reversed, rows.keys);
        if (partial.problems.length) throw new GitPanelError('discardIncomplete');
        ({definitions, addedExtensions} = partial);
        const text = withValues(partial.text, now.project, then.project, rows.keys);
        const project = prefix + 'project.source.json';
        const same = (a: string, b: string) => equal(JSON.parse(a), JSON.parse(b));
        if (same(text, then.project)) results.set(project, undefined);
        else if (!same(text, now.project)) results.set(project, encode(text));

        const selected = new Set(projectElements(rows.list).filter(element => rows.keys.has(element.key))
            .flatMap(element => element.files.map(file => file.path)));
        const assets = new Set([...partial.assets, ...sharedAssets(text)]), baseAssets = new Set([...partial.baseAssets, ...sharedAssets(now.project)]);
        for (const name of new Set([...assets, ...baseAssets])) {
            const path = `${prefix}${assetsNow}/${name}`, source = `${prefix}${assetsThen}/${name}`;
            const present = await read(path) !== null, known = committed.has(source);
            if (assets.has(name)) {
                // An asset file edited in place goes back with its row.
                if (present && !(known && selected.has(path))) continue;
                if (!known) throw new GitPanelError('discardIncomplete');
                results.set(path, path === source ? undefined : await old(source));
            } else if (present && !committed.has(path)) results.set(path, null);
        }
        if (now.manifest !== null && then.manifest !== null) {
            const composed = composeManifest(now.manifest, then.manifest, assets,
                new Set([...baseAssets, ...projectAssetNames(parseSourceProject(then.project)), ...sharedAssets(then.project)]));
            if (composed !== now.manifest) results.set(prefix + 'sb3-source.json', same(composed, then.manifest) ? undefined : encode(composed));
        }
        if (partial.extensions) {
            const lists = [now.manifest, then.manifest].map(manifest => prefix + extensionsManifestName(manifest));
            const usesStates = readProjectFiles({...now, project: text}).usesStates;
            for (const path of projectPaths) {
                if (lists.includes(path) || kind(path) === 'extension') results.set(path, undefined);
                // Whether the documents exist has to agree with the project data; their text is a change of its own.
                else if (kind(path) === 'state' && usesStates !== current.usesStates &&
                    (await read(path) === null) !== !committed.has(path)) results.set(path, undefined);
            }
        }
    }

    const files: ProjectDiscardFile[] = [];
    for (const [path, content] of [...results].sort(([a], [b]) => a < b ? -1 : 1)) {
        const before = committed.get(path), index = staged.get(path);
        const bytes = await read(path);
        const worktree = bytes && await hash(bytes);
        const after = content === undefined ? before?.oid ?? null : content && await hash(content);
        if (after === worktree && (content !== undefined || index?.oid === before?.oid && index?.mode === before?.mode)) continue;
        // The browser cannot see or write executable bits and links.
        if ([before, index].some(entry => entry && entry.mode !== 0o100644)) throw new GitPanelError('unsupported');
        files.push({path, head: before?.oid ?? null, index: index?.oid ?? null, worktree, after,
            ...content && after !== before?.oid ? {content} : {}});
    }
    if (rows && validate) await assertOpens(options, prefix, recorded, projectPaths, files, validate);
    return {branch, head, folder, files, definitions, addedExtensions};
}

/**
 * A variable or list that comes back has the last commit's contents, since the working copy has none to keep. One that
 * the last commit does not have is emptied when its contents are discarded.
 */
function withValues(text: string, now: string, then: string, keys: ReadonlySet<string>) {
    const project = parseSourceProject(text)!;
    const key = (target: SourceTarget) => target.isStage ? 'stage' : 'sprite:' + target.name;
    const targets = (source: string) => new Map(parseSourceProject(source)!.targets.map(target => [key(target), target]));
    const current = targets(now), previous = targets(then);
    for (const target of project.targets) for (const name of ['variables', 'lists']) {
        const entries = target[name];
        if (!isRecord(entries)) continue;
        const of = (source: Map<string, SourceTarget>) => {
            const value = source.get(key(target))?.[name];
            return isRecord(value) ? value : {};
        };
        const kept = of(current), old = of(previous);
        for (const [id, entry] of Object.entries(entries)) {
            if (!Array.isArray(entry)) continue;
            const before = old[id];
            if (!Object.hasOwn(kept, id) && Array.isArray(before)) entry[1] = structuredClone(before[1]);
            else if (Object.hasOwn(kept, id) && before === undefined && current.has(key(target)) && previous.has(key(target)) &&
                keys.has(JSON.stringify([key(target), 'values', '']))) entry[1] = definitionDefault(name);
        }
    }
    return formatProjectSource(project);
}

/** Asset file names that the project uses outside its stage and sprites, such as fonts. */
function sharedAssets(text: string) {
    const names = new Set<string>();
    const {targets: _, ...rest} = parseSourceProject(text)!;
    const pending: unknown[] = [rest];
    while (pending.length) {
        const value = pending.pop();
        if (Array.isArray(value)) pending.push(...value);
        else if (isRecord(value)) {
            if (typeof value.md5ext === 'string') names.add(value.md5ext);
            pending.push(...Object.values(value));
        }
    }
    return names;
}

/** Refuses a result that does not open, unless the project does not open as it is either. */
async function assertOpens(options: GitOptions, prefix: string, {committed}: Recorded, changed: readonly string[],
    files: readonly ProjectDiscardFile[], validate: Validate) {
    const version = new Map<string, Uint8Array<ArrayBuffer>>();
    const read = reader(options);
    for (const path of new Set([...committed.keys(), ...changed])) {
        if (!path.startsWith(prefix) || !projectVersionFile(path.slice(prefix.length))) continue;
        const bytes = await read(path);
        if (bytes) version.set(path.slice(prefix.length), Uint8Array.from(bytes));
    }
    try {validate(new Map(version));} catch {return;}
    for (const {path, after, content} of files) {
        const relative = path.slice(prefix.length);
        if (!after) version.delete(relative);
        else version.set(relative, Uint8Array.from(content ?? (await git.readBlob({...options, oid: after})).blob));
    }
    try {validate(version);} catch {throw new GitPanelError('discardIncomplete');}
}

/**
 * What `discardProject` replaced last. It is a commit on top of HEAD that no branch has, so `git gc` keeps it and a push
 * leaves it out. Its message lists the files, and its tree holds their contents under numbers.
 */
export const discardedRef = 'refs/tw-plus/discarded';
export interface DiscardUndo {
    oid: string;
    folder: string;
    /** `before` is brought back over `after`; `null` where the file does not exist. */
    files: {path: string; before: string | null; after: string | null}[];
}

/** Keeps the work tree's versions of the plan's files. Called before any of them is replaced. */
export async function keepDiscarded(options: GitOptions, plan: ProjectDiscardPlan) {
    const read = reader(options), oids = new Set<string>();
    for (const {path, worktree} of plan.files) {
        if (!worktree) continue;
        const bytes = await read(path);
        if (!bytes || await git.writeBlob({...options, blob: bytes}) !== worktree) throw new GitPanelError('changed');
        oids.add(worktree);
    }
    const tree = await git.writeTree({...options, tree: [...oids].map((oid, index) =>
        ({mode: '100644', path: String(index), oid, type: 'blob' as const}))});
    const person = {name: 'TurboWarp Plus Editor', email: 'noreply@localhost', timestamp: Math.floor(Date.now() / 1000), timezoneOffset: 0};
    const value = await git.writeCommit({...options, commit: {tree, parent: [plan.head], author: person, committer: person,
        message: 'Discarded project changes\n\n' + JSON.stringify({version: 1, folder: plan.folder,
            files: plan.files.map(({path, worktree, after}) => ({path, before: worktree, after}))}) + '\n'}});
    await git.writeRef({...options, ref: discardedRef, value, force: true});
}

/** The last discarded state, while HEAD and every file are still as discarding left them; `null` otherwise. */
export async function readDiscardUndo(options: GitOptions): Promise<DiscardUndo | null> {
    const resolve = (ref: string) => git.resolveRef({...options, ref}).catch(error => {
        if (errorCode(error) === 'NotFoundError') return null;
        throw error;
    });
    const oid = await resolve(discardedRef);
    if (!oid) return null;
    const {commit} = await git.readCommit({...options, oid});
    if (commit.parent[0] !== await resolve('HEAD')) return null;
    let kept: unknown;
    try {kept = JSON.parse(commit.message.slice(commit.message.indexOf('\n\n') + 2));} catch {return null;}
    if (!isRecord(kept) || kept.version !== 1 || typeof kept.folder !== 'string' || !Array.isArray(kept.files)) return null;
    const scope = projectScope(kept.folder), prefix = scope ? scope + '/' : '';
    const known = new Set((await git.readTree({...options, oid: commit.tree})).tree.map(entry => entry.oid));
    const files: DiscardUndo['files'] = [];
    const read = reader(options);
    for (const file of kept.files) {
        const isOid = (value: unknown) => value === null || typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
        if (!isRecord(file) || typeof file.path !== 'string' || !isOid(file.before) || !isOid(file.after)) return null;
        const {path, before, after} = file as unknown as DiscardUndo['files'][number];
        if (!path.startsWith(prefix) || path.split('/').some(part => ['', '.', '..', '.git'].includes(part.toLowerCase())) ||
            before && !known.has(before)) return null;
        const bytes = await read(path);
        if ((bytes && await hash(bytes)) !== after) return null;
        files.push({path, before, after});
    }
    return files.length ? {oid, folder: kept.folder, files} : null;
}
