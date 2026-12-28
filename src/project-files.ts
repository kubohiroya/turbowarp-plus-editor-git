// The rule for which files make up a project folder. It has no dependencies, so other packages can use the same rule.

/** The text of the files that describe one version of a project folder; `null` for a missing file. */
export interface ProjectFolderVersion {
    project: string | null;
    manifest: string | null;
    /** The file that `extensionsManifestName(manifest)` names. */
    extensions: string | null;
}
/**
 * - `data`: the project data and the lists that go with it
 * - `asset`, `extension`: a file the project uses
 * - `state`: a document in `actor-states/`; every file there belongs to the project
 * - `unreadable`: a file in the folders of assets and extensions, while it cannot be told which of them are used
 */
export type ProjectFileKind = 'data' | 'asset' | 'extension' | 'state' | 'unreadable';

const projectName = 'project.source.json', manifestName = 'sb3-source.json', paletteName = 'block-palette.json';
const stateReference = 'directory:actor-states';
const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);

function parse(text: string | null) {
    if (text === null) return null;
    try {
        const value: unknown = JSON.parse(text);
        return isRecord(value) ? value : null;
    } catch {
        return null;
    }
}
const named = (manifest: Record<string, unknown> | null, key: string, fallback: string) => {
    const value = manifest?.[key];
    return typeof value === 'string' && value ? value.replace(/^\/+|\/+$/gu, '') : fallback;
};
export const extensionsManifestName = (manifest: string | null) =>
    named(parse(manifest), 'embeddedExtensions', 'embedded-extensions.json');

/**
 * What a file is to one version of a project, by its path relative to the project folder; `null` for a file the project
 * does not use, such as a README or an unused asset. `usesStates` tells whether the project refers to `actor-states/`,
 * and is `null` when that cannot be read.
 */
export function readProjectFiles(version: ProjectFolderVersion) {
    const manifest = parse(version.manifest), project = parse(version.project), extensions = parse(version.extensions);
    const data = new Set([projectName, manifestName, paletteName, 'embedded-extensions.json',
        named(manifest, 'embeddedExtensions', 'embedded-extensions.json'), named(manifest, 'blockPalette', paletteName)]);
    const assets = named(manifest, 'assetsDirectory', 'assets');
    // The folders whose files cannot be told apart, since a file that lists them is missing or broken.
    const unclear = [...!manifest || !Array.isArray(project?.targets) ? [assets, 'assets'] : [],
        ...!Array.isArray(extensions?.extensions) ? ['extensions'] : []];
    const used = new Map<string, ProjectFileKind>();
    if (Array.isArray(manifest?.archiveEntries)) {
        for (const name of manifest.archiveEntries) if (typeof name === 'string') used.set(`${assets}/${name}`, 'asset');
    }
    // Costumes, sounds and fonts all name their asset the same way, wherever the project lists them.
    const pending: unknown[] = [project];
    while (pending.length) {
        const value = pending.pop();
        if (Array.isArray(value)) for (const item of value) pending.push(item);
        else if (isRecord(value)) {
            if (typeof value.md5ext === 'string') used.set(`${assets}/${value.md5ext}`, 'asset');
            if (typeof value.assetId === 'string' && typeof value.dataFormat === 'string')
                used.set(`${assets}/${value.assetId}.${value.dataFormat}`, 'asset');
            for (const item of Object.values(value)) pending.push(item);
        }
    }
    for (const entry of Array.isArray(extensions?.extensions) ? extensions.extensions : []) {
        if (!isRecord(entry)) continue;
        if (typeof entry.path === 'string') used.set(entry.path, 'extension');
        const api = isRecord(entry.source) ? entry.source.apiManifest : undefined;
        if (isRecord(api) && typeof api.path === 'string') used.set(api.path, 'extension');
    }
    const storage = isRecord(project?.extensionStorage) ? project.extensionStorage.twplusactorstate : undefined;
    return {
        usesStates: project ? isRecord(storage) && storage.files === stateReference : null,
        kind(path: string): ProjectFileKind | null {
            if (data.has(path)) return 'data';
            if (path.startsWith('actor-states/')) return 'state';
            const kind = used.get(path);
            if (kind) return kind;
            return unclear.some(folder => path.startsWith(folder + '/')) ? 'unreadable' : null;
        }
    };
}
