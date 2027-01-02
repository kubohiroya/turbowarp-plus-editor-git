import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import {PLAYTEST_COMPARE, PLAYTEST_EDIT_ADOPTED, type MergePlaytestRequest, type PlaytestConflict, type PlaytestEdit,
    type SavePlaytestGeneration} from './merge-playtest.js';
import {embedActorStates} from './version-files.js';
import {isRecord} from './project-source-patch.js';
import type {PlaytestObserver, PlaytestReadRequest} from './merge-playtest-observation.js';
import {isProjectVersionEditor} from './project-version-editor.js';
import {connectPlaytestRecord} from './merge-playtest-record-dialog.js';
import type {PlaytestRecordPort} from './merge-playtest-record.js';
import {reportPlaytestPairFailure} from './playtest-pair.js';
export {isProjectVersionPlayer, PROJECT_VERSION_PLAYER_PAGE} from './project-version-player.js';
export {isProjectVersionEditor, openProjectVersionEditor, receiveProjectVersionEditor} from './project-version-editor.js';
export type {MergePlanCodeEdit} from './merge-plan.js';
export {connectMergePlaytest, focusPlaytestStop} from './merge-playtest-view.js';
export type {MergePlaytestRequest, PlaytestStop} from './merge-playtest.js';
export type {PlaytestVM} from './merge-playtest-view.js';
export type {MergePlanSharePort} from './merge-plan-sharing.js';
export {registerPlaytestDebugger} from './merge-playtest-observation.js';
export type {PlaytestObserver, PlaytestDebugger, PlaytestReadRequest} from './merge-playtest-observation.js';

/**
 * Shows a past version of the project, read from the repository's history, in a player inside a
 * dialog. The host builds the version's SB3 and serves the player page; this module owns the
 * dialog, its wording and the handshake that hands the archive to the page.
 *
 * Handshake: the page posts `'tw-plus/git-preview-ready'` to its parent, and the dialog answers
 * with `{kind: 'tw-plus/git-preview-project', archive}`, transferring the archive. Both sides check
 * the origin and the window, so no other page can send or receive the project.
 */

export const PROJECT_VERSION_PREVIEW_READY = 'tw-plus/git-preview-ready';
export const PROJECT_VERSION_PREVIEW_PROJECT = 'tw-plus/git-preview-project';
const previewLoaded = 'tw-plus/git-preview-loaded';
const previewUnloaded = 'tw-plus/git-preview-unloaded';
const previewRead = 'tw-plus/git-preview-read';
const observeParam = 'twPlusObserveMergePlaytest';
export const isObservedProjectVersion = (view: Window) => view.parent !== view && !isProjectVersionEditor(view) &&
    new URLSearchParams(view.location.search).get(observeParam) === '1';

const japanese = (locale: string | null | undefined) => /^ja(?:-|$)/i.test(locale || '');

const generationMessages = (locale: string) => japanese(locale) ? {
    save: '新しい世代として保存',
    saving: '世代を保存中…',
    saved: '仮採用した編集を新しい世代に保存しました。',
    failed: '世代を保存できませんでした。仮採用した編集はこの試遊に残っています。'
} : {
    save: 'Save as new generation',
    saving: 'Saving generation…',
    saved: 'The adopted edits were saved as a new generation.',
    failed: 'The generation could not be saved. Your adopted edits are still in this playtest.'
};

/** The words of the version preview, for the dialog and for the player page. */
export function projectVersionPreviewMessages(locale: string | null | undefined) {
    return japanese(locale) ? {
        title: '作品の過去版',
        close: '閉じる',
        loadFailed: 'この版の作品を読み込めませんでした。'
    } : {
        title: 'Project version',
        close: 'Close',
        loadFailed: 'This version could not be loaded.'
    };
}

export interface ProjectVersionPreviewOptions {
    /** The player page, resolved against the document's URL. */
    page: string;
    /** Extra query parameters for the page, such as startup flags that turn Editor features off. */
    params?: Readonly<Record<string, string>>;
    /** The caller's localized label for a preview outside the commit history. */
    title?: string;
    playtest?: ProjectVersionPlaytest;
    observe?: PlaytestObserver;
}

export interface ProjectVersionPlaytest extends MergePlaytestRequest {
    compare?(conflict: PlaytestConflict): void;
    saveGeneration?: SavePlaytestGeneration;
    record?: PlaytestRecordPort;
    importRevision?(): void;
    /** Takes the built archive to show it beside another one, instead of in a dialog of its own. */
    collect?(archive: ArrayBuffer, page: ProjectVersionPage): void;
}

export type ProjectVersionPage = Pick<ProjectVersionPreviewOptions, 'page' | 'params'>;

/** The narrowest layout of the editor page: below it, the stage and the sprite pane are cut off. */
const editorMinWidth = 1024;

/**
 * Puts the editor page in a box that keeps the dialog's width. When the box is narrower than the editor's own minimum,
 * the page is laid out at that minimum and scaled down to fit, so nothing is cut off.
 */
function fitEditorFrame(document: Document, frame: HTMLIFrameElement) {
    const box = document.createElement('div');
    box.className = 'twgit-version-preview-fit';
    box.append(frame);
    const view = document.defaultView;
    if (!view?.ResizeObserver) return box;
    const fit = () => {
        const width = box.clientWidth;
        const height = box.clientHeight;
        if (!width || !height) return;
        const scale = Math.min(1, width / editorMinWidth);
        frame.style.width = `${width / scale}px`;
        frame.style.height = `${height / scale}px`;
        frame.style.transform = scale < 1 ? `scale(${scale})` : '';
    };
    new view.ResizeObserver(fit).observe(box);
    return box;
}

/**
 * The player page keeps the stage at its own size at the left, and leaves the rest of a wide frame empty. Once the
 * stage is drawn, the frame takes the stage's size and is centered, so the dialog shows no empty area beside it.
 */
export function fitPlayerFrame(frame: HTMLIFrameElement) {
    frame.addEventListener('load', () => {
        let tries = 0;
        const measure = () => {
            let canvas: Element | null | undefined;
            try {
                canvas = frame.contentDocument?.querySelector('canvas');
            } catch {
                return;
            }
            const box = canvas?.getBoundingClientRect();
            if (!box?.width || !box.height) {
                if (++tries < 120) frame.contentWindow?.requestAnimationFrame(measure);
                return;
            }
            frame.style.width = `${Math.ceil(box.right + box.left)}px`;
            frame.style.height = `${Math.ceil(box.bottom + box.left)}px`;
            frame.style.maxWidth = '100%';
            frame.style.marginInline = 'auto';
        };
        measure();
    }, {once: true});
}

/** The player page's frame, on this page's own origin. */
export function createPlayerFrame(document: Document, locale: string, title: string, {page, params = {}}: ProjectVersionPage) {
    const {location} = document.defaultView!;
    const url = new URL(page, location.href);
    if (url.protocol !== location.protocol || url.host !== location.host) throw new Error('Unexpected player origin');
    url.searchParams.set('lang', locale);
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    const frame = document.createElement('iframe');
    frame.src = url.href;
    frame.title = title;
    frame.allow = 'autoplay; fullscreen';
    frame.style.cssText = 'width: 100%; height: min(630px, 70vh); border: 0; display: block';
    return frame;
}

/** Why the candidate cannot be played yet. */
export function describeBlockingConflicts(document: Document, locale: string, blocking: readonly string[]) {
    const summary = document.createElement('p');
    summary.role = 'alert';
    summary.textContent = japanese(locale) ? '試遊の前に、次の構造上の競合を候補で解決してください。' :
        'Resolve these structural conflicts in the candidate before playtesting.';
    const list = document.createElement('ul');
    for (const description of blocking) {
        const item = document.createElement('li');
        item.textContent = description;
        list.append(item);
    }
    return [summary, list];
}

export function openProjectVersionPreview(document: Document, oid: string, archive: ArrayBuffer, locale: string,
    {page, params = {}, title, playtest, observe}: ProjectVersionPreviewOptions) {
    if (playtest?.collect) {
        playtest.collect(archive, {page, params});
        return;
    }
    const text = projectVersionPreviewMessages(locale);
    const heading = title ?? `${text.title} · ${oid.slice(0, 12)}`;
    // Saving a generation keeps the dialog open, so the result is not lost.
    const lock = {saving: false};
    // An observed playtest shows the whole editor, which needs the width of the block editor's own dialog.
    const plus = createPlusDialog(document, {title: heading, closeLabel: text.close, size: observe ? 'full' : 'large',
        className: 'twgit-version-preview', onRequestClose: () => {if (!lock.saving) plus.close();}});
    const preview = plus.dialog;
    const view = document.defaultView!;
    const {origin} = view.location;
    const frame = createPlayerFrame(document, locale, heading, {page, params: {...params, ...(observe && {[observeParam]: '1'})}});
    if (playtest?.blocking.length) plus.body.append(...describeBlockingConflicts(document, locale, playtest.blocking));
    else if (observe) plus.body.append(fitEditorFrame(document, frame));
    else {
        plus.body.append(frame);
        fitPlayerFrame(frame);
    }
    const save = playtest?.saveGeneration && playtest.conflicts.length && !playtest.blocking.length ?
        connectPlaytestSave(preview, plus.body, frame, origin, lock, locale, playtest, playtest.saveGeneration) : undefined;
    const record = playtest?.record && observe && !playtest.blocking.length ?
        connectPlaytestRecord(preview, locale, playtest.record) : undefined;
    const importRevision = playtest?.importRevision && !playtest.blocking.length ? document.createElement('button') : undefined;
    if (importRevision) {
        importRevision.type = 'button';
        importRevision.textContent = japanese(locale) ? '修正候補を取り込む…' : 'Import a revised candidate…';
        importRevision.disabled = true;
        importRevision.onclick = playtest!.importRevision!;
    }
    // Other screens open from the body; the action row keeps the main action alone.
    if (importRevision || record) {
        const tools = document.createElement('p');
        tools.className = 'twgit-version-preview-tools';
        if (importRevision) tools.append(importRevision);
        if (record) tools.append(record.button);
        plus.body.append(tools);
    }
    if (save) plus.actions(save.action);
    const pending = new Set<() => void>();
    const unavailable = () => {
        observe?.(null);
        record?.available(false);
        if (importRevision) importRevision.disabled = true;
        pending.forEach(cancel => cancel());
    };
    const dispose = () => {
        view.removeEventListener('message', send);
        save?.disconnect();
        record?.dispose();
        unavailable();
        preview.remove();
    };
    const read = (query: PlaytestReadRequest) => new Promise<unknown>((resolve, reject) => {
        if (!preview.open) {
            unavailable();
            reject(new Error('The playtest has closed.'));
            return;
        }
        const {port1, port2} = new MessageChannel();
        const fail = () => reject(new Error('The playtest could not be observed.'));
        const cancel = () => {clean(); fail();};
        const timer = view.setTimeout(cancel, 2000);
        const clean = () => {
            pending.delete(cancel);
            view.clearTimeout(timer);
            port1.close();
        };
        pending.add(cancel);
        port1.onmessage = ({data}) => {
            clean();
            if (!preview.open) unavailable();
            if (preview.open && data?.ok === true) resolve(data.observation);
            else fail();
        };
        try {
            frame.contentWindow!.postMessage({kind: previewRead, query}, origin, [port2]);
        } catch {
            port2.close();
            cancel();
        }
    });
    let sent = false;
    const send = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.origin !== origin) return;
        if (!sent && event.data === PROJECT_VERSION_PREVIEW_READY) {
            sent = true;
            const request = playtest && {conflicts: playtest.conflicts, blocking: playtest.blocking,
                ...(playtest.compare && {canCompare: true}), ...(playtest.saveGeneration && {canSaveGeneration: true})};
            frame.contentWindow!.postMessage({kind: PROJECT_VERSION_PREVIEW_PROJECT, archive, ...(request && {playtest: request})},
                origin, [archive]);
        } else if (sent && event.data === previewLoaded && preview.open) {
            observe?.(read);
            record?.available(true);
            if (importRevision) importRevision.disabled = false;
        } else if (sent && preview.open && playtest?.compare && event.data?.kind === PLAYTEST_COMPARE) {
            const conflict = playtest.conflicts.find(({id}) => id === event.data.id);
            if (conflict) playtest.compare(conflict);
        } else if (sent && (event.data === previewUnloaded || event.data === PROJECT_VERSION_PREVIEW_READY)) {
            unavailable();
        }
    };
    preview.addEventListener('close', dispose, {once: true});
    view.addEventListener('message', send);
    plus.showModal();
    return preview;
}

function connectPlaytestSave(preview: HTMLDialogElement, body: HTMLElement, frame: HTMLIFrameElement, origin: string,
    lock: {saving: boolean}, locale: string, request: MergePlaytestRequest, save: SavePlaytestGeneration) {
    const document = preview.ownerDocument;
    const view = document.defaultView!;
    const text = generationMessages(locale);
    const status = document.createElement('p');
    status.role = 'status';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text.save;
    button.disabled = true;
    body.append(status);
    const pending = new Set(request.conflicts.map(conflict => conflict.id));
    const edits: PlaytestEdit[] = [];
    let savedCount = 0;
    let saving = false;
    const receive = (event: MessageEvent) => {
        if (!preview.open || event.source !== frame.contentWindow || event.origin !== origin ||
            event.data?.kind !== PLAYTEST_EDIT_ADOPTED) return;
        const {id, blocks} = event.data;
        if (typeof id !== 'string' || !isRecord(blocks) || !Object.keys(blocks).length || !pending.delete(id)) return;
        edits.push({id, blocks});
        if (!saving) {
            status.textContent = '';
            button.disabled = false;
        }
    };
    button.onclick = async () => {
        if (saving || savedCount === edits.length || !preview.open) return;
        saving = button.disabled = lock.saving = true;
        status.textContent = text.saving;
        const revision = edits.slice();
        try {
            await save(revision);
            savedCount = revision.length;
            status.textContent = text.saved;
        } catch {
            status.textContent = text.failed;
        } finally {
            saving = lock.saving = false;
            button.disabled = savedCount === edits.length;
        }
    };
    view.addEventListener('message', receive);
    return {action: dialogAction(button, 'confirm'), disconnect: () => view.removeEventListener('message', receive)};
}

/** The parts of an sb3-toolchain source manifest that packing reads. */
interface VersionSourceManifest {
    project: string;
    embeddedExtensions: string;
    assetsDirectory: string;
    archiveEntries: readonly string[];
}
interface VersionExtensionManifest {
    extensions: readonly {id: string; path: string; mediaType: string; parameters: readonly string[]; encoding: string}[];
}
/** The JSZip constructor the host bundles; this module does not import one. */
export interface ProjectVersionZip {
    new(): {file(name: string, data: string | Uint8Array): unknown; generateAsync(options: {type: 'arraybuffer'}): Promise<ArrayBuffer>};
}

const decoder = new TextDecoder('utf-8', {fatal: true});
const read = (files: ReadonlyMap<string, Uint8Array>, path: string) => {
    const bytes = files.get(path);
    if (!bytes) throw new Error(`The version has no ${path}`);
    return bytes;
};

/**
 * Builds the SB3 of a past version from its sb3-toolchain source files, embedding each extension
 * as a data URL so the player needs nothing outside the archive.
 * @param files The version's source files, by path.
 * @param options `validate` checks the source files first and throws when they are not a project
 * (the host supplies sb3-toolchain's validator); `zip` is the JSZip constructor the host bundles.
 * @returns The SB3 bytes.
 */
export async function packProjectVersion(files: ReadonlyMap<string, Uint8Array>,
    {validate, zip: Zip}: {validate(files: ReadonlyMap<string, Uint8Array>): void; zip: ProjectVersionZip}) {
    validate(files);
    const manifest: VersionSourceManifest = JSON.parse(decoder.decode(read(files, 'sb3-source.json')));
    const project: {extensionURLs?: Record<string, string>} = JSON.parse(decoder.decode(read(files, manifest.project)));
    const extensions: VersionExtensionManifest = JSON.parse(decoder.decode(read(files, manifest.embeddedExtensions)));
    for (const {id, path, mediaType, parameters, encoding} of extensions.extensions) {
        const contents = read(files, path);
        let payload: string;
        if (encoding === 'base64') {
            const parts: string[] = [];
            for (let offset = 0; offset < contents.length; offset += 0x8000) {
                parts.push(String.fromCharCode(...contents.subarray(offset, offset + 0x8000)));
            }
            payload = btoa(parts.join(''));
        } else {
            payload = Array.from(contents, byte => '%' + byte.toString(16).padStart(2, '0')).join('');
        }
        (project.extensionURLs ??= {})[id] =
            `data:${[mediaType, ...parameters].join(';')}${encoding === 'base64' ? ';base64' : ''},${payload}`;
    }
    embedActorStates(project, files);
    const archive = new Zip();
    for (const name of manifest.archiveEntries) {
        if (name === 'project.json') archive.file(name, JSON.stringify(project));
        else if (name === 'tw-plus/workspace.json') {
            const workspace = files.get('.tw-plus/workspace.json');
            if (workspace) archive.file(name, workspace);
        }
        else archive.file(name, read(files, `${manifest.assetsDirectory}/${name}`));
    }
    return archive.generateAsync({type: 'arraybuffer'});
}

/** What the player page does with the archive it receives; the host's GUI supplies each step. */
export interface ProjectVersionPreviewPlayer {
    /** Loads the archive into the player's VM. */
    load(archive: ArrayBuffer, playtest?: MergePlaytestRequest): Promise<void>;
    /** Marks the project as loading, before `load`. */
    loading?(): void;
    /** Marks loading as finished, with whether it succeeded. */
    loaded?(success: boolean): void;
    inspect?(query: PlaytestReadRequest): unknown;
    /** Shows the message when the version could not be loaded. */
    showError(message: string): void;
}

/**
 * The player page's side of the handshake: tells the parent it is ready and loads the one archive
 * the parent sends back. Only a message from the parent window, on this page's origin, is accepted.
 * @param view The player page's window.
 * @param player How the page's GUI loads and reports.
 */
export function receiveProjectVersionPreview(view: Window, player: ProjectVersionPreviewPlayer) {
    const origin = view.location.origin;
    let loaded = false;
    const load = async (event: MessageEvent) => {
        if (event.source !== view.parent || event.origin !== origin || event.data?.kind !== PROJECT_VERSION_PREVIEW_PROJECT ||
            !(event.data.archive instanceof ArrayBuffer)) return;
        view.removeEventListener('message', load);
        player.loading?.();
        try {
            await player.load(event.data.archive, event.data.playtest);
            player.loaded?.(true);
            loaded = true;
            view.parent.postMessage(previewLoaded, origin);
        } catch {
            player.loaded?.(false);
            if (event.data.playtest?.pair) reportPlaytestPairFailure(event.data.playtest.pair);
            player.showError(projectVersionPreviewMessages(new URLSearchParams(view.location.search).get('lang')).loadFailed);
        }
    };
    view.addEventListener('message', load);
    const inspect = (event: MessageEvent) => {
        if (event.source !== view.parent || event.origin !== origin || event.data?.kind !== previewRead) return;
        const reply = event.ports[0];
        if (!reply) return;
        try {
            if (!loaded || !player.inspect || !isObservedProjectVersion(view)) throw new Error('Player unavailable');
            reply.postMessage({ok: true, observation: player.inspect(event.data.query)});
        } catch {
            reply.postMessage({ok: false});
        } finally {
            reply.close();
        }
    };
    view.addEventListener('message', inspect);
    const unload = () => view.parent.postMessage(previewUnloaded, origin);
    view.addEventListener('pagehide', unload, {once: true});
    view.parent.postMessage(PROJECT_VERSION_PREVIEW_READY, origin);
    return () => {
        view.removeEventListener('message', load);
        view.removeEventListener('message', inspect);
        view.removeEventListener('pagehide', unload);
    };
}
