import {openProjectComparison} from './project-comparison.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';

/** The query parameter that names the version to compare `project_url` with. */
export const PROJECT_COMPARISON_PARAMETER = 'compare_url';

/** The part of JSZip this module reads; the host supplies its bundled copy. */
export interface ProjectComparisonZip {
    loadAsync(data: ArrayBuffer): Promise<{file(name: string): {async(type: 'string'): Promise<string>} | null}>;
}
export interface ProjectComparisonLinkPorts {
    /** The page's query string. */
    search: string;
    /** The host's project state: `SHOWING_…` once a project is shown and `ERROR` when it could not be loaded. */
    projectState(): string;
    subscribe(listener: () => void): () => void;
    /** Reads a project URL the same way the host reads `project_url`. */
    fetchProject(url: string): Promise<Response>;
    zip: ProjectComparisonZip;
    renderBlock: ProjectBlockRenderer;
    locale?: string;
}
export interface ProjectComparisonLink {
    before: URL;
    after: URL;
}

const loopback = ['127.0.0.1', 'localhost', '[::1]'];

function projectURL(value: string) {
    const url = new URL(value);
    if (url.username || url.password ||
        !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback.includes(url.hostname)))) {
        throw new TypeError('Expected an HTTPS project URL');
    }
    return url;
}

/**
 * Reads a link that opens `project_url` and compares it with `compare_url`.
 * @returns `null` when the link asks for no comparison. Throws when it asks for one it cannot name.
 */
export function readProjectComparisonLink(search: string): ProjectComparisonLink | null {
    const query = new URLSearchParams(search);
    const before = query.getAll(PROJECT_COMPARISON_PARAMETER);
    if (!before.length) return null;
    const after = query.getAll('project_url');
    if (before.length !== 1 || after.length !== 1) throw new TypeError('Expected one project_url and one compare_url');
    return {before: projectURL(before[0]), after: projectURL(after[0])};
}

const words = (locale: string) => locale.startsWith('ja') ? {
    title: '作品の変更を見比べる',
    versions: (before: string, after: string) => `変更前: ${before} ／ 変更後: ${after}（いま開いている作品）`,
    section: 'ブロックと設定の変更',
    open: '作品を見る',
    failed: '比べる作品を読み込めませんでした。リンクのURL、通信状態、配信元のアクセス許可（CORS）を確認してください。'
} : {
    title: 'Compare Project Versions',
    versions: (before: string, after: string) => `Before: ${before} / After: ${after} (the open project)`,
    section: 'Changes to blocks and settings',
    open: 'View Project',
    failed: 'The projects could not be loaded for comparison. Check the URLs in the link, your connection and the server’s access permissions (CORS).'
};

function fileName(url: URL) {
    const name = url.pathname.split('/').filter(Boolean).pop() ?? url.hostname;
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}

/** The `project.json` text of an SB3, or of the bare JSON the Scratch project API serves. Nothing is run. */
async function readProjectJSON(url: URL, {fetchProject, zip}: Pick<ProjectComparisonLinkPorts, 'fetchProject' | 'zip'>) {
    const response = await fetchProject(url.href);
    if (!response.ok) throw new Error(`Could not read ${url.href}: status ${response.status}`);
    const bytes = await response.arrayBuffer();
    const [first, second] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
    if (first !== 0x50 || second !== 0x4b) return new TextDecoder().decode(bytes);
    const project = (await zip.loadAsync(bytes)).file('project.json');
    if (!project) throw new Error(`${url.href} has no project.json`);
    return project.async('string');
}

/**
 * Shows the changes from `compare_url` to `project_url` once the linked project is on screen, so a
 * link can open straight into a comparison. The version before the change is only read as data: it
 * never reaches the VM, so its extensions do not run and need no approval.
 * @returns Something to dispose. It does nothing for a link without `compare_url`.
 */
export function attachProjectComparisonLink(document: Document, ports: ProjectComparisonLinkPorts): {dispose(): void} {
    const locale = ports.locale ?? 'en';
    const text = words(locale);
    if (!new URLSearchParams(ports.search).has(PROJECT_COMPARISON_PARAMETER)) return {dispose() {}};
    const read = async () => {
        const {before, after} = readProjectComparisonLink(ports.search)!;
        const [beforeSource, afterSource] = await Promise.all([readProjectJSON(before, ports), readProjectJSON(after, ports)]);
        return {description: text.versions(fileName(before), fileName(after)),
            sections: [{title: text.section, before: beforeSource, after: afterSource, expandFirst: true}]};
    };
    // Read while the project loads. A failure waits for the project too, so it does not cover the loading screen.
    const comparison = read().catch(error => {
        console.error(error);
        return {description: text.failed, sections: []};
    });
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const stop = () => {
        active = false;
        unsubscribe?.();
        unsubscribe = undefined;
    };
    const update = () => {
        if (!active) return;
        const state = ports.projectState();
        if (state === 'ERROR') {
            // The host already explains why the project itself could not be opened.
            stop();
        } else if (state.startsWith('SHOWING_')) {
            unsubscribe?.();
            unsubscribe = undefined;
            void comparison.then(content => {
                if (!active) return;
                stop();
                return openProjectComparison(document, {
                    title: text.title, ...content,
                    actions: [{id: 'open', label: text.open}],
                    renderBlock: ports.renderBlock, locale
                });
            });
        }
    };
    unsubscribe = ports.subscribe(update);
    update();
    return {dispose: stop};
}
