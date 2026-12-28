import * as git from 'isomorphic-git';

interface FileReader {
    /** `null` where there is no file. */
    stat(path: string): Promise<{size: number; mtimeMs: number} | null>;
    read(path: string): Promise<Uint8Array>;
}

/**
 * Git trusts an index entry whose size and time match the file, unless the entry is not older than the index itself.
 * Writing the index again makes it newer, so an edit within the second of the last index would never be noticed.
 * Like Git, clear the size of such an entry when the contents differ, so that Git always compares them.
 * `replaced` is when the index being replaced was written. Returns `bytes` itself when nothing has to change.
 */
export async function markRacyEntries(bytes: Uint8Array<ArrayBuffer>, replaced: number, files: FileReader): Promise<Uint8Array<ArrayBuffer>> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // isomorphic-git writes version 2. Leave anything else as it is.
    if (bytes.length < 32 || view.getUint32(0) !== 0x44495243 || view.getUint32(4) !== 2) return bytes;
    const since = Math.floor(replaced / 1000);
    const racy: number[] = [];
    for (let entry = 12, left = view.getUint32(8); left > 0; left--) {
        const end = bytes.indexOf(0, entry + 62);
        const time = view.getUint32(entry + 8), size = view.getUint32(entry + 36);
        if (time >= since && size && view.getUint32(entry + 24) >>> 12 === 0o10) {
            const path = new TextDecoder().decode(bytes.subarray(entry + 62, end));
            const stat = await files.stat(path);
            if (stat && stat.size === size && Math.floor(stat.mtimeMs / 1000) === time) {
                const oid = [...bytes.subarray(entry + 40, entry + 60)].map(byte => byte.toString(16).padStart(2, '0')).join('');
                if ((await git.hashBlob({object: await files.read(path)})).oid !== oid) racy.push(entry);
            }
        }
        // Entries are padded with one to eight zero bytes to a multiple of eight.
        entry += Math.floor((end - entry + 8) / 8) * 8;
    }
    if (!racy.length) return bytes;
    const marked = bytes.slice(), target = new DataView(marked.buffer);
    for (const entry of racy) target.setUint32(entry + 36, 0);
    marked.set(new Uint8Array(await crypto.subtle.digest('SHA-1', marked.subarray(0, -20))), marked.length - 20);
    return marked;
}
