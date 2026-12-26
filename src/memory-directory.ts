/** A part of JSZip: the entries of an opened archive. The host supplies its bundled copy. */
export interface RepositoryArchive {
    files: Record<string, {name: string; dir: boolean; date?: Date; async(type: 'uint8array'): Promise<Uint8Array>}>;
}

const missing = (name: string) => new DOMException(`${name} was not found`, 'NotFoundError');
const mismatch = (name: string) => new DOMException(`${name} is another kind of entry`, 'TypeMismatchError');
const readOnly = () => new DOMException('This folder is read-only', 'NoModificationAllowedError');

type Folder = Map<string, Folder | File>;

/**
 * A folder handle over files held in memory. Nothing is written to the device or the browser's storage, and every
 * attempt to change it is refused, so a repository from a link can be read by the same code as a folder.
 */
function folderHandle(name: string, folder: Folder): FileSystemDirectoryHandle {
    const child = (key: string) => {
        const entry = folder.get(key);
        return entry && (entry instanceof Map ? directories(entry, key) : fileHandle(entry));
    };
    const handle = {
        kind: 'directory' as const, name,
        async getDirectoryHandle(key: string, {create = false} = {}) {
            const entry = folder.get(key);
            if (!entry) throw create ? readOnly() : missing(key);
            if (!(entry instanceof Map)) throw mismatch(key);
            return directories(entry, key);
        },
        async getFileHandle(key: string, {create = false} = {}) {
            const entry = folder.get(key);
            if (!entry) throw create ? readOnly() : missing(key);
            if (entry instanceof Map) throw mismatch(key);
            return fileHandle(entry);
        },
        async removeEntry() {throw readOnly();},
        async isSameEntry(other: unknown) {return handles.get(folder) === other;},
        async resolve(target: unknown): Promise<string[] | null> {
            const find = (at: Folder, path: string[]): string[] | null => {
                if (handles.get(at) === target) return path;
                for (const [key, entry] of at) {
                    const found = entry instanceof Map ? find(entry, [...path, key]) : files.get(entry) === target ? [...path, key] : null;
                    if (found) return found;
                }
                return null;
            };
            return find(folder, []);
        },
        async queryPermission() {return 'granted' as const;},
        async requestPermission() {return 'granted' as const;},
        async *keys() {yield* folder.keys();},
        async *values() {for (const key of folder.keys()) yield child(key)!;},
        async *entries() {for (const key of folder.keys()) yield [key, child(key)!] as const;},
        [Symbol.asyncIterator]() {return handle.entries();}
    };
    return handle as unknown as FileSystemDirectoryHandle;
}
// One handle for each entry, so that two reads of a folder compare as the same.
const handles = new WeakMap<Folder, FileSystemDirectoryHandle>();
const files = new WeakMap<File, FileSystemFileHandle>();
function directories(folder: Folder, name: string) {
    let handle = handles.get(folder);
    if (!handle) handles.set(folder, handle = folderHandle(name, folder));
    return handle;
}
function fileHandle(file: File) {
    let handle = files.get(file);
    if (!handle) {
        const created = {
            kind: 'file' as const, name: file.name,
            async getFile() {return file;},
            async createWritable() {throw readOnly();},
            async isSameEntry(other: unknown) {return other === created;},
            async queryPermission() {return 'granted' as const;},
            async requestPermission() {return 'granted' as const;}
        } as unknown as FileSystemFileHandle;
        files.set(file, handle = created);
    }
    return handle;
}

const archives = new WeakSet<FileSystemDirectoryHandle>();
/** Whether a repository root came from `openRepositoryArchive`, so it can only be read. */
export const isRepositoryArchive = (root: FileSystemDirectoryHandle) => archives.has(root);

/** The most a repository from a link may hold once unpacked. A small archive can expand without end. */
export const REPOSITORY_ARCHIVE_LIMIT = 32 * 1024 * 1024;
const maxFiles = 5000;

/** Unpacks an archive of a project folder with its `.git` into a read-only folder in memory. */
export async function openRepositoryArchive(name: string, archive: RepositoryArchive,
    {limit = REPOSITORY_ARCHIVE_LIMIT} = {}): Promise<FileSystemDirectoryHandle> {
    const root: Folder = new Map();
    const entries = Object.values(archive.files).filter(entry => !entry.dir);
    if (entries.length > maxFiles) throw new RangeError('The archive holds too many files');
    let size = 0;
    for (const entry of entries) {
        const path = entry.name.split('/');
        const base = path.pop()!;
        if (!base || [...path, base].some(part => !part || part === '.' || part === '..' || /[\\\0]/.test(part))) {
            throw new TypeError('The archive holds an invalid path');
        }
        let folder = root;
        for (const part of path) {
            const next = folder.get(part) ?? new Map();
            if (!(next instanceof Map)) throw new TypeError('The archive holds an invalid path');
            folder.set(part, next);
            folder = next;
        }
        if (folder.has(base)) throw new TypeError('The archive holds an invalid path');
        const bytes = await entry.async('uint8array');
        size += bytes.byteLength;
        if (size > limit) throw new RangeError('The archive is too large');
        folder.set(base, new File([bytes as BlobPart], base, {lastModified: entry.date?.getTime() || 0}));
    }
    const handle = directories(root, name);
    archives.add(handle);
    return handle;
}
