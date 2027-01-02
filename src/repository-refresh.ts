import type {BranchRefs, Repository, Snapshot} from './repository.js';

type ObserverWindow = Window & {FileSystemObserver?: new (callback: () => void) => {
    observe(handle: FileSystemDirectoryHandle, options: {recursive: boolean}): Promise<void>;
    disconnect(): void;
}};
const watchInterval = 2000;

/**
 * Calls `check` every `watchInterval`, when the window regains focus and shortly after a File System Observer reports
 * a change under `root`, one call at a time and never while the page is hidden. Returns the function that stops it.
 */
export function watchRepository(document: Document, root: FileSystemDirectoryHandle, check: (stopped: () => boolean) => Promise<void>) {
    const view = document.defaultView as ObserverWindow;
    let stopped = false;
    let checking = false;
    const run = async () => {
        if (stopped || checking || document.visibilityState === 'hidden') return;
        checking = true;
        try {
            await check(() => stopped);
        } catch {
            // Entries can disappear while another tool writes. The next check reads them again.
        } finally {
            checking = false;
        }
    };
    let soon: number | undefined;
    const schedule = () => {
        if (stopped) return;
        view.clearTimeout(soon);
        soon = view.setTimeout(() => void run(), 300);
    };
    const interval = view.setInterval(() => void run(), watchInterval);
    const onFocus = () => void run();
    view.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    let observer: InstanceType<NonNullable<ObserverWindow['FileSystemObserver']>> | null = null;
    try {
        if (view.FileSystemObserver) {
            observer = new view.FileSystemObserver(schedule);
            observer.observe(root, {recursive: true}).catch(() => {});
        }
    } catch {
        observer = null;
    }
    void run();
    return () => {
        if (stopped) return;
        stopped = true;
        view.clearInterval(interval);
        view.clearTimeout(soon);
        view.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onFocus);
        observer?.disconnect();
    };
}
export const sameRefs = (a: BranchRefs | null, b: BranchRefs) => !!a && a.branch === b.branch && a.head === b.head &&
    a.branches.join('\n') === b.branches.join('\n') && a.originBranches.join('\n') === b.originBranches.join('\n');

/** A selection can be superseded while its read is queued, during I/O, or between retries. */
export async function readRefresh(repository: Pick<Repository, 'read' | 'root'>, project: string | null, options: {
    openProjectPath(root: FileSystemDirectoryHandle): Promise<string | null>;
    repositoryName(root: FileSystemDirectoryHandle): Promise<string | undefined>;
    isCurrent(): boolean;
    changed(error: unknown): boolean;
}) {
    const {isCurrent} = options;
    if (!isCurrent()) return {};
    try {
        project ??= await options.openProjectPath(repository.root);
        if (!isCurrent()) return {};
        const repositoryName = await options.repositoryName(repository.root);
        // A save or a Git command may still be finishing its writes.
        for (let attempt = 1; isCurrent(); attempt++) {
            try {
                const snapshot = await repository.read(project ?? '');
                if (!isCurrent()) return {};
                return {project, repositoryName, snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null};
            } catch (error) {
                if (!isCurrent()) return {};
                if (!options.changed(error) || attempt >= 5) throw error;
                await new Promise(resolve => setTimeout(resolve, 200 * attempt));
            }
        }
        return {};
    } catch (error) {
        if (isCurrent()) throw error;
        return {};
    }
}

/** Branch buttons follow refs even when the tab is hidden. Only a visible panel probes the worktree. */
export async function checkRepository(repository: Pick<Repository, 'refs' | 'probe'>, snapshot: Snapshot | null,
    isCurrent: () => boolean, onRefs?: (refs: BranchRefs) => void) {
    if (!isCurrent()) return;
    if (onRefs) {
        const next = await repository.refs();
        if (!isCurrent()) return;
        onRefs(next);
    }
    if (!snapshot || !isCurrent()) return;
    const probe = await repository.probe(snapshot.scope);
    if (isCurrent() && probe !== 'locked' && probe !== snapshot.probe) return probe;
}
