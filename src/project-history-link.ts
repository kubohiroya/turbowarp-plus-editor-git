import {openRepositoryArchive} from './memory-directory.js';
import type {RepositoryArchive} from './memory-directory.js';

/** The query parameter that names the history of `project_url`: a ZIP of its project folder with `.git`. */
export const PROJECT_HISTORY_PARAMETER = 'history_url';

export interface ProjectHistoryLinkPorts {
    /** The page's address. */
    page: string;
    /** The host's project state: `SHOWING_…` once a project is shown and `ERROR` when it could not be loaded. */
    projectState(): string;
    subscribe(listener: () => void): () => void;
    /** Reads a URL the same way the host reads `project_url`. */
    fetchProject(url: string): Promise<Response>;
    zip: {loadAsync(data: ArrayBuffer): Promise<RepositoryArchive>};
    /** Shows the repository in the host's Git panel, as `showRepository` does. */
    show(root: FileSystemDirectoryHandle): Promise<boolean>;
}

/**
 * Reads a link that opens `project_url` with its history. Both must come from the page's own site: a history names
 * authors, dates and messages that the page would present as the project's record, so a stranger's link cannot supply it.
 * @returns `null` when the link asks for no history. Throws when it asks for one that cannot be shown.
 */
export function readProjectHistoryLink(page: string): URL | null {
    const url = new URL(page);
    const histories = url.searchParams.getAll(PROJECT_HISTORY_PARAMETER);
    if (!histories.length) return null;
    const projects = url.searchParams.getAll('project_url');
    if (histories.length !== 1 || projects.length !== 1) throw new TypeError('Expected one project_url and one history_url');
    const [history, project] = [histories[0], projects[0]].map(value => new URL(value));
    for (const address of [history, project]) {
        if (address.origin !== url.origin || address.username || address.password) {
            throw new TypeError('Expected a project and a history of this site');
        }
    }
    return history;
}

/** The archive's file name, which the panel shows as the name of the repository. */
const repositoryName = (url: URL) => decodeURIComponent(url.pathname.split('/').pop() || 'project').replace(/\.zip$/i, '');

/**
 * Shows the history that `history_url` names in the Git panel, once the linked project is on screen. The history is
 * held in memory and can only be read.
 * @returns Something to dispose. It does nothing for a link without `history_url`.
 */
export function attachProjectHistoryLink(ports: ProjectHistoryLinkPorts): {dispose(): void} {
    if (!new URL(ports.page).searchParams.has(PROJECT_HISTORY_PARAMETER)) return {dispose() {}};
    const read = async () => {
        const url = readProjectHistoryLink(ports.page)!;
        const response = await ports.fetchProject(url.href);
        if (!response.ok) throw new Error(`Could not read ${url.href}: status ${response.status}`);
        return openRepositoryArchive(repositoryName(url), await ports.zip.loadAsync(await response.arrayBuffer()));
    };
    // The project stays usable without its history, so a failure is only recorded.
    const history = read().catch(error => {console.error(error); return null;});
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const stop = () => {active = false; unsubscribe?.(); unsubscribe = undefined;};
    const update = () => {
        if (!active) return;
        const state = ports.projectState();
        if (state !== 'ERROR' && !state.startsWith('SHOWING_')) return;
        unsubscribe?.();
        unsubscribe = undefined;
        if (state === 'ERROR') return stop();
        void history.then(async root => {
            if (!active) return;
            stop();
            if (root) await ports.show(root);
        }).catch(error => console.error(error));
    };
    unsubscribe = ports.subscribe(update);
    update();
    return {dispose: stop};
}
