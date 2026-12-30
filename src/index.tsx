import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {GitCollaborationPort, CommitAttribution} from './collaboration.js';
export {readOutgoingCommits, inspectPairRepository, hasPairCommit} from './collaboration.js';
export type {GitCollaborationPort, CommitAttribution, CollaborationRecord} from './collaboration.js';
import {isRepositoryArchive} from './memory-directory.js';
import {createPortal, render, unmountComponentAtNode} from 'react-dom';
import {PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {confirmGit} from './dialog-words.js';
import {FileDiffView} from './file-diff-view.js';
import {SaveFilesView} from './save-files-view.js';
import {ChangeKindMark, FileIdentity, GitStatusBadge} from './file-presentation.js';
import {composeSelection, followingFiles, isPartial, omittedStates, toggleElement, type ElementSelectionContext} from './commit-element-selection.js';
import {CommitFileSections, elementLabel, findElement, ProjectChangeListView, ProjectElementView, projectChangeLabels, useProjectChanges} from './project-change-list.js';
import {confirmProjectRestore} from './project-restore-dialog.js';
import type {ChangedFile} from './project-change-model.js';
import {openRepository, resolveFromRoot} from './repository.js';
import type {BranchRefs, Repository, Snapshot, FileChange, FileDiff, HistoryCommit, HistoryCursor, HistoryPage} from './repository.js';
import {branchHistory, commitBranch} from './history-graph.js';
import {OriginDialog, originName, originWords} from './origin-settings-view.js';
import {BranchButton, BranchIcon, Snackbar, useBranchSnackbar} from './branch-button.js';
import type {BranchDeletionResult, BranchRenameResult, RemoteBranchDeletionResult} from './branch-button.js';
import {askBranchName} from './branch-rename-dialog.js';
import type {BranchRename} from './branch-rename.js';
import type {RemoteBranchDeletion} from './remote-branch.js';
import type {BranchDeletion} from './branch-deletion.js';
import type {DiscardRefusal} from './discard-changes.js';
import {confirmDiscard, confirmDiscardUndo, confirmProjectDiscard, discardReason} from './discard-dialog.js';
import type {DiscardUndo} from './discard-project.js';
import {linkedElements} from './partial-project.js';
import {createIndexedDbSaveCommitJournal, hasUnfinishedCommit} from './task-queue.js';
import {changeMark, changeMarks, fileStatuses} from './change-marks.js';
import type {ChangeMark, FileStatus, MergedFileVersions} from './change-marks.js';
import type {BranchButtonState} from './branch-button.js';
import {branchColor, CommitTimeline, useTimelineOpen} from './commit-timeline.js';
import type {CommitPublication} from './commit-publication.js';
import {CommitSplitter} from './commit-splitter.js';
import {CommitAccordion} from './commit-log.js';
import {HistoryGraph, HistoryScope} from './history-graph-view.js';
import {HistoryZoom} from './history-zoom.js';
import type {HistoryActionResult} from './history-graph-view.js';
import {labelsFor} from './messages.js';
import {GitWorkflow, PanelIcon, RepositoryIdentity, panelViews, repositoryTabIcon} from './panel-navigation.js';
import type {PanelView} from './panel-navigation.js';
import {GitPanelError, pathParts} from './filesystem.js';
import {canSignIn, ConnectionSettings, GitConnectionPreferences, GitHubConnectionIcon, connectionStateLabel, publicReadOrigin} from './connection-settings.js';
import {GitHubSendPanel, ReceiveControls, SendSummary} from './github-send-panel.js';
import type {SendStatus} from './github-send-panel.js';
import type {GitConnectionMode as ConnectionMode} from '@kubohiroya/turbowarp-plus-editor-auth';
export {GitConnectionPreferences} from './connection-settings.js';
import type {GitConnectionSettings} from './connection-settings.js';
import type {RemoteOperation} from './remote-operations.js';
import type {GitAuthor, LocalOperation} from './local-operations.js';
import {isValidAuthor, readSavedAuthor, saveAuthor, savedCommitAuthor} from './commit-author.js';
import {pullRequestBranch} from './local-operations.js';
import {PullRequestReviewPanel} from './pull-request-panel.js';
import {createGitHubPullRequests, gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {ReleaseDialog} from './release-menu.js';
import {gitHubPage} from './github-links.js';
import {GitHubLinksDialog, gitHubLinksTitle} from './github-links-dialog.js';
import {PullRequestCreation} from './pull-request-creation.js';
import type {PullRequestDraft} from './pull-request-creation.js';
import type {PullRequestPublication} from './publication-ui-port.js';
import {openProjectSourceTabs} from './project-source-tabs.js';
import type {ProjectSourceTabsFile} from './project-source-tabs.js';
import {parseProjectSource} from './project-source-patch.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';
import type {ScratchBlockLocationWorkspace} from './block-diff-location.js';
export {createScratchBlocksDiffLocator} from './block-diff-location.js';
export {createEditorBlockLocator} from './editor-block-locator.js';
import {createEditorBlockLocator} from './editor-block-locator.js';
import type {LocatorVM} from './editor-block-locator.js';
import {MergePlanPanel} from './merge-plan-panel.js';
import {confirmMergeCommit} from './merge-commit-dialog.js';
import type {RunMergePlanTests} from './merge-plan-tests.js';
import type {MergePlanSharePort} from './merge-plan-sharing.js';
import type {PlaytestObserver} from './merge-playtest-observation.js';
import {mergePlanPreviewFiles, type MergePlanCodeEdit} from './merge-plan.js';
import {canPersistMergePlans, createIndexedDbMergePlanJournal, createMemoryMergePlanJournal} from './merge-plan-journal.js';
import {CommitButton} from './commit-button.js';
import {ScopePath} from './scope-path.js';

export {createScratchBlocksDiffRenderer} from './scratch-block-diff-renderer.js';
export type {ScratchBlockDiffRendererOptions, ScratchBlocksPort} from './scratch-block-diff-renderer.js';

export {openRepository, createReadOnlyFs, GitPanelError, pullRequestRef} from './repository.js';
export {readBrowserRepositoryInfo} from './browser-repository-info.js';
export {openProjectComparison} from './project-comparison.js';
export {attachProjectComparisonLink, readProjectComparisonLink, PROJECT_COMPARISON_PARAMETER} from './project-comparison-link.js';
export {attachProjectHistoryLink, readProjectHistoryLink, PROJECT_HISTORY_PARAMETER} from './project-history-link.js';
export {openRepositoryArchive} from './memory-directory.js';
export type {RepositoryArchive} from './memory-directory.js';
export type {ProjectHistoryLinkPorts} from './project-history-link.js';
export type {ProjectComparisonLink, ProjectComparisonLinkPorts, ProjectComparisonZip} from './project-comparison-link.js';
export {cloneRemoteProject, openRemoteRepositoryDialog, PROJECT_ROOT_FILES, readProjectRemote, writeClonedProject} from './remote-repository-dialog.js';
export type {
    ClonedProject, CloneFailureReason, CloneRemoteProjectOptions, CloneRemoteProjectResult, RemoteRepositoryDialogOptions
} from './remote-repository-dialog.js';
export {openProjectSourceTabs} from './project-source-tabs.js';
export type {ProjectSourceTabsFile, ProjectSourceTabsOptions} from './project-source-tabs.js';
export type {ProjectComparisonAction, ProjectComparisonOptions, ProjectComparisonSection} from './project-comparison.js';
export type {BranchRefs, HeadFile, PullRequestBase, PullRequestFetch, PullRequestFiles, Repository, Snapshot, FileChange, FileDiff, HistoryCommit, HistoryCursor, HistoryPage, HistoryRef} from './repository.js';
export {BranchButton} from './branch-button.js';
export type {BranchButtonActions, BranchButtonProps, BranchButtonState, BranchDeletionResult, BranchRenameResult, RemoteBranchDeletionResult} from './branch-button.js';
export {HistoryGraph, HistoryScope, laneColors} from './history-graph-view.js';
export type {HistoryActionResult, HistoryGraphProps} from './history-graph-view.js';
export {branchHistory, commitBranch, layoutHistory} from './history-graph.js';
export type {GraphCommit, GraphLayout, GraphRow, GraphSegment} from './history-graph.js';
export {changeMarks} from './change-marks.js';
export type {ChangeMark, FileStatus} from './change-marks.js';
export type {ProjectRestorePlan} from './project-version.js';
export type {GitAuthor, LocalOperation} from './local-operations.js';

export {isValidAuthor} from './commit-author.js';
export {pullRequestBranch} from './local-operations.js';
export {inspectPublicationRepository, pushPublicationCommit} from './publish-ref.js';
export type {PullRequestPublication} from './publication-ui-port.js';

export interface GitHost {
    collaboration?: GitCollaborationPort;
    connectionSettings?: GitConnectionSettings;
    pullRequestPublication?(): PullRequestPublication | undefined;
    renderReviewBlock?: ProjectBlockRenderer;
    openProject(directory: FileSystemDirectoryHandle, confirmReplace: () => boolean): Promise<'opened' | 'cancelled'>;
    /** Reloads the active project in its own editor, even if opening other projects uses a new tab. */
    reloadProject?(directory: FileSystemDirectoryHandle, confirmReplace: () => boolean): Promise<'opened' | 'cancelled'>;
    projectDirectory?(): FileSystemDirectoryHandle | null;
    /** The user-facing name of a repository, such as an OPFS project's saved title instead of its internal handle name. */
    repositoryName?(root: FileSystemDirectoryHandle): string | undefined | Promise<string | undefined>;
    unsavedProjectPaths?(): ReadonlySet<string> | null;
    readUnsavedProjectFile?(path: string): Uint8Array | null | undefined;
    subscribeProjectEdits?(listener: () => void): () => void;
    saveProjectFiles?(): Promise<void>;
    restoreProjectVersions?: boolean;
    validateProjectVersion?(files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>): void;
    previewProjectVersion?(request: {oid: string; folder: string; files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
        title?: string; guard?: () => void; playtest?: import('./merge-playtest.js').MergePlaytestRequest; observe?: PlaytestObserver}): Promise<void>;
    shareMergePlans?: MergePlanSharePort;
    runMergePlanTests?: RunMergePlanTests;
    editProjectVersion?(request: {title: string; files: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
        guard(): void; save(edit: MergePlanCodeEdit): Promise<string>}): Promise<string | undefined>;
    isProjectDirty(): boolean;
    isProjectRunning?(): boolean;
    subscribe?(listener: (event: 'loaded' | 'changed' | 'folder') => void): () => void;
    /**
     * Opens the panel as a tab of the host's layout, with the same shape as the layout package's DocumentPanelRequest.
     * Returning `false` keeps the modal dialog.
     */
    openPanel?(request: GitPanelRequest): boolean;
    /** Opens the code of one stage or sprite, so a diff can point at its block. Without it, no block is located. */
    openTargetCode?(targetId: string): void | Promise<void>;
    /** The Editor's code workspace as it is now. */
    getWorkspace?(): ScratchBlockLocationWorkspace | null | Promise<ScratchBlockLocationWorkspace | null>;
    /**
     * Offers staging, unstaging and commits. Without it the panel only reads. `author` is used only where the
     * repository's Git config has no user.name or user.email; the panel never writes the config.
     */
    localWrite?: {author?(): GitAuthor | undefined};
    /**
     * Chooses the repository folder in place of the folder picker, such as a folder kept in the browser's origin
     * private file system where the browser cannot pick folders. `null` means the choice was cancelled. With it the
     * panel is offered without the folder picker.
     */
    chooseRoot?(): Promise<FileSystemDirectoryHandle | null>;
    /**
     * Runs the host's own Open Folder… command. With it, the panel no longer chooses a repository itself: the host binds
     * the panel to the opened folder's repository with `selectRepository`, or unbinds it with `clearRepository`.
     */
    openFolder?(locale: string): void;
    /** Runs the host's own command that opens a folder kept in the browser, such as one in the origin private file system. */
    openBrowserFolder?(locale: string): void;
    /**
     * Whether `openFolder` can pick a folder on the device. `false` in browsers without the folder picker (Safari,
     * Firefox): Open Folder… is then shown as unavailable, with the reason, beside the browser's folders.
     */
    deviceFolders?: boolean;
    /** Starts Git for the open project. With it, the panel offers this before opening another folder. */
    gitSetup?: GitSetup;
}
export interface GitSetup {
    /**
     * `folder` when the place the open project is saved in can be a Git repository, `copy` when only a copy saved
     * elsewhere can, and `null` when neither is possible now.
     */
    target(): 'folder' | 'copy' | null;
    /**
     * Makes the open folder a repository and binds the panel to it, or saves a copy with Git and opens it. Resolves when
     * it is done or cancelled; rejects with an Error whose message the panel shows.
     */
    start(locale: string): Promise<void>;
}
export interface GitPanelRequest {
    reference: {providerId: string; documentId: string};
    filename: string;
    title?: string;
    /** An image URL displayed before the utility tab's title. */
    icon?: string;
    transient?: boolean;
    /** Tabs of one area share a split panel of the host's layout. */
    area?: string;
    /** Gathers the tab with the others of the same `id` under a labelled chip; `color` is a palette id such as `'green'`. */
    tabGroup?: {id: string; label: string; color?: string; collapsed?: boolean};
    /** Opens the tab behind the active one. */
    inactive?: boolean;
    /** Utilities can offer independent views and protect their final tab. */
    openInNewTab?(): void;
    /** Changes this view's caption without renaming the repository or project. */
    renameTab?(title: string): void;
    canClose?(): boolean;
    subscribeCloseState?(listener: () => void): () => void;
    mount(element: HTMLElement, close: () => void): {requestClose(): void; dispose(): void};
}
type BranchOperation = Extract<LocalOperation, {kind: 'createBranch' | 'switchBranch'}>;
type ExplorerEntry = {path: string; kind: 'file' | 'directory'};
type ExplorerOperation = 'stage' | 'unstage';
export type ExplorerGitActions = {
    change(kind: ExplorerOperation, entry: ExplorerEntry, isCurrent: () => boolean): Promise<HistoryActionResult>;
    refresh(): Promise<void>;
};
/** The panel's side of its entries: set by the panel as it renders, used by the branch buttons and `mountGitPanel`'s result. */
interface Controller {
    collaboration?: GitCollaborationPort;
    receiveBinding?(state: State): void;
    open(locale: string, inactive?: boolean): void;
    openCommit(locale: string, repository: Repository, oid: string): void;
    /** The commit chosen in the shown view of the panel, for the history graph beside it. */
    selectedCommit: string | null;
    publishSelection(oid: string | null): void;
    refresh(automatic?: boolean, whileHidden?: boolean): Promise<void>;
    /** Asks for a repository, then opens the panel on it. Used only when the host has no folder commands. */
    choose(locale: string): Promise<void>;
    /** The host's folder commands, offered in place of `choose` when the host has them. */
    openFolder?: (locale: string) => void;
    openBrowserFolder?: (locale: string) => void;
    gitSetup?: GitSetup;
    /** Whether `openFolder` can pick a folder on the device. */
    deviceFolders?: boolean;
    /**
     * Unbinds the repository, as when the host opens a folder that is not a Git repository. While the panel itself opens a
     * project of its repository, such as after a branch switch, the repository stays bound.
     */
    clearRepository(): void;
    /** Whether the host has a project folder open, published with `branch`. */
    folder: boolean;
    /** Opens the GitHub connection of the chosen repository, as the panel's Connect to GitHub does. */
    connect(locale: string): void;
    /** The GitHub connection modes the host offers; empty without a GitHub connection. */
    connectionModes: readonly ConnectionMode[];
    connectionStatus: ReturnType<GitConnectionSettings['getView']>['state']['status'];
    unifiedAccounts?: boolean;
    openRelease(locale: string, github: string | null, exportProject?: () => void): void;
    /** Opens the list of links to the repository's pages on GitHub. */
    openGitHubLinks(locale: string): void;
    selectRepository(root: FileSystemDirectoryHandle, project: FileSystemDirectoryHandle): Promise<boolean>;
    openVersion?: (oid: string) => Promise<HistoryActionResult>;
    restoreVersion?: (oid: string) => Promise<HistoryActionResult>;
    changeBranch(operation: BranchOperation): Promise<HistoryActionResult>;
    /** Asks, then deletes a local branch, as the branch menu, the branch list and the history do. */
    deleteBranch(name: string): Promise<BranchDeletionResult>;
    /** Asks, then deletes a branch on GitHub, from the same places. */
    deleteRemoteBranch(name: string): Promise<RemoteBranchDeletionResult>;
    /** Asks for a new name, then renames a local branch, from the same places. */
    renameBranch(name: string): Promise<BranchRenameResult>;
    changeExplorerEntry(repository: Repository, directory: FileSystemDirectoryHandle, kind: ExplorerOperation,
        entry: ExplorerEntry, isCurrent: () => boolean): Promise<HistoryActionResult>;
    /** Reloads the project folder selected in the panel, as Reload Project does. */
    reload(): void;
    /** What the branch buttons show. */
    branch: BranchButtonState;
    /** The chosen repository and its last snapshot, published with `branch`. */
    repository: Repository | null;
    snapshot: Snapshot | null;
    publish(state: BranchButtonState, repository: Repository | null, snapshot: Snapshot | null, folder: boolean): void;
    /** Follows `branch`. While anything follows it, the closed panel keeps watching the branches. */
    follow(listener: () => void): () => void;
    /** How many follow `branch`. */
    followers(): number;
    /** Set by the panel while it is mounted, to hear when `followers()` changes. */
    onFollowers(count: number): void;
}
function createController(): Controller {
    const listeners = new Set<() => void>();
    const controller: Controller = {
        open() {}, openCommit() {}, openRelease() {}, openGitHubLinks() {}, async refresh() {}, async choose() {}, connect() {}, connectionModes: [],
        connectionStatus: 'disconnected',
        async selectRepository() {return false;}, clearRepository() {}, folder: false,
        async changeBranch() {return {done: false};},
        async deleteBranch() {return {done: false};},
        async deleteRemoteBranch() {return {done: false};},
        async renameBranch() {return {done: false};},
        async changeExplorerEntry() {return {done: false};}, reload() {},
        branch: {repository: false, branch: undefined, head: null, branches: [], remoteBranches: [], writable: false, busy: false,
            project: false},
        repository: null,
        snapshot: null,
        selectedCommit: null,
        publishSelection(oid) {
            if (controller.selectedCommit === oid) return;
            controller.selectedCommit = oid;
            for (const listener of [...listeners]) listener();
        },
        publish(state, repository, snapshot, folder) {
            controller.branch = state;
            controller.folder = folder;
            controller.repository = repository;
            controller.snapshot = snapshot;
            for (const listener of [...listeners]) listener();
        },
        follow(listener) {
            listeners.add(listener);
            controller.onFollowers(listeners.size);
            return () => {
                listeners.delete(listener);
                controller.onFollowers(listeners.size);
            };
        },
        followers: () => listeners.size,
        onFollowers() {}
    };
    return controller;
}
interface ChangeSelection {
    changes: FileChange[];
    selected: FileChange | null;
    diff: FileDiff | null;
}
interface State extends ChangeSelection {
    repository: Repository | null;
    repositoryName?: string;
    snapshot: Snapshot | null;
    project: string | null;
    defaultProject: string | null;
    openedVersion?: {project: string; branch: string; head: string};
    commit: (ChangeSelection & {oid: string; info: HistoryCommit}) | null;
    error: string | null;
    notice?: string;
    busy: boolean;
}
const initial: State = {repository: null, snapshot: null, project: null, defaultProject: null,
    changes: [], selected: null, diff: null, commit: null, error: null, busy: false};
const controllers = new WeakMap<object, Controller>();
// Branch buttons rendered before the panel is mounted, or after it is disposed, wait for the VM's controller here.
const registrations = new Set<() => void>();
type PickerWindow = Window & {showDirectoryPicker?: (options: {id: string; mode: 'readwrite'}) => Promise<FileSystemDirectoryHandle>};
type ObserverWindow = Window & {FileSystemObserver?: new (callback: () => void) => {
    observe(handle: FileSystemDirectoryHandle, options: {recursive: boolean}): Promise<void>;
    disconnect(): void;
}};
const watchInterval = 2000;
const noChanges: FileChange[] = [];
let nextPanelId = 0;

/**
 * Calls `check` every `watchInterval`, when the window regains focus and shortly after a File System Observer reports
 * a change under `root`, one call at a time and never while the page is hidden. Returns the function that stops it.
 */
function watchRepository(document: Document, root: FileSystemDirectoryHandle, check: (stopped: () => boolean) => Promise<void>) {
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
    const schedule = () => {view.clearTimeout(soon); soon = view.setTimeout(() => void run(), 300);};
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
        stopped = true;
        view.clearInterval(interval);
        view.clearTimeout(soon);
        view.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onFocus);
        observer?.disconnect();
    };
}
const sameRefs = (a: BranchRefs | null, b: BranchRefs) => !!a && a.branch === b.branch && a.head === b.head &&
    a.branches.join('\n') === b.branches.join('\n') && a.originBranches.join('\n') === b.originBranches.join('\n');

interface PanelViews {
    binding: State;
    documentId(controller: Controller): string;
    title(controller: Controller, locale: string): string;
    rename(controller: Controller, title: string): void;
    hasOpen(): boolean;
    opened(controller: Controller, open: boolean, close?: () => void): void;
    route(controller: Controller, locale: string, inactive: boolean): boolean;
    duplicate(locale: string): void;
    canClose(): boolean;
    subscribe(listener: () => void): () => void;
    share(controller: Controller, state: State): void;
    changed(): void;
    remove(controller: Controller): void;
    busy(controller: Controller): boolean;
    wait(): Promise<void>;
    start(controller: Controller): void;
    end(controller: Controller): void;
}

/** What a repository from a link leaves of the host: reading and running a version. It has nowhere to write or send to. */
const readOnlyHost = (host: GitHost): GitHost => ({...host, localWrite: undefined, connectionSettings: undefined,
    collaboration: undefined, pullRequestPublication: undefined, restoreProjectVersions: false,
    // The open project is not a folder of this repository, so its edits are not changes to it.
    projectDirectory: undefined, unsavedProjectPaths: undefined, readUnsavedProjectFile: undefined, saveProjectFiles: undefined});

function GitPanel({vm, document, host: panelHost, controller, views}: {
    vm: object; document: Document; host: GitHost; controller: Controller; views?: PanelViews;
}) {
    const [state, setState] = useState<State>(() => views ? {...initial, ...views.binding} : initial);
    const readOnly = !!state.repository && isRepositoryArchive(state.repository.root);
    const host = useMemo(() => readOnly ? readOnlyHost(panelHost) : panelHost, [panelHost, readOnly]);
    const [visible, setVisible] = useState(false);
    // A layout tab that holds the panel. The panel component stays mounted, so the repository survives closing the tab.
    const [slot, setSlot] = useState<{element: HTMLElement; close(): void} | null>(null);
    const shown = visible || slot !== null;
    // Only a tab leaves the Editor visible, so only a tab offers to point at blocks in it.
    const locator = useMemo(() => slot && host.openTargetCode && host.getWorkspace ? createEditorBlockLocator({
        vm: vm as LocatorVM, openTargetCode: host.openTargetCode, getWorkspace: host.getWorkspace}) : undefined, [slot !== null, host, vm]);
    const [activeView, setActiveView] = useState<PanelView>('changes');
    const [timelinePreview, setTimelinePreview] = useState(false);
    // The commit shown in place of the uncommitted changes, known before it is read, and the branch it was chosen on.
    const [viewed, setViewed] = useState<{oid: string; branch?: string} | null>(null);
    const viewedCommit = timelinePreview ? viewed?.oid ?? null : null;
    const [onlySelectedFiles, setOnlySelectedFiles] = useState(false);
    const [timelineShare, setTimelineShare] = useState(100 / 3);
    const [timelineOpen, setTimelineOpen] = useTimelineOpen();
    const [timelineZoom, setTimelineZoom] = useState(1);
    const [sendSelection, setSendSelection] = useState<string | null>(null);
    const [prSelection, setPrSelection] = useState<string | null>(null);
    const [prOpened, setPrOpened] = useState(false);
    const [prDraft, setPrDraft] = useState<PullRequestDraft>({base: '', title: '', body: ''});
    const [, updateConnection] = useState(0);
    const [connectionBusy, setConnectionBusy] = useState(false);
    const [connectionOpen, setConnectionOpen] = useState<boolean | 'continue' | {remote: string; write: boolean}>(false);
    const [release, setRelease] = useState<{github: string | null; exportProject?: () => void}>();
    const [gitHubLinksOpen, setGitHubLinksOpen] = useState(false);
    const [panelId] = useState(() => `twgit-${++nextPanelId}`);
    const [locale, setLocale] = useState(document.documentElement.lang || 'en');
    const currentLanguage = useRef(locale);currentLanguage.current = locale;
    const [unsavedPaths, setUnsavedPaths] = useState<ReadonlySet<string>>(new Set());
    useEffect(() => {
        if (!shown || !host.unsavedProjectPaths) return;
        const update = () => {
            const paths = host.unsavedProjectPaths?.();
            if (paths) setUnsavedPaths(paths);
        };
        let timer: ReturnType<typeof setTimeout>;
        const schedule = () => {clearTimeout(timer); timer = setTimeout(update, 100);};
        update();
        const stop = host.subscribeProjectEdits?.(schedule);
        return () => {clearTimeout(timer); stop?.();};
    }, [shown, host]);
    const [, updateViews] = useState(0);
    useEffect(() => views?.subscribe(() => updateViews(value => value + 1)), [views]);
    const panelBusy = state.busy || views?.busy(controller) === true;
    const [sendState, setSendState] = useState<{repository: Repository; snapshot: Snapshot; value?: SendStatus}>();
    useEffect(() => {
        const repository = state.repository, snapshot = state.snapshot;
        if (!shown || !repository || !snapshot || panelBusy || (!host.connectionSettings && activeView !== 'sync')) return;
        let active = true;
        void repository.readSendStatus().then(value => {
            if (!active) return;
            if (value.head !== snapshot.head || value.branch !== snapshot.branch) {
                setSendState({repository, snapshot});
                return;
            }
            setSendState({repository, snapshot, value});
            setSendSelection(selected => value.commits.some(commit => commit.oid === selected) ? selected : value.commits[0]?.oid ?? null);
        }, () => {if (active) setSendState({repository, snapshot});});
        return () => {active = false;};
    }, [shown, state.repository, state.snapshot, panelBusy, host.connectionSettings, activeView]);
    useEffect(() => {
        if (!shown && state.notice) setState(previous => ({...previous, notice: undefined}));
    }, [shown, state.notice]);
    useEffect(() => {
        setTimelinePreview(false);setOnlySelectedFiles(false);setPrSelection(null);setPrOpened(false);
        setPrDraft({base: '', title: '', body: ''});
    }, [state.repository]);
    useEffect(() => {
        if (timelinePreview && !panelBusy && !state.commit) setTimelinePreview(false);
    }, [timelinePreview, panelBusy, state.commit]);
    const current = useRef(state);
    current.current = state;
    const epoch = useRef(0);
    const running = useRef(false);
    const refreshPending = useRef<false | 'panel' | 'explorer'>(false);
    const remoteRequest = useRef<AbortController>();
    const [mergeStart, setMergeStart] = useState<{repository: Repository; ref: string}>();
    const alive = useRef(true);
    const opening = useRef(false);
    // Which repository the host last asked for, and how many projects finished loading.
    const requested = useRef(0);
    const loads = useRef(0);
    const dialog = useRef<HTMLDivElement>(null);
    // A closed panel reads nothing; a refresh asked while it is closed waits until it opens again.
    const shownRef = useRef(false);
    const deferred = useRef(false);
    const panelView = useRef(activeView);
    panelView.current = activeView;
    // The last fingerprint acted on, so a failing read or an open diff is not retried on every check.
    const handled = useRef<string | null>(null);
    const labels = labelsFor(locale);
    // A background refresh never drops a user's operation: the operation waits for that refresh instead.
    const background = useRef<Promise<void> | null>(null);
    const operationDone = useRef<Promise<void> | null>(null);
    /** Whether an operation ran to the end, or the message the panel shows for why it did not. */
    const run = async (operation: () => Promise<Partial<State>>, automatic = false, keepNotice = false, waitForOwn = false): Promise<HistoryActionResult> => {
        if (running.current && !automatic && background.current) await background.current;
        while (views?.busy(controller) || waitForOwn && running.current)
            await (views?.busy(controller) ? views.wait() : operationDone.current);
        if (running.current || !alive.current) return {done: false};
        let finish = () => {};
        operationDone.current = new Promise(resolve => {finish = resolve;});
        views?.start(controller);
        let settle = () => {};
        if (automatic) background.current = new Promise(resolve => {settle = resolve;});
        running.current = true;
        const ticket = ++epoch.current;
        // An automatic refresh keeps the current error and notice, such as an uncertain push result. It also
        // leaves the controls enabled: an operation clicked meanwhile waits for it above, whereas a button
        // that turned disabled under the pointer would swallow the click.
        // A host-triggered read (keepNotice) runs right after the operation it follows, so it keeps that operation's
        // error as well as its notice: clearing it here would hide why the operation did nothing.
        if (!automatic) setState(previous => ({...previous, busy: true, error: keepNotice ? previous.error : null,
            notice: keepNotice ? previous.notice : undefined}));
        try {
            const update = await operation();
            if (epoch.current === ticket) {
                setState(previous => ({...previous, ...update, busy: automatic ? previous.busy : false}));
                if ('repository' in update || 'snapshot' in update || 'openedVersion' in update)
                    views?.share(controller, {...current.current, ...update});
            }
            return {done: true};
        } catch (error) {
            if (epoch.current !== ticket) return {done: false};
            if ((error as {code?: string})?.code === 'cancelled') {
                setState(previous => ({...previous, busy: false})); return {done: false};
            }
            // The collaboration host reports a chosen account that has no confirmed name and email as `identity`, and
            // pair work that another tab holds as `otherTab`.
            const hostCode = (error as {code?: string})?.code;
            const code = error instanceof GitPanelError ? error.code :
                hostCode === 'identity' || hostCode === 'otherTab' ? hostCode : 'failed';
            // A background read that met another tool still writing tries again on the next check, without an alert.
            if (automatic && code === 'changed') {
                handled.current = null;
                return {done: false};
            }
            const localized = labels[code as keyof typeof labels];
            const message = typeof localized === 'string' ? localized : labels.failed;
            setState(previous => ({...previous, error: automatic && previous.error ? previous.error : message,
                busy: automatic ? previous.busy : false, diff: null,
                commit: previous.commit && {...previous.commit, diff: null}}));
            return {done: false, error: message};
        } finally {
            running.current = false;
            operationDone.current = null; finish();
            views?.end(controller);
            // A result dropped by a newer load still ends the busy state, unless a refresh follows at once.
            if (epoch.current !== ticket && !refreshPending.current && alive.current) {
                setState(previous => ({...previous, busy: false}));
            }
            if (automatic) {background.current = null; settle();}
            if (refreshPending.current) {
                const refreshExplorer = refreshPending.current === 'explorer';
                refreshPending.current = false;
                queueMicrotask(() => void controller.refresh(false, refreshExplorer));
            }
        }
    };
    controller.open = (language, inactive = false) => {
        if (views?.route(controller, language, inactive)) return;
        setLocale(language);
        const opened = host.openPanel?.({reference: {providerId: 'turbowarp-plus-git', documentId: views?.documentId(controller) ?? 'local-git'},
            openInNewTab: views ? () => views.duplicate(currentLanguage.current) : undefined,
            renameTab: views ? title => views.rename(controller, title) : undefined,
            canClose: views ? () => views.canClose() : undefined, subscribeCloseState: views?.subscribe,
            filename: 'Git', title: views?.title(controller, language) ?? labelsFor(language).title, icon: repositoryTabIcon, transient: true, inactive,
            mount(element, close) {
                setVisible(false);
                setSlot({element, close});
                views?.opened(controller, true, close);
                return {requestClose: close, dispose() {
                    views?.opened(controller, false);
                    setSlot(previous => previous?.element === element ? null : previous);
                    views?.remove(controller);
                }};
            }});
        if (!opened && !inactive) setVisible(true);
    };
    const closePanel = () => {
        if (slot) slot.close();
        else setVisible(false);
    };
    const openProjectPath = async (root: FileSystemDirectoryHandle) => {
        const directory = host.projectDirectory?.();
        return directory ? (await resolveFromRoot(root, directory))?.join('/') ?? null : null;
    };
    const repositoryName = async (root: FileSystemDirectoryHandle) => {
        try {return await host.repositoryName?.(root);}
        catch {return undefined;}
    };
    controller.refresh = async (automatic = false, whileHidden = false) => {
        if (!alive.current || !current.current.repository) return;
        if (!shownRef.current && !whileHidden) {
            deferred.current = true;
            return;
        }
        if (running.current) {
            if (!automatic) refreshPending.current = whileHidden ? 'explorer' : refreshPending.current || 'panel';
            return;
        }
        // A host-triggered read must not dismiss the snackbar for the operation it is refreshing after.
        await run(async () => {
            const {repository} = current.current;
            const project = current.current.project ?? await openProjectPath(repository!.root);
            const name = await repositoryName(repository!.root);
            // A save or a Git command may still be finishing its writes; read again briefly before reporting a change.
            for (let attempt = 1; ; attempt++) {
                try {
                    const snapshot = await repository!.read(project ?? '');
                    return {project, repositoryName: name, snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null};
                } catch (error) {
                    if (!(error instanceof GitPanelError && error.code === 'changed') || attempt >= 5) throw error;
                    await new Promise(resolve => setTimeout(resolve, 200 * attempt));
                }
            }
        }, automatic, true);
    };
    useEffect(() => {
        alive.current = true;
        const unsubscribe = host.subscribe?.(event => {
            // A history from a link belongs to the project the link opened, not to the next one.
            if (event === 'loaded' && readOnly) return controller.clearRepository();
            if ((event === 'loaded' || event === 'folder') && !opening.current) {
                epoch.current++;
                if (event === 'loaded') loads.current++;
                else requested.current++;
                // An operation still running stays busy; its end, or the refresh queued after it, clears the flag.
                setState(previous => ({...previous, project: null, snapshot: null, changes: [],
                    openedVersion: undefined, selected: null, diff: null, commit: null, busy: running.current}));
                queueMicrotask(() => void controller.refresh());
            }
        });
        return () => {alive.current = false; epoch.current++; remoteRequest.current?.abort(); unsubscribe?.();};
    }, [host]);
    useEffect(() => {
        shownRef.current = shown;
        if (shown && deferred.current) {
            deferred.current = false;
            void controller.refresh();
        }
    }, [shown]);
    // The branches the branch buttons show: those of the last snapshot, or newer ones read while the panel is not in view.
    const [refs, setRefs] = useState<BranchRefs | null>(null);
    useEffect(() => {
        if (!state.repository) setRefs(null);
        else if (state.snapshot) setRefs(refsOf(state.snapshot));
    }, [state.repository, state.snapshot]);
    const [followers, setFollowers] = useState(controller.followers());
    useEffect(() => {
        controller.onFollowers = setFollowers;
        // A button may have started following before the panel was mounted.
        setFollowers(controller.followers());
        return () => {controller.onFollowers = () => {};};
    }, []);
    // While the panel is open, notice Git commands, agents and editors that change the repository outside the Editor.
    // While a branch button follows it, read the refs at the same moments, so the button follows branch changes. Out of
    // view that is all it reads; the panel reads everything again when it comes into view.
    const following = followers > 0;
    useEffect(() => {
        const repository = state.repository;
        if (!repository || !shown && !following) return;
        return watchRepository(document, repository.root, async stopped => {
            const {snapshot} = current.current;
            if (running.current || current.current.repository !== repository) return;
            // A tab behind another one has no boxes; it reads again when it is shown.
            const inView = shown && !!dialog.current && dialog.current.getClientRects().length > 0;
            // The probe covers only the current branch, so the buttons need the refs even while the panel is in view.
            if (following) {
                const next = await repository.refs();
                if (stopped() || running.current || current.current.repository !== repository) return;
                setRefs(previous => sameRefs(previous, next) ? previous : next);
            }
            if (!inView || !snapshot) return;
            const probe = await repository.probe(snapshot.scope);
            if (stopped() || probe === 'locked' || probe === snapshot.probe || probe === handled.current ||
                current.current.snapshot !== snapshot) return;
            handled.current = probe;
            const {selected, commit} = current.current;
            const activeView = panelView.current;
            // Keep an open diff, commit or review in place and ask for a refresh instead.
            if (activeView === 'changes' && selected || activeView === 'history' && commit) {
                setState(previous => previous.snapshot === snapshot ? {...previous, notice: labelsFor(locale).outdated} : previous);
            } else await controller.refresh(true);
        });
    }, [shown, following, state.repository, locale]);
    useEffect(() => {
        if (!visible || slot) return;
        const previous = document.activeElement as HTMLElement | null;
        dialog.current?.focus();
        return () => {if (previous?.isConnected) previous.focus();};
    }, [visible, slot]);
    const loadRepository = async (root: FileSystemDirectoryHandle, project: string | null, disconnect = true) => {
        const repository = await openRepository(root);
        const snapshot = await repository.read(project ?? '');
        const defaultProject = await repository.defaultProject(await repository.browse());
        const name = await repositoryName(root);
        if (disconnect) await host.connectionSettings?.disconnect();
        setElements({});
        return {...initial, repository, repositoryName: name, snapshot, project, defaultProject, changes: snapshot.changes};
    };
    controller.selectRepository = async (root, directory) => {
        const wanted = ++requested.current;
        const read = () => run(async () => {
            const relative = await resolveFromRoot(root, directory);
            if (!relative) throw new GitPanelError('invalid');
            const previous = current.current.repository;
            const disconnect = !previous || !await previous.root.isSameEntry(root);
            const project = relative.join('/');
            // The host can rebind the same handle after the reload has already refreshed the panel.
            if (!disconnect && current.current.project === project && current.current.openedVersion) return {};
            return loadRepository(root, project, disconnect);
        }, false, false, true);
        let loaded = loads.current;
        let result = await read();
        // A project that finishes loading meanwhile, as when a second tab joins the first, drops what was read. The
        // repository is still the one the host asked for, so read it again.
        while (result.done && alive.current && requested.current === wanted && loads.current !== loaded) {
            loaded = loads.current;
            result = await read();
        }
        const bound = result.done && requested.current === wanted;
        if (bound && host.openPanel) controller.open(locale, true);
        return bound;
    };
    const chooseRoot = async () => {
        const view = document.defaultView as PickerWindow;
        return run(async () => {
            let root: FileSystemDirectoryHandle | null;
            try {
                root = host.chooseRoot ? await host.chooseRoot() :
                    await view.showDirectoryPicker!({id: 'turbowarp-plus-git-root', mode: 'readwrite'});
            } catch (error) {
                if ((error as DOMException).name === 'AbortError') return {};
                throw error;
            }
            if (!root) return {};
            return loadRepository(root, await openProjectPath(root));
        });
    };
    const projectReloadBlocked = () => host.isProjectDirty() || host.isProjectRunning?.() ||
        !!host.unsavedProjectPaths?.()?.size;
    const openProject = (path: string, verify?: {branch: string; head: string}) => run(async () => {
        const repository = state.repository!;
        if (current.current.repository !== repository) return {};
        const ticket = epoch.current;
        const directory = await repository.openProject(path);
        const fingerprint = () => verify ? repository.projectCheckoutFingerprint(path, verify).catch(() => null) : null;
        const before = await fingerprint();
        if (epoch.current !== ticket) return {};
        if (verify) {
            const {head, branch} = await repository.readHead();
            if (epoch.current !== ticket) return {};
            if (head !== verify.head || branch !== verify.branch) throw new GitPanelError('changed');
            if (projectReloadBlocked()) throw new GitPanelError('switchUnsafe');
        }
        // The host asks only while the open project has unsaved edits, so the question is put to the person first.
        const replace = verify ? false : !host.isProjectDirty() || await confirmGit(document, locale,
            {title: labels.replaceTitle, message: labels.replace, confirmLabel: labels.replaceConfirm, destructive: true});
        if (epoch.current !== ticket) return {};
        if (!verify && !replace) return {notice: state.notice};
        opening.current = true;
        try {
            const confirmReplace = () => replace;
            const result = verify && host.reloadProject ? await host.reloadProject(directory, confirmReplace) :
                await host.openProject(directory, confirmReplace);
            if (result === 'cancelled') return {notice: state.notice};
        } catch (error) {
            if (epoch.current === ticket) setState(previous => ({...previous, openedVersion: undefined}));
            throw error;
        } finally {opening.current = false;}
        // Loading the project brings its code to the front; keep the panel the person is working in in front of it.
        if (slot) controller.open(locale);
        if (epoch.current !== ticket) return {};
        setState(previous => ({...previous, project: path, snapshot: null, changes: [], openedVersion: undefined,
            selected: null, diff: null, commit: null}));
        const snapshot = await repository.read(path);
        const openedVersion = verify && before !== null && snapshot.head === verify.head && snapshot.branch === verify.branch &&
            before === await fingerprint() ? {...verify, project: path} : undefined;
        return {project: path, snapshot, openedVersion, changes: snapshot.changes, selected: null, diff: null, commit: null};
    });
    const commitView = activeView === 'history' || activeView === 'changes' && timelinePreview;
    const commit = commitView ? state.commit : null;
    const changes = commitView ? commit?.changes ?? noChanges : state.changes;
    const selected = commitView ? commit?.selected : state.selected;
    const diff = commitView ? commit?.diff : state.diff;
    const selectFile = (selectedFile: FileChange) => run(async () => {
        const file = {selected: selectedFile, diff: await state.repository!.readDiff(state.snapshot!, selectedFile)};
        return commit ? {commit: {...commit, ...file}} : file;
    });
    const [elements, setElements] = useState<{changes?: string; history?: string}>({});
    const commitChangeList = useRef<HTMLDivElement>(null);
    const revealCommit = useRef<string | null>(null);
    useEffect(() => {
        if (!shown || !commit || revealCommit.current !== commit.oid) return;
        // The graph expands the selected record before the next frame, including selections from the drawer.
        const view = document.defaultView!;
        const frame = view.requestAnimationFrame(() => {
            if (revealCommit.current !== commit.oid || !commitChangeList.current) return;
            revealCommit.current = null;
            if (activeView === 'changes' && timelinePreview) {
                const aside = commitChangeList.current.closest('aside');
                if (aside) aside.scrollTop = 0;
            } else commitChangeList.current.scrollIntoView({block: 'start'});
        });
        return () => view.cancelAnimationFrame(frame);
    }, [shown, commit, activeView, timelinePreview]);
    const view = commitView ? 'history' : 'changes';
    const element = elements[view] ?? null;
    const [fileListOpen, setFileListOpen] = useState(false);
    const pending = useMemo(() => {
        const files = new Map<string, FileChange>();
        // Compose HEAD → index and index → working tree for paths changed in both.
        for (const change of state.changes) {
            const earlier = files.get(change.path);
            const combined = earlier ? {...change, before: earlier.before, oldMode: earlier.oldMode, fromHead: true} : change;
            if (combined.before === combined.after && combined.oldMode === combined.newMode) files.delete(change.path);
            else files.set(change.path, combined);
        }
        return files;
    }, [state.changes]);
    const prefix = state.project ? state.project + '/' : '';
    const unsaved = useMemo(() => new Set(state.project !== null ? [...unsavedPaths].map(path => prefix + path) : []),
        [state.project, prefix, unsavedPaths]);
    const savedFiles = useMemo(() => [...pending.values()].filter(change => !unsaved.has(change.path))
        .sort((first, second) => first.path.localeCompare(second.path)), [pending, unsaved]);
    // Which files keep their changes, known before the person asks to discard them.
    const [discardRefusals, setDiscardRefusals] = useState<{files: readonly FileChange[]; reasons: ReadonlyMap<string, DiscardRefusal>} | null>(null);
    const readRefusals = shown && activeView === 'changes' && !!host.localWrite && savedFiles.length > 0;
    useEffect(() => {
        const repository = state.repository;
        if (!repository || !readRefusals) return;
        let live = true;
        const publish = (reasons: ReadonlyMap<string, DiscardRefusal>) => {if (live) setDiscardRefusals({files: savedFiles, reasons});};
        repository.planDiscard(savedFiles.map(file => file.path)).then(({refused}) =>
            publish(new Map(refused.map(({path, reason}) => [path, reason]))), () => publish(new Map()));
        return () => {live = false;};
    }, [state.repository, readRefusals, savedFiles]);
    // The state before project changes were discarded last, while it can still come back.
    const [discardUndo, setDiscardUndo] = useState<{snapshot: Snapshot; undo: DiscardUndo | null} | null>(null);
    const readUndo = shown && activeView === 'changes' && !!host.localWrite;
    useEffect(() => {
        const {repository, snapshot} = state;
        if (!repository || !snapshot || !readUndo) return;
        let live = true;
        const publish = (undo: DiscardUndo | null) => {if (live) setDiscardUndo({snapshot, undo});};
        repository.readDiscardUndo().then(publish, () => publish(null));
        return () => {live = false;};
    }, [state.repository, state.snapshot, readUndo]);
    const worktreeChanges = useProjectChanges(state.repository, state.snapshot, state.project, null, savedFiles);
    const historyChanges = useProjectChanges(state.repository, state.snapshot, state.project,
        state.commit?.oid ?? null, state.commit?.changes ?? noChanges);
    const projectChanges = commitView ? historyChanges : worktreeChanges;
    const openDiff = (change: FileChange) => {
        setElements(previous => ({...previous, [view]: undefined}));
        void selectFile(change);
    };
    const openFile = (file: ChangedFile) => {
        const change = commitView ? changes.find(item => item.path === file.path && item.group === file.group) : pending.get(file.path);
        if (change) openDiff(change);
    };
    const openElement = (key: string) => {
        setElements(previous => ({...previous, [view]: key}));
        setState(previous => commitView ? {...previous, commit: previous.commit &&
            {...previous.commit, selected: null, diff: null}} : {...previous, selected: null, diff: null});
    };
    const selectCommit = (oid: string, request?: {repository: Repository; refresh: boolean; preview?: boolean}) => run(async () => {
        const {repository, snapshot, project} = current.current;
        if (!repository || (request && repository !== request.repository)) throw new GitPanelError('changed');
        if (request) setState(previous => ({...previous, commit: null}));
        const readSnapshot = () => repository.read(project ?? '');
        let baseline = request?.refresh || !snapshot ? await readSnapshot() : snapshot;
        const changes = await repository.historyChanges(baseline, oid).catch(async error => {
            // The drawer follows Git refs even while the panel's snapshot is out of date.
            if (!request || !(error instanceof GitPanelError) || error.code !== 'changed') throw error;
            baseline = await readSnapshot();
            return repository.historyChanges(baseline, oid);
        });
        const projectPath = [project, 'project.source.json'].filter(Boolean).join('/');
        const selected = request?.preview ? changes.find(change => change.path === projectPath) ?? changes[0] ?? null : null;
        const diff = selected ? await repository.readDiff(baseline, selected) : null;
        setElements(previous => ({...previous, history: undefined}));
        if (request) revealCommit.current = oid;
        return {
            ...(baseline !== snapshot ? {snapshot: baseline, changes: baseline.changes, selected: null, diff: null} : {}),
            commit: {oid, info: await repository.readCommitInfo(oid), changes, selected, diff}
        };
    });
    controller.openCommit = (language, repository, oid) => {
        if (current.current.repository !== repository) return;
        // Read a deferred refresh together with the commit so reopening cannot clear the new selection.
        const refresh = deferred.current;
        deferred.current = false;
        setActiveView('changes');
        setTimelinePreview(true);
        setViewed({oid});
        controller.open(language);
        void selectCommit(oid, {repository, refresh, preview: true});
    };
    const isConnected = () => host.connectionSettings?.getView().state.status === 'connected';
    // The operation that waits for the connection dialog; it is told whether there is a connection once that closes.
    const waitingSignIn = useRef<((connected: boolean) => void) | null>(null);
    /** Asks to sign in while GitHub is not connected. Resolves whether the operation can go on. */
    const signIn = async () => {
        const repository = current.current.repository;
        if (isConnected()) return true;
        if (!repository || !canSignIn(host.connectionSettings)) return false;
        // Such a host signs in with its own window and does not tell when that is done.
        if (host.connectionSettings!.openAccountSettings) {controller.connect(currentLanguage.current); return false;}
        waitingSignIn.current?.(false);
        const connected = await new Promise<boolean>(resolve => {
            waitingSignIn.current = resolve;
            setConnectionOpen('continue');
        });
        return connected && alive.current && current.current.repository === repository;
    };
    useEffect(() => {
        if (connectionOpen) return;
        const settle = waitingSignIn.current;
        waitingSignIn.current = null;
        settle?.(isConnected());
    }, [connectionOpen]);
    useEffect(() => () => {waitingSignIn.current?.(false); waitingSignIn.current = null;}, []);
    const remoteOperation = async (operation: RemoteOperation, signedIn = false): Promise<void> => {
        const repository = current.current.repository;
        const getSession = host.connectionSettings?.getSession;
        if (!repository || !getSession) return;
        // A public repository can be read without an account.
        if (!isConnected() && !(operation === 'fetch' && publicReadOrigin(host.connectionSettings))) {
            if (signedIn || !await signIn()) return;
            signedIn = true;
        }
        let sessionEnded = false;
        if (operation === 'push' && !await confirmGit(document, locale,
            {title: labels.confirmPushTitle, message: labels.confirmPush, confirmLabel: labels.confirmPushButton})) return;
        await run(async () => {
            const ticket = epoch.current;
            const request = new AbortController();
            remoteRequest.current = request;
            let mergeFrom: string | undefined;
            let unpublished: boolean | undefined;
            try {
                const execute = (session: typeof getSession) => repository.remoteOperation(operation, session, () => {
                    if (epoch.current !== ticket) throw new GitPanelError('changed');
                    if (operation === 'pull' && (host.isProjectDirty() || host.isProjectRunning?.()))
                        throw new GitPanelError('pullUnsafe');
                }, request.signal, !!host.previewProjectVersion && current.current.project !== null,
                operation === 'fetch' ? publicReadOrigin(host.connectionSettings) : undefined);
                const result = operation === 'push' && host.collaboration ?
                    await host.collaboration.runPush(repository.root, execute) : await execute(getSession);
                mergeFrom = result?.mergeFrom;
                unpublished = result?.unpublished;
            } catch (error) {
                sessionEnded = ticket === epoch.current && error instanceof GitPanelError && error.code === 'session';
                throw error;
            } finally {
                remoteRequest.current = undefined;
            }
            const snapshot = await repository.read(current.current.project ?? '');
            if (mergeFrom && epoch.current === ticket) {
                setMergeStart({repository, ref: mergeFrom});
                return {snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null};
            }
            return {snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null,
                notice: unpublished ? labels.fetchedUnpublished :
                    operation === 'pull' && current.current.project !== null ? labels.pulledProject : labels.remoteDone};
        // Signing in makes the host refresh the panel. An operation the person confirmed waits for that instead of being dropped.
        }, false, false, true);
        // GitHub refused before anything was sent, as for a private repository or an expired sign-in.
        if (sessionEnded && !signedIn && !isConnected() && await signIn()) await remoteOperation(operation, true);
    };
    const [originEdit, setOriginEdit] = useState<{repository: Repository; origin?: string}>();
    /** The repository is read anew afterwards: everything that was shown about GitHub was about the previous origin. */
    const changeOrigin = async (from: string | undefined, to: string | null) => {
        const repository = current.current.repository;
        if (!repository || !host.localWrite) return;
        const words = originWords(locale);
        if (to === null && !await confirmGit(document, locale, {title: words.detachTitle, confirmLabel: words.detachAction, destructive: true,
            message: words.detachMessage.replace('{name}', () => originName(from ?? '', locale))})) return;
        await run(async () => {
            const ticket = epoch.current;
            const {project, openedVersion} = current.current;
            await repository.writeOrigin({from, to}, () => {
                if (epoch.current !== ticket || current.current.repository !== repository) throw new GitPanelError('changed');
            });
            return {...await loadRepository(repository.root, project), openedVersion,
                notice: to === null ? words.detached : words.done.replace('{name}', () => originName(to, locale))};
        });
    };
    const readOrigin = useMemo(() => {
        const repository = state.repository;
        if (!repository || panelBusy) return undefined;
        return async () => {
            const ticket = epoch.current;
            const remote = await repository.readOrigin();
            return epoch.current === ticket ? remote : undefined;
        };
    }, [state.repository, panelBusy]);
    // A connected GitHub connection reads pull request contents over Git Smart HTTP, so private repositories work too.
    const pullRequestConnection = useMemo(() => {
        const settings = host.connectionSettings;
        const getSession = settings?.getSession;
        return getSession ? {getSession, connected: () => settings.getView().state.status === 'connected',
            reviewGranted: () => settings.getView().review === true,
            requestReview: (remote: string) => {
                const view = settings.getView();
                if (view.state.status === 'connected' && !view.review) setConnectionOpen({remote, write: view.write === true});
            },
            ...settings.modes.length > 0 && {signIn: () => void signIn()},
            writeGranted: () => settings.getView().write === true} : undefined;
    }, [host]);
    const [message, setMessage] = useState('');
    // undefined while unknown, null when this repository's Git settings name no author.
    const [configuredAuthor, setConfiguredAuthor] = useState<GitAuthor | null | undefined>(undefined);
    const [authorDraft, setAuthorDraft] = useState<GitAuthor>(readSavedAuthor);
    useEffect(() => {
        const repository = state.repository;
        if (!repository?.readConfiguredAuthor) {setConfiguredAuthor(undefined); return;}
        let live = true;
        repository.readConfiguredAuthor().then(author => {if (live) setConfiguredAuthor(author);},
            () => {if (live) setConfiguredAuthor(undefined);});
        return () => {live = false;};
    // Plus Editor never writes Git settings, so the author is read once for each repository, not after every commit.
    }, [state.repository]);
    const [recentCommit, setRecentCommit] = useState<{repository: Repository; oid: string} | null>(null);
    const [commitSelection, setCommitSelection] = useState<{
        repository: Repository; branch: string; head: string | null; scope: string; paths: ReadonlySet<string>;
        elements: ReadonlySet<string>;
    } | null>(null);
    const localOperation = (request: LocalOperation | ((repository: Repository, guard: () => void) => Promise<LocalOperation>),
        notice?: string, isCurrent = () => true, waitForOwn = false) => {
        const repository = current.current.repository;
        if (!repository || !host.localWrite) return Promise.resolve<HistoryActionResult>({done: false});
        return run(async () => {
            const ticket = epoch.current;
            const guard = () => {
                if (epoch.current !== ticket || current.current.repository !== repository || !isCurrent()) {
                    throw new GitPanelError('changed');
                }
            };
            guard();
            let operation = typeof request === 'function' ? await request(repository, guard) : request;
            let attribution: CommitAttribution | null | undefined;
            const recording = operation.kind === 'commit' || operation.kind === 'amendCommit';
            if ((operation.kind === 'commit' || operation.kind === 'amendCommit') && host.collaboration) {
                attribution = await host.collaboration.prepareCommit(repository.root, operation.message);
                guard();
                if (attribution === null) return {};
                // Amending would put pair work into a commit without its record.
                if (attribution?.collaboration && operation.kind === 'amendCommit') throw new GitPanelError('amendPair');
                if (attribution) operation = {...operation, message: attribution.message,
                    author: attribution.author, explicitAuthor: true};
            }
            const check = () => {
                guard();
                // Staging records the saved files; edits still in the Editor would be left out without a word.
                if (operation.kind === 'stage' && host.isProjectDirty()) throw new GitPanelError('saveFirst');
                if ((operation.kind === 'commit' || operation.kind === 'amendCommit') && operation.selection) {
                    const {project} = current.current;
                    const pending = host.unsavedProjectPaths?.();
                    const prefix = project ? project + '/' : '';
                    if (project !== null && operation.selection.files.some(({path}) => path.startsWith(prefix) &&
                        (pending ? pending.has(path.slice(prefix.length)) : host.isProjectDirty())))
                        throw new GitPanelError('saveFirst');
                }
                // Switching replaces the files the Editor opened, like pull.
                if ((operation.kind === 'switchBranch' || (operation.kind === 'createBranch' && operation.checkout)) &&
                    (host.isProjectDirty() || host.isProjectRunning?.())) throw new GitPanelError('switchUnsafe');
            };
            check();
            if (!('paths' in operation) || operation.paths.length) {
                const oid = await repository.localOperation(operation, check);
                if (oid && attribution?.collaboration) await host.collaboration!.committed(repository.root, oid, attribution.collaboration);
            }
            if (recording) setMessage('');
            const snapshot = await repository.read(current.current.project ?? '');
            if (recording && snapshot.head) {
                setRecentCommit({repository, oid: snapshot.head});
                setTimelinePreview(false);
            }
            const update = {snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null,
                notice: operation.kind === 'commit' || operation.kind === 'amendCommit' ?
                    (operation.kind === 'commit' ? labels.commitAdded : labels.commitAmended)
                        .replace('{message}', () => (operation as {message: string}).message.trim().split(/\r?\n/, 1)[0]) : notice};
            if (operation.kind !== 'stage' && operation.kind !== 'unstage') return update;
            const active = current.current.selected;
            if (!active) return update;
            const group = operation.paths.includes(active.path) ?
                (operation.kind === 'stage' ? 'staged' : active.group === 'staged' ? 'unstaged' : active.group) : active.group;
            const matching = snapshot.changes.filter(change => change.path === active.path);
            const selected = matching.find(change => change.group === group) ?? matching[0];
            if (!selected) return update;
            try {
                return {...update, selected, diff: await repository.readDiff(snapshot, selected)};
            } catch (error) {
                if (error instanceof GitPanelError && error.code === 'changed') return {...update, notice: labels.outdated};
                throw error;
            }
        }, false, false, waitForOwn);
    };
    /** The commit being corrected, and the message the form held before. It ends when HEAD moves. */
    const [amendment, setAmendment] = useState<{repository: Repository; branch: string; oid: string; message: string; draft: string} | null>(null);
    const amending = amendment && amendment.repository === state.repository && amendment.oid === state.snapshot?.head &&
        amendment.branch === state.snapshot.branch ? amendment : null;
    useEffect(() => {
        if (!amendment || amending) return;
        setMessage(amendment.draft);
        setAmendment(null);
    }, [amendment, amending]);
    const readAmendment = async (repository: Repository) => {
        const value = await repository.commitAmendment();
        const factory = document.defaultView?.indexedDB;
        if (factory && await hasUnfinishedCommit(createIndexedDbSaveCommitJournal(factory), repository.root, value.branch, value.oid))
            throw new GitPanelError('amendQueued');
        return value;
    };
    const toggleAmend = (on: boolean) => {
        const repository = state.repository;
        if (!on) {
            if (amending) setMessage(amending.draft);
            setAmendment(null);
        } else if (repository) void run(async () => {
            const value = await readAmendment(repository);
            setAmendment({repository, ...value, draft: message});
            setMessage(value.message);
            return {};
        });
    };
    const [newBranch, setNewBranch] = useState('');
    const [switchAfterCreate, setSwitchAfterCreate] = useState(true);
    const changeBranch = async (operation: BranchOperation): Promise<HistoryActionResult> => {
        const repository = current.current.repository;
        const project = current.current.project;
        const switching = operation.kind === 'switchBranch' || operation.checkout;
        if (!repository) return {done: false};
        // Tell before switching when the open project folder is not on the branch.
        const at = operation.kind === 'createBranch' ? operation.at : undefined;
        if (switching && project && !(operation.kind === 'createBranch' && !operation.fromRemote && !at) &&
            !await (at ? repository.hasFolder(at, project, 'commit') :
                repository.hasFolder(operation.name, project, operation.kind === 'createBranch' && operation.fromRemote)) &&
            !await confirmGit(document, locale, {title: labels.projectMissingTitle, message: labels.projectMissing,
                confirmLabel: labels.projectMissingConfirm})) return {done: false};
        const result = await localOperation(operation, switching ? labels.switched : labels.branchCreated);
        if (operation.kind === 'createBranch' && !operation.fromRemote && !at) setNewBranch('');
        return result;
    };
    const discarding = (repository: Repository) => {
        const ticket = epoch.current;
        const guard = () => {
            if (!alive.current || epoch.current !== ticket || current.current.repository !== repository) throw new GitPanelError('changed');
            if (projectReloadBlocked()) throw new GitPanelError('discardUnsafe');
        };
        guard();
        return guard;
    };
    const afterDiscard = async (repository: Repository, notice: string) => {
        const snapshot = await repository.read(current.current.project ?? '');
        return {snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null, notice};
    };
    /** Goes back to the last commit with the project, or with the row `key` and those that belong to it. */
    const discardProject = (key?: string) => run(async () => {
        const {repository, snapshot, project} = current.current;
        if (!repository || !snapshot || project === null) throw new GitPanelError('changed');
        const guard = discarding(repository);
        const list = typeof worktreeChanges === 'object' ? worktreeChanges.list : null;
        if (key !== undefined && !list) throw new GitPanelError('changed');
        const keys = key === undefined ? [] : linkedElements(list!, key);
        const plan = await repository.planProjectDiscard(snapshot, project, key === undefined ? undefined : {list: list!, keys: new Set(keys)},
            host.validateProjectVersion);
        guard();
        if (!plan.files.length) throw new GitPanelError('discardNothing');
        const rows = key === undefined ? undefined : keys.map(item => findElement(list!, item)!).map(row =>
            ({label: elementLabel(row, locale), status: row.element.status}));
        if (!await confirmProjectDiscard(document, plan, labels, rows)) return {};
        guard();
        await repository.localOperation({kind: 'discardProject', plan}, guard);
        return afterDiscard(repository, labels.discardedProject);
    });
    const undoDiscard = (undo: DiscardUndo) => run(async () => {
        const repository = current.current.repository!;
        const guard = discarding(repository);
        if (!await confirmDiscardUndo(document, undo, labels)) return {};
        guard();
        await repository.localOperation({kind: 'undoDiscard', oid: undo.oid}, guard);
        return afterDiscard(repository, labels.discardUndone);
    });
    const discardChanges = (paths: readonly string[]) => run(async () => {
        const repository = current.current.repository!;
        const guard = discarding(repository);
        const plan = await repository.planDiscard(paths);
        guard();
        if (!plan.files.length) throw new GitPanelError(plan.refused.length ? 'discardRefused' : 'changed');
        if (!await confirmDiscard(document, plan, labels)) return {};
        guard();
        await repository.localOperation({kind: 'discard', plan: {...plan, refused: []}}, guard);
        return afterDiscard(repository, plan.files.some(file => file.project) ? labels.discardedProject : labels.discarded);
    });
    const deleteBranch = async (name: string): Promise<BranchDeletionResult> => {
        const repository = current.current.repository;
        if (!repository || !host.localWrite) return {done: false};
        const isCurrent = () => current.current.repository === repository;
        let deletion: BranchDeletion | undefined;
        const inspected = await run(async () => {deletion = await repository.branchDeletion(name); return {};});
        if (!inspected.done) return inspected;
        if (!deletion) return {done: false};
        const {oid, message, checked, containing, unmerged} = deletion;
        const words: Record<string, string> = {name, oid: oid.slice(0, 8), message, checked: checked.join(', '), containing: containing.join(', '),
            others: checked.filter(branch => !containing.includes(branch)).join(', '), count: String(unmerged)};
        const fill = (text: string) => text.replace(/\{(\w+)\}/g, (match, key) => words[key] ?? match);
        if (!await confirmGit(document, locale, unmerged ? {title: labels.deleteBranchUnmergedTitle, message: fill(labels.deleteBranchUnmerged),
            confirmLabel: labels.deleteBranchUnmergedConfirm, destructive: true} :
            {title: labels.deleteBranchTitle, message: fill(words.others ? labels.deleteBranchMergedElsewhere : labels.deleteBranchMerged), confirmLabel: labels.deleteBranchConfirm,
                destructive: true})) return {done: false};
        // The commit confirmed above is the one deleted: a branch that moved meanwhile stays.
        const result = await localOperation({kind: 'deleteBranch', name, oid, unmerged: unmerged > 0}, undefined, isCurrent);
        return result.done ? {done: true, name, oid,
            undo: () => localOperation({kind: 'createBranch', name, at: oid, checkout: false}, undefined, isCurrent)} : result;
    };
    const deleteRemoteBranch = async (name: string): Promise<RemoteBranchDeletionResult> => {
        const repository = current.current.repository;
        const getSession = host.connectionSettings?.getSession;
        if (!repository || !host.localWrite || !getSession) return {done: false};
        /** Signs in first where needed, once more when GitHub no longer takes the sign-in, and reads the branches again after a change. */
        const connected = async (work: (guard: () => void, signal: AbortSignal) => Promise<unknown>, refresh: boolean): Promise<HistoryActionResult> => {
            let signedIn = false;
            for (;;) {
                if (!isConnected()) {
                    if (signedIn || !await signIn()) return {done: false};
                    signedIn = true;
                }
                if (current.current.repository !== repository) return {done: false};
                let sessionEnded = false;
                const result = await run(async () => {
                    const ticket = epoch.current;
                    const request = new AbortController();
                    remoteRequest.current = request;
                    try {
                        await work(() => {
                            if (epoch.current !== ticket || current.current.repository !== repository) throw new GitPanelError('changed');
                        }, request.signal);
                    } catch (error) {
                        sessionEnded = ticket === epoch.current && error instanceof GitPanelError && error.code === 'session';
                        throw error;
                    } finally {
                        remoteRequest.current = undefined;
                    }
                    if (!refresh) return {};
                    const snapshot = await repository.read(current.current.project ?? '');
                    return {snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null};
                }, false, false, true);
                if (result.done || !sessionEnded || signedIn || isConnected()) return result;
            }
        };
        let deletion: RemoteBranchDeletion | undefined;
        const inspected = await connected(async (guard, signal) => {
            deletion = await repository.remoteBranchDeletion(name, getSession, guard, signal);
        }, false);
        if (!inspected.done) return inspected;
        if (!deletion) return {done: false};
        const {oid, gone, pullRequests, checked, containing, unmerged} = deletion;
        // The local branch has the same name as the one on GitHub.
        const told = (branch: string) => branch === name ? labels.localBranchNamed.replace('{name}', () => name) : branch;
        const words: Record<string, string> = {name, repository: deletion.repository, oid: oid.slice(0, 8), message: deletion.message,
            checked: checked.map(told).join(', '), containing: containing.map(told).join(', '), count: String(unmerged),
            pulls: (pullRequests ?? []).map(pull => `#${pull.number}`).join(', ')};
        const fill = (...texts: (string | false)[]) => texts.filter(text => text !== false).join('\n\n')
            .replace(/\{(\w+)\}/g, (match, key) => words[key] ?? match);
        if (pullRequests?.length) {
            const error = fill(labels.remoteBranchUsed);
            setState(previous => ({...previous, error}));
            return {done: false, error};
        }
        const coverage = unmerged ? labels.deleteRemoteBranchUnmerged : containing.length > 0 && labels.deleteRemoteBranchContained;
        if (!await confirmGit(document, locale, gone ? {title: labels.forgetRemoteBranchTitle, confirmLabel: labels.forgetRemoteBranchConfirm,
            message: fill(labels.forgetRemoteBranchMessage, coverage), destructive: true} :
            {title: labels.deleteRemoteBranchTitle, confirmLabel: labels.deleteRemoteBranchConfirm, destructive: true,
                message: fill(labels.deleteRemoteBranchMessage, coverage, pullRequests === null && labels.deleteRemoteBranchUnchecked,
                    labels.deleteRemoteBranchOthers)})) return {done: false};
        const result = await connected((guard, signal) => repository.deleteRemoteBranch({name, oid, gone}, getSession, guard, signal), true);
        return result.done ? {done: true, name, oid, ...!gone && {undo: () => connected((guard, signal) =>
            repository.restoreRemoteBranch(name, oid, getSession, guard, signal), true)}} : result;
    };
    const renameBranch = async (name: string): Promise<BranchRenameResult> => {
        const repository = current.current.repository;
        if (!repository || !host.localWrite) return {done: false};
        const isCurrent = () => current.current.repository === repository;
        // A commit waiting in "Save and Commit" looks for its branch by name.
        const assertNotQueued = async (branch: string) => {
            const factory = document.defaultView?.indexedDB;
            if (factory && await hasUnfinishedCommit(createIndexedDbSaveCommitJournal(factory), repository.root, branch))
                throw new GitPanelError('branchQueued');
        };
        const change = (from: string, to: string, oid: string) => localOperation(async () => {
            await assertNotQueued(from);
            return {kind: 'renameBranch', name: from, to, oid};
        }, undefined, isCurrent);
        let rename: BranchRename | undefined;
        const inspected = await run(async () => {
            await assertNotQueued(name);
            rename = await repository.branchRename(name);
            return {};
        });
        if (!inspected.done) return inspected;
        if (!rename) return {done: false};
        const to = await askBranchName(document, rename, labels);
        if (to === null) return {done: false};
        const result = await change(name, to, rename.oid);
        return result.done ? {done: true, name, to, undo: async () => {
            // Commits made since then stay on the branch.
            let oid: string | undefined;
            const read = await run(async () => {oid = (await repository.branchRename(to)).oid; return {};});
            return oid ? change(to, name, oid) : read;
        }} : result;
    };
    const {reportDeletion, reportRemoteDeletion, reportRename, element: deletionSnackbar} = useBranchSnackbar(locale, false,
        {open: () => {}, reload: () => {}}, () => dialog.current?.focus(), true);
    // The panel shows a refusal itself; only a deletion or a new name, with its Undo, is told here.
    const deleteBranchHere = async (name: string) => {
        const result = await deleteBranch(name);
        if (result.done) reportDeletion(result);
    };
    const deleteRemoteBranchHere = async (name: string) => {
        const result = await deleteRemoteBranch(name);
        if (result.done) reportRemoteDeletion(result);
    };
    const renameBranchHere = async (name: string) => {
        const result = await renameBranch(name);
        if (result.done) reportRename(result);
    };
    /**
     * Opens a pull request version fetched over the connection: creates `pr/<number>` at its head (or reuses that
     * branch when it already points there), switches to it with the same refusals as any switch, and opens the project
     * folder again from it. The branch the person was on stays, so switching back is an ordinary switch.
     */
    const openPullRequest = async (number: number, head: string): Promise<HistoryActionResult> => {
        const repository = current.current.repository;
        if (!repository) return {done: false};
        const original = current.current.snapshot?.branch ?? null;
        const name = pullRequestBranch(number);
        const result = await changeBranch({kind: 'createBranch', name, at: head, checkout: true, reuse: true});
        if (!result.done) return result;
        const project = current.current.project;
        if (project !== null && await repository.hasFolder(name, project)) await openProject(project);
        const notice = (original && original !== name ? labels.openedPullRequest : labels.openedPullRequestDetached)
            .replace('{number}', String(number)).replace('{branch}', name).replace('{previous}', original ?? '');
        if (alive.current) setState(previous => previous.error ? previous : {...previous, notice});
        return result;
    };
    // The history graph reads its own pages after each snapshot, through the same queue as the other reads.
    const [history, setHistory] = useState<{commits: HistoryCommit[]; cursor: HistoryCursor | null; loading: boolean; failed: boolean}>(
        {commits: [], cursor: null, loading: false, failed: false});
    const [commitPublication, setCommitPublication] = useState<{
        repository: Repository; snapshot: Snapshot; commits: HistoryCommit[]; value: CommitPublication;
    } | null>(null);
    useEffect(() => {
        const repository = state.repository, snapshot = state.snapshot;
        if (!repository || !snapshot || history.loading || !history.commits.length) {setCommitPublication(null); return;}
        let live = true;
        repository.readCommitPublication(history.commits.map(commit => commit.oid)).then(value => {
            if (live) setCommitPublication({repository, snapshot, commits: history.commits, value});
        }, () => {if (live) setCommitPublication(null);});
        return () => {live = false;};
    }, [state.repository, state.snapshot, history.commits, history.loading]);
    useEffect(() => {
        if (!recentCommit || !history.commits.some(commit => commit.oid === recentCommit.oid)) return;
        const timer = document.defaultView!.setTimeout(() => setRecentCommit(value => value === recentCommit ? null : value), 6000);
        return () => document.defaultView!.clearTimeout(timer);
    }, [recentCommit, history.commits]);
    const historyTicket = useRef(0);
    useEffect(() => {
        const ticket = ++historyTicket.current;
        const repository = state.repository;
        if (!repository || !state.snapshot) {
            setHistory({commits: [], cursor: null, loading: false, failed: false});
            return;
        }
        // The rows read before stay until the new page arrives, so focus in the list is kept.
        setHistory(previous => ({...previous, cursor: null, loading: true, failed: false}));
        repository.history().then(page => {
            if (historyTicket.current === ticket) setHistory({commits: page.commits, cursor: page.cursor, loading: false, failed: false});
        }, () => {
            if (historyTicket.current === ticket) setHistory({commits: [], cursor: null, loading: false, failed: true});
        });
    }, [state.repository, state.snapshot]);
    // The branch that the shown commit belongs to: the current one, another one, or not known yet.
    const viewedOn = useMemo(() => viewedCommit === null || activeView !== 'changes' ? 'current' :
        commitBranch(history.commits, state.snapshot?.head ?? null, viewedCommit, viewed?.branch),
    [history.commits, state.snapshot, viewedCommit, viewed, activeView]);
    const viewedBranch = viewedOn === 'current' ? null : viewedOn;
    const tip = viewedBranch?.tip ?? state.snapshot?.head ?? null;
    /** Reads one more page, or with `ofBranch` pages until the shown branch has an earlier commit to show. */
    const showMoreHistory = async (ofBranch = false) => {
        const repository = state.repository;
        if (!repository || !history.cursor || history.loading) return;
        const ticket = historyTicket.current;
        setHistory(previous => ({...previous, loading: true}));
        let {commits} = history, cursor: HistoryCursor | null = history.cursor;
        const shown = branchHistory(commits, tip).commits.length;
        try {
            do {
                const page: HistoryPage = await repository.history({after: cursor});
                if (historyTicket.current !== ticket) return;
                commits = [...commits, ...page.commits];
                cursor = page.cursor;
            } while (ofBranch && cursor && branchHistory(commits, tip).commits.length === shown);
            setHistory({commits, cursor, loading: false, failed: false});
        } catch {
            if (historyTicket.current === ticket) setHistory({commits, cursor: null, loading: false, failed: true});
        }
    };
    // The timeline has one branch: the current one, or the one with the commit chosen in the history graph beside it.
    const timeline = useMemo(() => branchHistory(history.commits, tip), [history.commits, tip]);
    // Laid out with the other branches, the lane has the color that the history graph gives it.
    const scopeColor = useMemo(() => branchColor(history.commits, tip), [history.commits, tip]);
    // Newer commits of other branches can fill the first page.
    const timelineWaits = !timeline.commits.length && !timeline.complete && !!history.cursor && !history.loading;
    useEffect(() => {if (timelineWaits) void showMoreHistory(true);}, [timelineWaits]);
    // The history graph beside the panel can have read further than the panel.
    const viewedWaits = viewedCommit !== null && !!history.cursor && !history.loading && !timelineWaits &&
        !history.commits.some(entry => entry.oid === viewedCommit);
    useEffect(() => {if (viewedWaits) void showMoreHistory();}, [viewedWaits, history.commits]);
    // One loader per selected change, so thumbnails read each asset once.
    const loadAsset = useMemo(() => state.repository && state.snapshot && selected ?
        state.repository.assetLoader(state.snapshot, selected) : undefined, [state.repository, state.snapshot, selected]);
    const versionDirectory = host.projectDirectory?.();
    const hasProject = host.projectDirectory ? !!versionDirectory : state.project !== null;
    const canUseVersions = !!state.repository && hasProject;
    const mergePlanContext = useMemo(() => ({}), [state.repository, state.project, versionDirectory]);
    const mergePlanJournals = useMemo(() => {
        const indexedDb = document.defaultView?.indexedDB;
        return {memory: createMemoryMergePlanJournal(), persistent: indexedDb && createIndexedDbMergePlanJournal(indexedDb)};
    }, [document]);
    const persistentMergePlans = useMemo(() => !!mergePlanJournals.persistent && !!state.repository?.root &&
        canPersistMergePlans(state.repository.root), [mergePlanJournals, state.repository?.root]);
    const projectVersionScope = async (repository: Repository, trackRefresh = true) => {
        const project = current.current.project;
        const directory = host.projectDirectory?.();
        const ticket = epoch.current;
        const parts = directory ? await resolveFromRoot(repository.root, directory) : null;
        const folder = host.projectDirectory ? parts?.join('/') : project;
        if (folder === null || folder === undefined) throw new GitPanelError('invalid');
        const guard = () => {
            if (!alive.current || (trackRefresh && epoch.current !== ticket) || current.current.repository !== repository ||
                (host.projectDirectory ? host.projectDirectory() !== directory : current.current.project !== project))
                throw new GitPanelError('changed');
        };
        guard();
        return {folder, guard};
    };
    controller.openVersion = host.previewProjectVersion && canUseVersions ? oid => run(async () => {
        const repository = current.current.repository!;
        const {folder, guard} = await projectVersionScope(repository);
        const files = await repository.readProjectVersion(oid, folder);
        guard();
        try {await host.previewProjectVersion!({oid, folder, files});}
        catch {throw new GitPanelError('versionOpenFailed');}
        return {};
    }) : undefined;
    controller.restoreVersion = host.restoreProjectVersions && host.localWrite && canUseVersions ? async oid => {
        let cancelled = false;
        const result = await run(async () => {
            const repository = current.current.repository!;
            const {folder, guard} = await projectVersionScope(repository);
            const check = () => {
                guard();
                if (host.isProjectDirty() || host.isProjectRunning?.()) throw new GitPanelError('restoreUnsafe');
            };
            check();
            const plan = await repository.planProjectRestore(oid, folder);
            check();
            if (!plan.changes.length) throw new GitPanelError('versionIdentical');
            if (host.validateProjectVersion) {
                const files = await repository.readProjectVersion(oid, folder);
                try {host.validateProjectVersion(files);}
                catch {throw new GitPanelError('versionOpenFailed');}
            }
            check();
            if (!await confirmProjectRestore(document, plan, labels)) {
                cancelled = true;
                return {};
            }
            check();
            const attribution = await host.collaboration?.prepareCommit(repository.root, `Restore ${plan.folder || 'project'} from ${plan.oid}`);
            if (attribution === null) {cancelled = true; return {};}
            check();
            const restoredOid = await repository.localOperation({kind: 'restoreProject', plan,
                author: host.localWrite?.author?.() ?? savedCommitAuthor(),
                ...attribution && {author: attribution.author, explicitAuthor: true, message: attribution.message}}, check);
            if (restoredOid && attribution?.collaboration) await host.collaboration!.committed(repository.root, restoredOid, attribution.collaboration);
            const snapshot = await repository.read(folder);
            return {project: folder, snapshot, changes: snapshot.changes, selected: null, diff: null, commit: null, notice: labels.versionRestored};
        });
        if (result.done && !cancelled && alive.current && !shownRef.current) controller.open(locale);
        return result;
    } : undefined;
    controller.changeBranch = changeBranch;
    controller.deleteBranch = deleteBranch;
    controller.deleteRemoteBranch = deleteRemoteBranch;
    controller.renameBranch = renameBranch;
    // The explorer cannot show that the panel is reading, such as right after a folder opens, so the action waits for it.
    controller.changeExplorerEntry = (repository, directory, kind, entry, isCurrent) => localOperation(async (active, guard) => {
        const parts = await resolveFromRoot(active.root, directory);
        const relative = pathParts(entry.path);
        if (!parts || !relative.length || relative.join('/') !== entry.path) throw new GitPanelError('invalid');
        const path = [...parts, ...relative].join('/');
        if (pathParts(path).some(part => part.toLowerCase() === '.git')) throw new GitPanelError('invalid');
        const snapshot = await active.read(parts.join('/'));
        guard();
        if (!snapshot.branch) throw new GitPanelError('unsupported');
        const paths = snapshot.changes.filter(change => (kind === 'stage' ? change.group !== 'staged' : change.group === 'staged') &&
            (change.path === path || (entry.kind === 'directory' && change.path.startsWith(`${path}/`)))).map(change => change.path);
        return {kind, paths};
    }, undefined, () => current.current.repository === repository && isCurrent(), true);
    controller.reload = () => {
        if (current.current.project !== null) void openProject(current.current.project);
    };
    controller.openRelease = (language, github, exportProject) => {
        setLocale(language);
        setRelease({github, exportProject});
    };
    controller.openGitHubLinks = language => {
        setLocale(language);
        setGitHubLinksOpen(true);
    };
    controller.choose = async language => {
        if (connectionBusy) return;
        setLocale(language);
        const before = current.current.repository;
        const result = await chooseRoot();
        // The panel shows the chosen repository, or why it could not be read; a cancelled choice opens nothing.
        if (!result.done && result.error || current.current.repository !== before) controller.open(language);
    };
    controller.connect = language => {
        if (host.connectionSettings?.openAccountSettings) {host.connectionSettings.openAccountSettings(language); return;}
        if (connectionBusy || !current.current.repository || !host.connectionSettings?.modes.length) return;
        setLocale(language);
        setConnectionOpen(true);
    };
    controller.connectionModes = host.connectionSettings?.modes ?? [];
    const connectionStatus = host.connectionSettings?.getView().state.status ?? 'disconnected';
    controller.connectionStatus = connectionStatus;
    controller.unifiedAccounts = !!host.connectionSettings?.openAccountSettings;
    controller.receiveBinding = next => {
        if (current.current.repository !== next.repository) {
            epoch.current++;
            remoteRequest.current?.abort();
            setConnectionOpen(false);
            setElements({});
        }
        setState(previous => {
            const sameProject = previous.repository === next.repository && previous.project === next.project;
            const sameWorktree = sameProject && previous.snapshot?.probe === next.snapshot?.probe;
            return {...previous, repository: next.repository, repositoryName: next.repositoryName,
                snapshot: next.snapshot, project: next.project, defaultProject: next.defaultProject, openedVersion: next.openedVersion,
                changes: next.changes, selected: sameWorktree ? previous.selected : null,
                diff: sameWorktree ? previous.diff : null, commit: sameProject ? previous.commit : null};
        });
    };
    controller.clearRepository = () => {
        // The panel is opening a project of its own repository, as after a branch switch. The host closes the folder
        // while the project loads, which does not leave the repository.
        if (opening.current) return;
        // Whatever is still running for the previous repository is dropped, as when another repository is loaded.
        epoch.current++;
        requested.current++;
        remoteRequest.current?.abort();
        setConnectionOpen(false);
        setElements({});
        setState(previous => ({...initial, busy: running.current && previous.busy}));
        views?.share(controller, initial);
        if (current.current.repository) void host.connectionSettings?.disconnect().catch(() => {});
    };
    const folderOpen = !!host.projectDirectory?.();
    const branchState: BranchButtonState = {repository: !!state.repository, branch: refs?.branch, head: refs?.head ?? null,
        branches: refs?.branches ?? [], remoteBranches: refs?.remoteBranches ?? [],
        originBranches: host.localWrite && host.connectionSettings?.getSession && refs?.originBranches || [], writable: !!host.localWrite && !!refs, busy: panelBusy,
        project: hasProject, tabbed: !!slot || views?.hasOpen() === true};
    const published = JSON.stringify(branchState);
    useEffect(() => controller.publish(branchState, state.repository, state.snapshot, folderOpen),
        [published, state.repository, state.snapshot, folderOpen, connectionStatus]);
    const chosenCommit = activeView === 'changes' ? viewedCommit : activeView === 'sync' ? sendSelection :
        activeView === 'history' ? host.pullRequestPublication?.() ? prSelection : state.commit?.oid ?? null : null;
    useEffect(() => controller.publishSelection(chosenCommit), [chosenCommit]);
    const connectionDialog = connectionOpen && host.connectionSettings && <ConnectionSettings
        view={document.defaultView!} settings={host.connectionSettings}
        reviewRequest={typeof connectionOpen === 'object' ? connectionOpen : undefined} continuing={connectionOpen === 'continue'}
        projectName={state.repositoryName}
        locale={locale} readOrigin={readOrigin} busy={connectionBusy} setBusy={setConnectionBusy}
        onChange={() => {updateConnection(value => value + 1); views?.changed();}} onClose={() => setConnectionOpen(false)}/>;
    const releaseDialog = release && <ReleaseDialog locale={locale} repository={state.repository}
        github={release.github} connection={host.connectionSettings} exportProject={release.exportProject}
        accountAuthor={() => host.collaboration?.accountAuthor?.()} localAuthor={() => host.localWrite?.author?.()} signIn={signIn} onClose={() => setRelease(undefined)}/>;
    const originDialog = originEdit && originEdit.repository === state.repository && <OriginDialog origin={originEdit.origin} locale={locale}
        onClose={() => setOriginEdit(undefined)} onChange={to => {setOriginEdit(undefined); void changeOrigin(originEdit.origin, to);}}/>;
    const gitHubLinksDialog = gitHubLinksOpen && <GitHubLinksDialog locale={locale} repository={state.repository}
        onClose={() => setGitHubLinksOpen(false)}/>;
    const elementList = typeof worktreeChanges === 'object' ? worktreeChanges : null;
    const selectedElements = commitSelection?.elements;
    // Composing reads the whole project, so it runs once for each change of the selection.
    const partialProject = useMemo(() => {
        if (!elementList || !selectedElements?.size) return null;
        const context = {list: elementList.list, sources: elementList.sources, folder: '', pending: new Map()};
        try {return composeSelection(context, selectedElements);} catch {return null;}
    }, [elementList?.list, elementList?.sources, selectedElements]);
    if (!shown) return <>{null}{connectionDialog}{releaseDialog}{gitHubLinksDialog}{originDialog}</>;
    const snapshot = state.snapshot;
    const mergePlanRefs = refs ?? snapshot;
    const branching = !!host.localWrite && !!snapshot;
    const canRecord = !!host.localWrite && !!snapshot?.branch;
    const writable = canRecord && !commitView;
    // Without an author from the host or from the repository's Git settings, the commit form asks for one.
    const needsAuthor = writable && configuredAuthor === null && !host.localWrite?.author?.();
    const filesToSave = [...unsaved].sort();
    const publication = host.pullRequestPublication?.();
    const currentSelection = commitSelection && commitSelection.repository === state.repository &&
        snapshot && commitSelection.branch === snapshot.branch && commitSelection.head === snapshot.head &&
        commitSelection.scope === snapshot.scope ? commitSelection : {paths: new Set<string>(), elements: new Set<string>()};
    const projectFile = state.project === null ? null : [state.project, 'project.source.json'].filter(Boolean).join('/');
    const elementContext: ElementSelectionContext | null = elementList && state.project !== null && !commitView ?
        {list: elementList.list, sources: elementList.sources, folder: state.project, pending} : null;
    const partial = elementContext && isPartial(elementContext, currentSelection) ? partialProject : null;
    // While only some rows of the project are selected, its files follow those rows.
    const rowFiles = elementContext && partial ? followingFiles(elementContext, partial) : null;
    const selectedPaths = new Set(currentSelection.paths);
    for (const [path, included] of rowFiles ?? []) included ? selectedPaths.add(path) : selectedPaths.delete(path);
    const filesToCommit = [...selectedPaths].flatMap(path => {
        const change = pending.get(path);
        return change && !unsaved.has(path) ? [{path, oid: change.after}] : [];
    });
    const refusals = discardRefusals?.files === savedFiles ? discardRefusals.reasons : null;
    const undo = discardUndo && discardUndo.snapshot === snapshot ? discardUndo.undo : null;
    /** Whether the last commit has the project, so that its parts can go back to it one by one. */
    const projectBase = !!elementList && state.project !== null && elementList.sources.before !== null && elementList.sources.after !== null;
    const projectChanged = state.project !== null && !!snapshot?.head && elementList?.sources.before !== null &&
        [...refusals?.values() ?? []].some(reason => reason !== 'mode' && reason !== 'folder');
    const selectedRefusals = new Set(filesToCommit.map(file => refusals?.get(file.path)));
    const discardSelectedReason = refusals && filesToCommit.length && !selectedRefusals.has(undefined) ? [...selectedRefusals][0] : undefined;
    const commitReady = !panelBusy && !partial?.problems.length && !!message.trim() && !(needsAuthor && !isValidAuthor(authorDraft)) &&
        (filesToCommit.length > 0 || !!amending && message.trim() !== amending.message);
    const filteredPaths = !commitView && onlySelectedFiles ? new Set(filesToCommit.map(file => file.path)) : undefined;
    const visibleSavedFiles = filteredPaths ? savedFiles.filter(file => filteredPaths.has(file.path)) : savedFiles;
    const toggleCommitFiles = (selected: readonly string[], included: boolean) => {
        if (!state.repository || !snapshot?.branch) return;
        const paths = new Set(currentSelection.paths);
        for (const path of selected) {
            if (included && pending.has(path) && !unsaved.has(path)) paths.add(path);
            else paths.delete(path);
        }
        // Choosing the project file itself records it as it is.
        const elements = projectFile !== null && selected.includes(projectFile) ? new Set<string>() : currentSelection.elements;
        setCommitSelection({repository: state.repository, branch: snapshot.branch, head: snapshot.head, scope: snapshot.scope, paths, elements});
    };
    const toggleCommitElement = (key: string, included: boolean) => {
        if (!state.repository || !snapshot?.branch || !elementContext) return;
        const next = toggleElement(elementContext, currentSelection, key, included);
        setCommitSelection({repository: state.repository, branch: snapshot.branch, head: snapshot.head, scope: snapshot.scope, ...next});
    };
    /** `mixed` for a row whose files are recorded only in part. */
    const elementIncluded = (key: string): boolean | 'mixed' => {
        if (currentSelection.elements.has(key)) return true;
        const files = elementList ? findElement(elementList.list, key)?.element.files.filter(file => pending.has(file.path)) ?? [] : [];
        const chosen = files.filter(file => currentSelection.paths.has(file.path)).length;
        return chosen > 0 && (chosen === files.length || 'mixed');
    };
    const toggleCommitFile = (path: string, included: boolean) => toggleCommitFiles([path], included);
    const saveFiles = () => run(async () => {
        try {await host.saveProjectFiles?.();}
        catch {throw new GitPanelError('saveFilesFailed');}
        const next = await state.repository!.read(state.project ?? '');
        return {snapshot: next, changes: next.changes, selected: null, diff: null};
    });
    const projectList = typeof projectChanges === 'object' ? projectChanges : null;
    // The open project matches the working tree, so only the working-tree side of its project file can be located.
    const fileLocator = (change: FileChange) => locator && change.path === projectFile &&
        (change.group === 'unstaged' || change.group === 'untracked' ||
            (change.group === 'staged' && !state.changes.some(item => item.path === change.path && item.group === 'unstaged'))) ?
        locator : undefined;
    const reviewLocator = (path: string, headSha: string) => locator && path === projectFile && state.snapshot?.head === headSha &&
        !state.changes.length ? locator : undefined;
    const selection = projectList && !selected ? findElement(projectList.list, element) : null;
    const selectedFiles = selected ? [selected] : selection?.element.files ?? [];
    // A row of the project goes back only as a whole: one file that has to stay keeps the others too.
    const elementFiles = selection ? selection.element.files.map(file => file.path).filter(path => pending.has(path)) : [];
    const elementRefusal = elementFiles.map(path => refusals?.get(path)).find(reason => reason);
    const stageActions = writable ? selectedFiles.filter(file => pending.has(file.path) &&
        state.changes.some(change => change.path === file.path && change.group === file.group) &&
        // The project comparison shows the working copy when a path has both versions.
        (selected || pending.get(file.path)?.group === file.group)) : [];
    // Only a tab leaves room for more tabs beside it; the modal dialog keeps its comparisons inside.
    const openTabs = slot && host.openPanel && host.renderReviewBlock ?
        (key: string, files: readonly ProjectSourceTabsFile[], rememberAs?: string) =>
            openProjectSourceTabs(host.openPanel, {key, files, renderBlock: host.renderReviewBlock!, locale, rememberAs}) : undefined;
    const openFileTabs = (change: FileChange) => openTabs && ((before: string | null, after: string | null) => {
        let files: ProjectSourceTabsFile[];
        try {
            files = [{path: change.path, before: parseProjectSource(before), after: parseProjectSource(after),
                loadAsset: loadAsset ?? undefined, locateBlock: fileLocator(change)}];
        } catch {
            return;
        }
        openTabs(`${commit?.oid ?? change.group}:${change.path}`, files);
    });
    const changeWord = (change: FileChange) => !change.after ? labels.deleted : !change.before ? labels.added : labels.modified;
    const savedFileRow = (change: FileChange) => <li key={change.path}>
        {writable && <input type="checkbox" checked={selectedPaths.has(change.path) && !(partial && change.path === projectFile)}
            ref={input => {if (input) input.indeterminate = !!partial && change.path === projectFile;}}
            aria-checked={partial && change.path === projectFile ? 'mixed' : selectedPaths.has(change.path)}
            title={rowFiles?.has(change.path) && change.path !== projectFile ? labels.followsElements : undefined}
            aria-label={labels.includeFile.replace('{path}', change.path)}
            disabled={panelBusy || !!rowFiles?.has(change.path) && change.path !== projectFile}
            onChange={event => toggleCommitFile(change.path, event.currentTarget.checked)}/>}
        <button type="button" className="twgit-file twgit-file-entry" data-git-group={change.group} disabled={panelBusy}
            aria-pressed={selected?.path === change.path} onClick={() => openDiff(change)}>
            <ChangeKindMark change={changeMark(change)} title={changeWord(change)}/>
            <FileIdentity path={change.path}/>
            <small className="twgit-change-kind">{changeWord(change)}</small>
            <GitStatusBadge group={change.group} labels={labels} included={writable && selectedPaths.has(change.path) &&
                (partial && change.path === projectFile ? 'mixed' : true)}/>
        </button>
    </li>;
    const savedFileList = (files: readonly FileChange[]) =>
        <ul className="twgit-file-state-list">{files.map(savedFileRow)}</ul>;
    const otherPaths = new Set(projectList?.list.other.map(file => file.path));
    const projectFiles = visibleSavedFiles.filter(change => !otherPaths.has(change.path));
    const commitFileRow = (change: FileChange) => <li key={change.path}>
        <button className="twgit-file twgit-file-entry" data-git-group="commit" disabled={panelBusy}
            aria-pressed={selected === change} onClick={() => openDiff(change)}>
            <ChangeKindMark change={changeMark(change)} title={changeWord(change)}/>
            <FileIdentity path={change.path}/>
            <small className="twgit-change-kind">{changeWord(change)}</small>
            <GitStatusBadge group="commit" labels={labels}/>
        </button>
    </li>;
    const fileDetails = commitView && commit ? <section>
        <h3>{labels.commit}: {changes.length}</h3>
        <ul>{changes.map(commitFileRow)}</ul>
    </section> : null;
    const selectedCommitChanges = commitView && commit && <div ref={commitChangeList}>
        {projectChanges === 'loading' && <p role="status">{projectChangeLabels(locale).loading}</p>}
        {projectChanges === 'unreadable' && <p>{projectChangeLabels(locale).unreadable}</p>}
        {projectList ? null : fileDetails}
        {!changes.length && <p>{labels.clean}</p>}
    </div>;
    const projectChangeList = projectList && <ProjectChangeListView changes={projectList} accordion={!commitView}
        filterPaths={filteredPaths}
        selected={selection ? element : null} selectedFile={selected} locale={locale} busy={panelBusy}
        onSelect={openElement} onSelectFile={openFile} fileListOpen={fileListOpen} setFileListOpen={setFileListOpen}
        fileList={commitView ? fileDetails : projectFiles.length > 0 && savedFileList(projectFiles)}
        filterElement={filteredPaths ? key => elementIncluded(key) !== false : undefined}
        commitSelection={writable ? {included: elementIncluded, availablePaths: new Set(savedFiles.map(file => file.path)),
            onChange: toggleCommitElement} : undefined}
        renderOtherFile={commitView ? file => {
            const change = changes.find(entry => entry.path === file.path);
            return change ? commitFileRow(change) : null;
        } : file => {
            const change = pending.get(file.path);
            return change && !unsaved.has(file.path) ? savedFileRow(change) : null;
        }}/>;
    const commitChanges = <>{selectedCommitChanges}{projectList && projectChangeList}</>;
    const pushStates = commitPublication?.repository === state.repository && commitPublication.snapshot === snapshot &&
        commitPublication.commits === history.commits ? commitPublication.value : undefined;
    const graphCommits = commit && !history.commits.some(entry => entry.oid === commit.oid) ?
        [...history.commits, commit.info] : history.commits;
    const sendStatus = sendState?.repository === state.repository && sendState?.snapshot === snapshot ? sendState?.value : undefined;
    const transferControls = {settings: host.connectionSettings, status: sendStatus, locale,
        busy: panelBusy || connectionBusy || !readOrigin, canPull: !!host.localWrite,
        dirty: !!snapshot?.changes.length || unsaved.size > 0 || host.isProjectDirty() || !!host.isProjectRunning?.(),
        needsFetch: state.error === labels.pushUnknown || state.error === labels.pushRefresh, runOperation: remoteOperation};
    const connectionButton = state.repository && !!host.connectionSettings?.modes.length &&
        <button type="button" className="twgit-panel-action" disabled={panelBusy || connectionBusy}
            title={connectionStateLabel(locale, host.connectionSettings.getView().state.status)}
            onClick={() => controller.connect(locale)}>
            <GitHubConnectionIcon status={host.connectionSettings.getView().state.status}/>{labels.connectGitHub}</button>;
    const branchChip = snapshot && <div className="twgit-current-branch" role="group" aria-label={labels.branch}>
                        <BranchIcon/><span className={snapshot.branch ? 'twgit-visually-hidden' : undefined}>{snapshot.branch ? labels.branch : labels.detached}:</span>
                        <code title={snapshot.head ?? undefined}>{snapshot.branch ?? snapshot.head?.slice(0, 7) ?? labels.unborn}</code>
                    </div>;
    const scopeBranch = snapshot && (snapshot.branch ?? snapshot.head?.slice(0, 7) ?? labels.unborn);
    // Only looked at: the branch being worked on stays the same, so both are named.
    const viewedChip = viewedBranch && <>
        <div className="twgit-current-branch" data-viewed="" role="group" aria-label={labels.viewedBranch}>
            <BranchIcon/><code title={viewedBranch.tip}>{viewedBranch.name}</code></div>
        <span className="twgit-viewed-note">{labels.viewedNote.replace('{branch}', () => scopeBranch || '')}</span></>;
    const scopeCommit = (oid: string | null) => {
        const entry = oid === null ? undefined : timeline.commits.find(item => item.oid === oid) ?? (commit?.oid === oid ? commit.info : undefined);
        return entry && <>{entry.message.split('\n')[0]} <code>{entry.oid.slice(0, 8)}</code></>;
    };
    const content = <>
            <header>
                <div className="twgit-repository-heading">
                    <RepositoryIdentity repositoryName={state.repositoryName ?? state.repository?.root.name} labels={labels}/>
                    {(activeView === 'save' || readOnly) && branchChip}
                    <div className="twgit-heading-actions">
                    <button type="button" className="twgit-panel-action"
                        onClick={() => void controller.refresh()} disabled={!state.repository || panelBusy}>
                        <PanelIcon name="refresh"/>{labels.refresh}</button>
                    {state.project === null && state.defaultProject !== null &&
                        <button type="button" className="twgit-panel-action" disabled={panelBusy}
                            onClick={() => void openProject(state.defaultProject!)}><PanelIcon name="choose"/>{labels.openDefault}</button>}
                    {connectionButton}
                    {state.repository && !readOnly && canUseVersions && host.previewProjectVersion &&
                        <MergePlanPanel document={document} locale={locale} context={mergePlanContext} persistent={persistentMergePlans}
                            suggestion={mergeStart?.repository === state.repository ? mergeStart : undefined}
                            renderComparison={host.renderReviewBlock}
                            share={host.shareMergePlans} validate={host.validateProjectVersion} runTests={host.runMergePlanTests}
                            journal={persistentMergePlans ? mergePlanJournals.persistent! : mergePlanJournals.memory}
                            branch={mergePlanRefs?.branch} head={mergePlanRefs?.head ?? null}
                            scope={async () => {
                                const repository = state.repository!;
                                return {...await projectVersionScope(repository, false), root: repository.root};
                            }}
                            branches={state.repository.mergePlanBranches}
                            create={async (expected, from) => {
                                const repository = state.repository!;
                                const {folder, guard} = await projectVersionScope(repository, false);
                                const plan = await repository.planMerge(folder, expected, from);
                                guard();
                                return plan;
                            }}
                            play={async (plan, files, title, playtest, observe) => {
                                const {folder, guard} = await projectVersionScope(state.repository!, false);
                                if (folder !== plan.folder) throw new GitPanelError('changed');
                                try {
                                    await host.previewProjectVersion!({oid: plan.id, title, folder, guard, playtest, observe,
                                        files: mergePlanPreviewFiles(files)});
                                } catch (error) {
                                    if (error instanceof GitPanelError) throw error;
                                    throw new GitPanelError('versionOpenFailed');
                                }
                            }}
                            edit={host.editProjectVersion && (async (plan, files, title, save) => {
                                const {folder, guard} = await projectVersionScope(state.repository!, false);
                                if (folder !== plan.folder) throw new GitPanelError('changed');
                                return host.editProjectVersion!({title, files: mergePlanPreviewFiles(files), guard, save});
                            })}
                            finalize={host.localWrite && host.validateProjectVersion && (async (plan, files, title, result) => {
                                const repository = state.repository!;
                                const {folder, guard} = await projectVersionScope(repository, false);
                                const validate = host.validateProjectVersion!;
                                const check = () => {
                                    guard();
                                    if (folder !== plan.folder) throw new GitPanelError('changed');
                                    if (host.isProjectDirty() || host.isProjectRunning?.()) throw new GitPanelError('mergeCommitDirty');
                                };
                                check();
                                const changes = await repository.prepareMergeCommit(plan, files, validate);
                                check();
                                const message = await confirmMergeCommit(document, locale, title, plan, changes, labels, result);
                                if (message === undefined) return;
                                const attribution = await host.collaboration?.prepareCommit(repository.root, message);
                                if (attribution === null) return;
                                check();
                                const oid = await repository.localOperation({kind: 'finalizeMergePlan', plan, files,
                                    message, validate, author: host.localWrite?.author?.() ?? savedCommitAuthor(),
                                    ...attribution && {message: attribution.message, author: attribution.author, explicitAuthor: true}}, check);
                                if (oid && attribution?.collaboration) await host.collaboration!.committed(repository.root, oid, attribution.collaboration);
                                if (alive.current && current.current.repository === repository) {
                                    setState(previous => ({...previous, notice: labels.mergeCommitDone}));
                                    void controller.refresh(true);
                                }
                                return oid;
                            })}/>}
                    </div>
                </div>
            </header>
            {!readOnly && <GitWorkflow id={panelId} snapshot={state.snapshot}
                labels={labels} active={activeView} unsavedFiles={filesToSave.length} savedFiles={savedFiles.length} onSelect={view => {
                    setActiveView(view);if (view === 'history') setPrOpened(true);if (view === 'changes') setTimelinePreview(false);
                }}/>}
            {state.error && <p className="twgit-error" role="alert">{state.error}</p>}
            {state.notice && <Snackbar key={state.notice} withinPanel closeLabel={labels.dismissNotice}
                snack={{id: 0, text: state.notice, alert: false,
                    action: state.project !== null && (state.notice === labels.pulledProject || state.notice === labels.switched ||
                        state.notice === labels.versionRestored || state.notice === labels.discardedProject || state.notice === labels.discardUndone || state.notice === labels.mergeCommitDone) ?
                        {label: labels.reload, run: () => controller.reload()} : undefined}}
                onClose={focus => {
                    setState(previous => previous.notice === state.notice ? {...previous, notice: undefined} : previous);
                    if (focus) dialog.current?.focus();
                }}/>}
            {deletionSnackbar}
            {panelBusy && <p className="twgit-status" role="status">{labels.loading}</p>}
            {panelViews.map(section => <div key={section} className="twgit-workflow-view" role="region"
                id={`${panelId}-view-${section}`} {...readOnly ? {'aria-label': labels.history} : {'aria-labelledby': `${panelId}-step-${section}`}}
                data-scope={section === 'save' || readOnly || !snapshot ? undefined : section === 'github' ? 'timeline' : 'all'}
                style={section !== 'save' ? {'--twgit-timeline-share': timelineShare / 100, '--twgit-branch': scopeColor} as React.CSSProperties : undefined}
                hidden={activeView !== section}>
                {activeView === section && !state.repository &&
                    <div className="twgit-status twgit-start"><GitStart setup={controller.gitSetup} locale={locale}/>
                        <p>{host.openFolder ? controller.gitSetup?.target() ? labels.setupOtherFolder : labels.setupFolder : labels.empty}</p></div>}
                {section === 'save' && activeView === section && snapshot && state.repository &&
                    <SaveFilesView repository={state.repository} snapshot={snapshot} project={state.project}
                        unsavedPaths={unsavedPaths} paths={filesToSave} busy={panelBusy} locale={locale} labels={labels}
                        readUnsaved={host.readUnsavedProjectFile} renderBlock={host.renderReviewBlock}
                        onSave={host.saveProjectFiles ? saveFiles : undefined}/>}
                {section !== 'save' && activeView === section && state.repository && !readOnly && <CommitTimeline
                    id={`${panelId}-timeline`}
                    publication={pushStates}
                    commits={timeline.commits} head={snapshot?.head ?? null} tip={tip} color={scopeColor} selected={section === 'sync' ? sendSelection : section === 'history' ? prSelection : section === 'github' ? null : viewedCommit}
                    zoom={timelineZoom} onZoomChange={setTimelineZoom}
                    showWorkingButton={section === 'changes'}
                    open={timelineOpen} onOpenChange={setTimelineOpen}
                    remoteSummary={host.connectionSettings && <SendSummary status={sendStatus} locale={locale}/>}
                    remoteControls={host.connectionSettings && <ReceiveControls {...transferControls}/>}
                    recent={recentCommit?.repository === state.repository ? recentCommit.oid : undefined}
                    branch={viewedChip || branchChip} working={section === 'changes' && !viewedBranch ? savedFiles.length : undefined}
                    locale={locale} busy={panelBusy} loading={history.loading || timelineWaits} failed={history.failed} hasMore={!!history.cursor && !timeline.complete}
                    onWorkingChanges={() => setTimelinePreview(false)} onShowMore={() => void showMoreHistory(true)}
                    onSelect={oid => {
                        if (section === 'sync') {setSendSelection(oid); return;}
                        if (section === 'history') {setPrSelection(oid); return;}
                        if (section === 'github') setActiveView('changes');
                        setTimelinePreview(true);
                        // A commit that several branches have stays on the timeline it was chosen on.
                        setViewed({oid, branch: viewedBranch?.name});
                        void selectCommit(oid, {repository: state.repository!, refresh: false, preview: true});
                    }}/>}
                {section !== 'save' && activeView === section && state.repository && !readOnly && timelineOpen &&
                    <CommitSplitter value={timelineShare} onChange={setTimelineShare} locale={locale} controls={`${panelId}-timeline`}/>}
                {activeView === section && state.repository && !readOnly && scopeBranch && (section === 'changes' ?
                    <ScopePath label={labels.scopePath} branch={viewedOn === 'current' ? scopeBranch : viewedOn?.name}
                        commit={timelinePreview ? scopeCommit(commit?.oid ?? null) ?? labels.loading : labels.workingChanges.replace('{count}', String(savedFiles.length))}
                        item={selection ? elementLabel(selection, locale) : selected?.path}/> :
                    (section === 'sync' || section === 'history' && !!publication) && scopeCommit(section === 'sync' ? sendSelection : prSelection) &&
                        <ScopePath label={labels.scopePath} branch={scopeBranch} commit={scopeCommit(section === 'sync' ? sendSelection : prSelection)}/>)}
                {section === 'github' && activeView === section && state.repository &&
                    <PullRequestReviewPanel repository={state.repository} locale={locale} renderBlock={host.renderReviewBlock} layout="merge"
                        locateFor={reviewLocator} openTabs={openTabs} connection={pullRequestConnection} publication={publication}
                        handoff={snapshot ? {local: snapshot, busy: panelBusy, dirty: transferControls.dirty,
                            opened: state.project === null ? undefined : {
                                version: state.openedVersion?.project === state.project ? state.openedVersion : undefined
                            },
                            reload: state.project === null ? undefined : () => {
                                const {branch, head} = snapshot;
                                const {project} = current.current;
                                if (project === null || !branch || !head || current.current.snapshot !== snapshot ||
                                    running.current || projectReloadBlocked()) return;
                                void openProject(project, {branch, head});
                            }} : undefined}
                        openLocally={branching ? {open: openPullRequest, busy: panelBusy} : undefined}/>}
                {section === 'sync' && activeView === section && state.repository && snapshot &&
                    <GitHubSendPanel {...transferControls} repository={state.repository} snapshot={snapshot}
                        selected={sendSelection} onSelect={setSendSelection} onCreatePR={() => {setPrOpened(true);setActiveView('history');}}
                        renderBlock={host.renderReviewBlock} connectButton={connectionButton}
                        originActions={host.localWrite ? {edit: origin => setOriginEdit({repository: state.repository!, origin}),
                            detach: origin => void changeOrigin(origin, null)} : undefined}/>}
                {section === 'history' && (activeView === section || prOpened) && state.repository && snapshot && publication &&
                    <PullRequestCreation repository={state.repository} snapshot={snapshot} branch={snapshot.branch} locale={locale}
                        publication={publication} getSession={host.connectionSettings?.getSession} connected={pullRequestConnection?.connected() === true}
                        canWrite={host.connectionSettings?.getView().write === true} selected={prSelection} onSelect={setPrSelection}
                        draft={prDraft} onDraftChange={setPrDraft} onSend={() => setActiveView('sync')}
                        onSignIn={canSignIn(host.connectionSettings) ? () => void signIn() : undefined} renderBlock={host.renderReviewBlock}
                        isCurrent={() => current.current.repository === state.repository && current.current.snapshot?.head === snapshot.head &&
                            current.current.snapshot?.branch === snapshot.branch}/>}
                {(section === 'changes' || section === 'history' && !publication) && activeView === section && state.repository &&
                    <div className="twgit-content" data-commit-view={commitView ? undefined : ''}>
                <aside className={commitView ? undefined : 'twgit-commit-changes'}>
                {!commitView && readOnly ? <p>{labels.readOnlyHistory}</p> : !commitView ? <>
                    <div className="twgit-selection-heading">
                        <h3 className="twgit-section-heading">{labels.selectCommitFiles}</h3>
                        <button type="button" className="twgit-selection-filter" aria-label={labels.selectedFilesOnly}
                            title={labels.selectedFilesOnly} aria-pressed={onlySelectedFiles} disabled={!writable}
                            aria-controls={`${panelId}-commit-files`} onClick={() => setOnlySelectedFiles(value => !value)}>
                            <PanelIcon name={onlySelectedFiles ? 'filter' : 'filterOff'}/>
                        </button>
                    </div>
                    <div id={`${panelId}-commit-files`}>
                    {host.projectDirectory && state.project === null && state.defaultProject === null &&
                        <p>{labels.openProjectFromMenu}</p>}
                    {snapshot && (filteredPaths && !visibleSavedFiles.length ? <p role="status">{labels.noSelectedFiles}</p> : savedFiles.length ? <>
                        {projectChangeList ?? <CommitFileSections locale={locale}
                            project={projectChanges === 'loading' ? <p role="status">{projectChangeLabels(locale).loading}</p> :
                                projectChanges === 'unreadable' ? <p>{projectChangeLabels(locale).unreadable}</p> : null}
                            other={savedFileList(visibleSavedFiles)}/>}
                    </> : <p>{labels.noFilesToCommit}</p>)}
                    </div>
                    {writable && (savedFiles.length > 0 || undo) && <details className="twgit-more twgit-discard-selected">
                        <summary>{labels.undoChanges}</summary>
                        {projectChanged && <button type="button" disabled={panelBusy} onClick={() => void discardProject()}>{labels.discardProject}</button>}
                        {undo && <button type="button" disabled={panelBusy} onClick={() => void undoDiscard(undo)}>{labels.discardUndo}</button>}
                        {savedFiles.length > 0 && <button type="button" disabled={panelBusy || !refusals || !filesToCommit.length || !!discardSelectedReason}
                            aria-describedby={discardSelectedReason && `${panelId}-discard-reason`}
                            onClick={() => void discardChanges(filesToCommit.map(file => file.path))}>
                            {labels.discardSelected.replace('{count}', String(filesToCommit.length))}</button>}
                        {discardSelectedReason && <small id={`${panelId}-discard-reason`}>{discardReason(labels, discardSelectedReason)}</small>}
                    </details>}
                </> : activeView === 'changes' && timelinePreview ?
                    commit ? <CommitAccordion key={commit.oid} commit={commit.info} locale={locale} open>
                        <div className="twgit-timeline-preview-changes">{commitChanges}</div>
                    </CommitAccordion> : <p>{labels.loading}</p> : <>
                    <p>{labels.prUnavailable}</p>
                    <h3 className="twgit-section-heading">{labels.history}</h3>
                    {state.snapshot && <HistoryScope branch={state.snapshot.branch} head={state.snapshot.head} locale={locale}/>}
                    {state.snapshot && <HistoryGraph commits={graphCommits} publication={pushStates ?? null} selected={state.commit?.oid ?? null}
                        renderCommit={entry => commit?.oid === entry.oid ? commitChanges : null} locale={locale} busy={panelBusy}
                        onSelect={oid => void selectCommit(oid)} hasMore={!!history.cursor} loadingMore={history.loading}
                        onShowWork={host.collaboration?.showCommitWork} workLabel={host.collaboration?.workLabel}
                        onShowMore={() => void showMoreHistory()} localBranches={state.snapshot.branches} onOpenVersion={controller.openVersion} onRestoreVersion={controller.restoreVersion}
                        {...branching ? {
                            onCreateBranch: (oid: string, name: string, checkout: boolean) =>
                                changeBranch({kind: 'createBranch', name, at: oid, checkout}),
                            onSwitchBranch: (name: string) => changeBranch({kind: 'switchBranch', name}),
                            onCreateFromRemote: (name: string) => changeBranch({kind: 'createBranch', name, fromRemote: true, checkout: true}),
                            onDeleteBranch: deleteBranchHere,
                            onRenameBranch: renameBranchHere,
                            ...branchState.originBranches?.length ? {onDeleteRemoteBranch: deleteRemoteBranchHere} : {}
                        } : {}}/>}
                    {history.loading && !history.commits.length && <p>{labels.historyLoading}</p>}
                    {history.failed && <p>{labels.historyFailed}</p>}
                    {state.snapshot && !history.loading && !history.failed && !history.commits.length && <p>{labels.unborn}</p>}
                </>}
                    {activeView === 'history' && branching && state.snapshot && <section className="twgit-branches" aria-label={labels.branches}>
                        <h3>{labels.branches}</h3>
                        <ul>{state.snapshot.branches.map(name => <li key={name}><code>{name}</code>
                            {name === state.snapshot!.branch ? <small> · {labels.currentBranch}</small> :
                                <><button type="button" disabled={panelBusy} aria-label={`${labels.switchTo}: ${name}`}
                                    onClick={() => void changeBranch({kind: 'switchBranch', name})}>{labels.switchTo}</button>
                                <button type="button" disabled={panelBusy} aria-label={labels.deleteBranchNamed.replace('{name}', () => name)}
                                    onClick={() => void deleteBranchHere(name)}>{labels.deleteBranchItem}</button></>}
                            <button type="button" disabled={panelBusy} aria-label={labels.renameBranchNamed.replace('{name}', () => name)}
                                onClick={() => void renameBranchHere(name)}>{labels.renameBranchItem}</button>
                        </li>)}</ul>
                        {state.snapshot.head && <form onSubmit={event => {
                            event.preventDefault();
                            if (newBranch.trim()) void changeBranch({kind: 'createBranch', name: newBranch.trim(), checkout: switchAfterCreate});
                        }}>
                            <label>{labels.newBranch} <input value={newBranch} disabled={panelBusy}
                                onChange={event => setNewBranch(event.currentTarget.value)}/></label>
                            <label><input type="checkbox" checked={switchAfterCreate} disabled={panelBusy}
                                onChange={event => setSwitchAfterCreate(event.currentTarget.checked)}/> {labels.switchAfterCreate}</label>
                            <button type="submit" disabled={panelBusy || !newBranch.trim()}>{labels.createBranch}</button>
                        </form>}
                        {state.snapshot.originBranches.length > 0 && <>
                            <h3>{labels.remoteBranches}</h3>
                            <ul>{state.snapshot.originBranches.map(name => <li key={name}><code>origin/{name}</code>
                                {state.snapshot!.remoteBranches.includes(name) && <button type="button" disabled={panelBusy} aria-label={`${labels.createFromRemote}: origin/${name}`}
                                    onClick={() => void changeBranch({kind: 'createBranch', name, fromRemote: true, checkout: true})}>
                                    {labels.createFromRemote}</button>}
                                {branchState.originBranches!.includes(name) && <button type="button" disabled={panelBusy}
                                    aria-label={labels.deleteRemoteBranchNamed.replace('{name}', () => name)}
                                    onClick={() => void deleteRemoteBranchHere(name)}>{labels.deleteBranchItem}</button>}</li>)}</ul>
                        </>}
                    </section>}
                </aside>
                <main className="twgit-diff" data-git-actions={stageActions.length || writable && selection ? '' : undefined}>
                    <div className="twgit-diff-scroll">
                    <div className="twgit-diff-content">
                    {selection && projectList ? <ProjectElementView changes={projectList} selection={selection} locale={locale}
                        locateBlock={commitView ? undefined : locator}
                        renderBlock={host.renderReviewBlock} onSelectFile={openFile}/> :
                        selected ? <FileDiffView change={selected} diff={diff ?? null} labels={labels} locale={locale}
                            locateBlock={fileLocator(selected)} onOpenTabs={openFileTabs(selected)}
                            renderBlock={host.renderReviewBlock}/> :
                            <p className="twgit-nothing-chosen">{commitView && !commit ? labels.selectRecord : labels.select}</p>}
                    </div>
                    {writable && selection?.element.files.some(file => pending.has(file.path)) ? <div className="twgit-diff-actions" role="group"
                        aria-label={labels.recordFileActions}><div>
                            <button type="button" disabled={panelBusy}
                                onClick={() => toggleCommitElement(selection.element.key, elementIncluded(selection.element.key) !== true)}>
                                <span aria-hidden="true">{elementIncluded(selection.element.key) === true ? '■' : '☑️'}</span>
                                {labels[elementIncluded(selection.element.key) === true ? 'unstage' : 'stage']}</button>
                            {!projectBase && elementRefusal ? <details className="twgit-more"><summary>{labels.undoChanges}</summary>
                                <button type="button" disabled aria-describedby={`${panelId}-element-discard`}>{labels.discard}</button>
                                <small id={`${panelId}-element-discard`}>{discardReason(labels, elementRefusal)}</small>
                            </details> : <button type="button" className="twgit-discard" disabled={panelBusy || !projectBase && !refusals || elementFiles.some(path => unsaved.has(path))}
                                onClick={() => void (projectBase ? discardProject(selection.element.key) : discardChanges(elementFiles))}>{labels.discard}</button>}
                        </div></div> : stageActions.length > 0 && <div className="twgit-diff-actions" role="group" aria-label={labels.recordFileActions}>
                        {stageActions.map(file => {
                            const kind = selectedPaths.has(file.path) ? 'unstage' : 'stage';
                            const descriptionId = `${panelId}-target-${kind}-${encodeURIComponent(file.path)}`;
                            const refusal = refusals?.get(file.path), reasonId = descriptionId + '-discard';
                            return <div key={file.group + ':' + file.path}>
                                <FileIdentity path={file.path} id={descriptionId}/>
                                <button type="button"
                                    aria-describedby={descriptionId} disabled={panelBusy || kind === 'stage' && (unsaved.has(file.path) || !pending.has(file.path))}
                                    onClick={() => toggleCommitFile(file.path, kind === 'stage')}>
                                    <span aria-hidden="true">{kind === 'stage' ? '☑️' : '■'}</span>{labels[kind]}</button>
                                {refusal ? <details className="twgit-more"><summary>{labels.undoChanges}</summary>
                                    <button type="button" disabled aria-describedby={`${descriptionId} ${reasonId}`}>{labels.discard}</button>
                                    <small id={reasonId}>{discardReason(labels, refusal)}</small>
                                </details> : <button type="button" className="twgit-discard" aria-describedby={descriptionId}
                                    disabled={panelBusy || !refusals || unsaved.has(file.path)}
                                    onClick={() => void discardChanges([file.path])}>{labels.discard}</button>}
                            </div>;
                        })}
                    </div>}
                    </div>
                </main>
                {writable && snapshot?.branch && (savedFiles.length > 0 || snapshot.head) && <footer className="twgit-commit-footer">
                    <form className="twgit-commit" aria-label={labels.nextRecord} onSubmit={event => {
                        event.preventDefault();
                        if (!commitReady) return;
                        const typed = needsAuthor ? {name: authorDraft.name.trim(), email: authorDraft.email.trim()} : undefined;
                        if (typed) saveAuthor(typed);
                        const author = host.localWrite?.author?.() ?? typed;
                        const others = filesToCommit.map(file => file.path).filter(path => !rowFiles?.has(path));
                        const readSelection = async (repository: Repository) => ({branch: snapshot.branch!, head: snapshot.head,
                            files: partial && elementContext ? await repository.selectProjectElements(snapshot, elementContext.folder,
                                elementContext.list, currentSelection.elements, others, host.validateProjectVersion) : filesToCommit});
                        if (amending) void localOperation(async (repository, guard) => {
                            const {oid} = await readAmendment(repository);
                            guard();
                            if (oid !== amending.oid) throw new GitPanelError('changed');
                            const selection = filesToCommit.length ? await readSelection(repository) : undefined;
                            guard();
                            return {kind: 'amendCommit', head: oid, message, author, ...selection && {selection}};
                        });
                        else void localOperation(async repository => ({kind: 'commit', message, author, selection: await readSelection(repository)}), labels.committed);
                    }}>
                        {(savedFiles.length > 0 || amending) && <><p role="status">{labels.selectedFiles.replace('{count}', String(filesToCommit.length))}</p>
                        {partial && <div className="twgit-partial" role="note">
                            <p>{labels.partialCommit}</p>
                            {partial.definitions.length > 0 && <p>{labels.partialDefinitions.replace('{names}', partial.definitions.join(locale.startsWith('ja') ? '、' : ', '))}</p>}
                            {partial.addedExtensions && <p>{labels.partialExtensions}</p>}
                        </div>}
                        {partial && partial.problems.length > 0 && <p role="alert">{labels.partialProblems.replace('{names}',
                            [...new Set(partial.problems.map(problem => problem.target))].join(locale.startsWith('ja') ? '、' : ', '))}</p>}
                        {elementContext && omittedStates(elementContext, currentSelection, partial).length > 0 &&
                            <p role="note">{labels.omittedStates}</p>}
                        <label>{labels.commitLabel}<textarea value={message} rows={3} disabled={panelBusy}
                            onChange={event => setMessage(event.currentTarget.value)}/></label>
                        {/* Kept when the person leaves a field, so other commits, such as a retried save and commit, can use it without one here. */}
                        {needsAuthor && <fieldset className="twgit-commit-author" disabled={panelBusy} onBlur={() => {
                            if (isValidAuthor(authorDraft)) saveAuthor({name: authorDraft.name.trim(), email: authorDraft.email.trim()});
                        }}>
                            <legend>{labels.commitAuthorTitle}</legend>
                            <p>{labels.commitAuthorHelp}</p>
                            <label>{labels.commitAuthorName}<input type="text" autoComplete="name" maxLength={256} value={authorDraft.name}
                                onChange={event => {const name = event.currentTarget.value; setAuthorDraft(author => ({...author, name}));}}/></label>
                            <label>{labels.commitAuthorEmail}<input type="email" autoComplete="email" maxLength={256} value={authorDraft.email}
                                aria-invalid={authorDraft.email.trim() !== '' && !isValidAuthor({name: 'x', email: authorDraft.email}) || undefined}
                                onChange={event => {const email = event.currentTarget.value; setAuthorDraft(author => ({...author, email}));}}/></label>
                        </fieldset>}
                        </>}
                        {amending && <p>{labels.amendHelp}</p>}
                        <CommitButton amending={!!amending} ready={commitReady} busy={panelBusy} canAmend={!!snapshot.head} labels={labels} onMode={toggleAmend}/>
                    </form>
                </footer>}
                </div>}
            </div>)}
    </>;
    // In a tab the Editor stays usable beside the panel, so there is no backdrop, focus trap or Escape to close.
    return <>
        {slot ? createPortal(<div className="twgit-panel twgit-panel-tab" ref={dialog} tabIndex={-1} role="region" aria-label={labels.title}>{content}</div>,
            slot.element) : <PlusDialogFrame title={labels.title} closeLabel={labels.close} size="full" onRequestClose={closePanel}>
            <div className="twgit-panel twgit-panel-embedded" ref={dialog} tabIndex={-1}>{content}</div>
        </PlusDialogFrame>}
        {connectionDialog}
        {releaseDialog}
        {gitHubLinksDialog}{originDialog}
    </>;
}

const refsOf = ({branch, head, branches, remoteBranches, originBranches}: Snapshot): BranchRefs =>
    ({branch, head, branches, remoteBranches, originBranches});
const announce = () => {for (const listener of [...registrations]) listener();};

/** Starts Git for the project that is open: in place where its folder allows it, otherwise through a copy. */
function GitStart({setup, locale}: {setup?: GitSetup; locale: string}) {
    const labels = labelsFor(locale);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const live = useRef(true);
    useEffect(() => {
        live.current = true;
        return () => {live.current = false;};
    }, []);
    const target = setup?.target();
    if (!setup || !target) return null;
    return <div className="twgit-git-start">
        <p>{target === 'folder' ? labels.startInPlace : labels.startCopy}</p>
        <button type="button" className="twgit-primary" disabled={busy} onClick={() => {
            setBusy(true);
            setError(undefined);
            void setup.start(locale).catch((reason: unknown) => {
                if (live.current) {
                    const text = reason instanceof GitPanelError ? labels[reason.code as keyof typeof labels] : reason instanceof Error ? reason.message : String(reason);
                    setError(typeof text === 'string' ? text : labels.failed);
                };
            }).finally(() => {if (live.current) setBusy(false);});
        }}>{target === 'folder' ? labels.startInPlaceButton : labels.startCopyButton}</button>
        {error && <p role="alert">{error}</p>}
    </div>;
}

export function mountGitPanel({vm, document, host}: {vm: object; document: Document; host: GitHost}) {
    // A host with its own folder commands binds the repository itself, so it needs neither the folder picker nor chooseRoot.
    if (!(document.defaultView as PickerWindow)?.showDirectoryPicker && !host.chooseRoot && !host.openFolder) return null;
    const root = document.createElement('div');
    document.body.append(root);
    const controller = createController();
    controller.collaboration = host.collaboration;
    if (host.openFolder) {
        controller.openFolder = locale => host.openFolder!(locale);
        if (host.openBrowserFolder) controller.openBrowserFolder = locale => host.openBrowserFolder!(locale);
        controller.deviceFolders = host.deviceFolders !== false;
        controller.gitSetup = host.gitSetup;
    }
    controllers.set(vm, controller);
    let nextView = 0, disposed = false, busyOwner: Controller | undefined;
    type Member = {id: string; number: number; locale: string; name?: string; open: boolean; close?: () => void};
    const members = new Map<Controller, Member>([[controller, {id: 'local-git', number: 1, locale: 'en', open: false}]]);
    const defaultTitle = (locale: string, number: number) => labelsFor(locale).title + (number > 1 ? `(${number})` : '');
    const titleOf = (member: Member) => member.name ?? defaultTitle(member.locale, member.number);
    const listeners = new Set<() => void>();
    const notify = () => {for (const listener of [...listeners]) listener();};
    const draw = () => render(<>{[...members].map(([view, item]) =>
        <GitPanel key={item.id} vm={vm} document={document} host={host} controller={view} views={views}/>)}</>, root);
    const views: PanelViews = {
        binding: initial,
        documentId: view => members.get(view)!.id,
        title(view, locale) {const member = members.get(view)!; member.locale = locale; return titleOf(member);},
        rename(view, title) {const member = members.get(view); if (member && title.trim()) member.name = title.trim();},
        hasOpen: () => [...members.values()].some(item => item.open),
        opened(view, open, close) {const item = members.get(view); if (item) {item.open = open; if (close) item.close = close;} notify();},
        route(view, language, inactive) {
            if (inactive && views.hasOpen()) return true;
            if (members.get(view)?.open) return false;
            const existing = [...members].find(([, item]) => item.open)?.[0];
            if (view !== controller || !existing) return false;
            existing.open(language); return true;
        },
        duplicate(language) {
            if (disposed) return;
            let number = nextView + 2;
            const used = new Set([...members.values()].map(titleOf));
            while (used.has(defaultTitle(language, number))) number++;
            nextView = number - 1;
            const view = createController(); view.collaboration = host.collaboration;
            members.set(view, {id: 'local-git-view-' + nextView, number, locale: language, open: false});
            draw(); view.open(language);
        },
        canClose: () => !views.binding.repository || [...members.values()].filter(item => item.open).length > 1,
        subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};},
        share(source, state) {
            views.binding = {...initial, repository: state.repository, repositoryName: state.repositoryName,
                snapshot: state.snapshot, project: state.project, defaultProject: state.defaultProject,
                openedVersion: state.openedVersion, changes: state.changes};
            for (const view of members.keys()) if (view !== source) view.receiveBinding?.(views.binding);
            notify();
        },
        changed: notify,
        remove(view) {
            if (view === controller) return;
            queueMicrotask(() => {if (!disposed && !members.get(view)?.open) {members.delete(view); draw();}});
        },
        busy: view => !!busyOwner && busyOwner !== view,
        wait: () => new Promise(resolve => {
            const stop = views.subscribe(() => {if (!busyOwner) {stop(); resolve();}});
            if (!busyOwner) {stop(); resolve();}
        }),
        start(view) {busyOwner = view; notify();},
        end(view) {if (busyOwner === view) {busyOwner = undefined; notify();}}
    };
    draw();
    announce();
    return {refresh: () => controller.refresh(), open: (locale: string, inactive?: boolean) => controller.open(locale, inactive),
        selectRepository: (root: FileSystemDirectoryHandle, project: FileSystemDirectoryHandle) =>
            controller.selectRepository(root, project),
        clearRepository: () => controller.clearRepository(),
        showCommit(oid: string, locale = 'en') {
            if (controller.repository) controller.openCommit(locale, controller.repository, oid);
        },
        switchBranch: (name: string) => controller.changeBranch({kind: 'switchBranch', name}),
        getCommitRepository() {
        const repository = controller.repository;
        if (!host.localWrite || !repository) return null;
        return {
            root: repository.root,
            current: () => controllers.get(vm) === controller && controller.repository === repository
        };
    }, dispose() {
        disposed = true;
        views.binding = initial;
        busyOwner = undefined;
        notify();
        for (const item of [...members.values()]) if (item.open) item.close?.();
        listeners.clear();
        if (controllers.get(vm) === controller) controllers.delete(vm);
        void host.connectionSettings?.disconnect().catch(() => {});
        unmountComponentAtNode(root);
        root.remove();
        announce();
    }};
}

/** The branch button of the panel mounted for `vm`, or nothing while no panel is mounted for it. */
/** Shows a repository in the panel mounted for `vm`. `false` when there is no panel, or it did not open. */
export const showRepository = (vm: object, root: FileSystemDirectoryHandle) =>
    controllers.get(vm)?.selectRepository(root, root) ?? Promise.resolve(false);

/** Calls `listener` with the controller of the panel mounted for `vm`, now and whenever it is mounted or disposed. */
function findController(vm: object, listener: (controller: Controller | undefined) => void) {
    const update = () => listener(controllers.get(vm));
    registrations.add(update);
    update();
    return () => {registrations.delete(update);};
}

/** The panel mounted for `vm` and what it last published. Following it keeps the closed panel watching the branches. */
function useController(vm: object) {
    const [controller, setController] = useState(() => controllers.get(vm));
    useEffect(() => findController(vm, setController), [vm]);
    const [state, setState] = useState(controller?.branch);
    const [folder, setFolder] = useState(controller?.folder ?? false);
    const [selected, setSelected] = useState(controller?.selectedCommit ?? null);
    useEffect(() => {
        if (!controller) return;
        const update = () => {setState(controller.branch); setFolder(controller.folder); setSelected(controller.selectedCommit);};
        update();
        return controller.follow(update);
    }, [controller]);
    return {controller, state, folder, selected};
}

function BranchEntry({vm, locale}: {vm: object; locale: string}) {
    const {controller, state} = useController(vm);
    // The Git panel at the side is the one place to set Git up; the menu bar shows Git once a repository is chosen.
    if (!controller || !state?.repository) return null;
    return <BranchButton state={state} locale={locale} open={() => controller.open(locale)} choose={() => void controller.choose(locale)}
        reload={() => controller.reload()}
        switchBranch={name => controller.changeBranch({kind: 'switchBranch', name})}
        createBranch={(name, checkout) => controller.changeBranch({kind: 'createBranch', name, checkout})}
        createFromRemote={name => controller.changeBranch({kind: 'createBranch', name, fromRemote: true, checkout: true})}
        deleteBranch={name => controller.deleteBranch(name)} renameBranch={name => controller.renameBranch(name)}
        deleteRemoteBranch={name => controller.deleteRemoteBranch(name)}/>;
}

/**
 * Renders the button for the host's menu bar that shows the current branch of the panel mounted for `vm` and opens the
 * menu of branches, the panel and the repository choice. It renders nothing while no panel is mounted for `vm`, such as
 * when the host does not offer local Git, and shares the panel's repository, operations and checks.
 */
export function renderBranchButton(createElement: (component: any, props: any, ...children: any[]) => any,
    {vm, locale = 'en'}: {vm: object; locale?: string}) {
    return createElement(BranchEntry, {vm, locale});
}

/** Adds Git commands next to the host's project-folder command. A repository is chosen in the Git panel at the side. */
/**
 * The File menu's Releases… and Open GitHub pages… items. With the GUI's `MenuSection`, they stand in a section of their
 * own, so a divider sets them apart from the folder commands above them.
 */
export function GitFileMenu({vm, locale = 'en', MenuItem, MenuSection, onRequestClose, exportProject}: {
    vm: object; locale?: string; MenuItem: React.ElementType; MenuSection?: React.ElementType; onRequestClose(): void;
    exportProject?: () => void;
}) {
    const {controller} = useController(vm);
    const repository = controller?.repository;
    const [release, setRelease] = useState<{repository: Repository; url: string | null}>();
    useEffect(() => {
        if (!repository) return;
        let current = true;
        const update = (url: string | null) => {if (current) setRelease({repository, url});};
        void repository.readOrigin().then(origin => {
            const name = gitHubRepositoryFromOrigin(origin);
            update(name ? gitHubPage(name) : null);
        }, () => update(null));
        return () => {current = false;};
    }, [repository]);
    if (!controller) return null;
    const releaseUrl = release && release.repository === repository ? release.url : null;
    const japanese = locale.startsWith('ja');
    const item = (command: string, label: string, icon: 'github' | 'tag', action?: () => void) => {
        const run = action && (() => {onRequestClose(); action();});
        return <MenuItem command={command} onClick={run}>
            <span role="button" tabIndex={run ? 0 : -1} aria-disabled={!run || undefined}
                className="twgit-file-menu-item" onKeyDown={event => {
                    if (!run || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    run();
                }}><PanelIcon name={icon}/>{label}</span>
        </MenuItem>;
    };
    const releases = item('git-releases', japanese ? 'リリース…' : 'Releases…', 'tag',
        !repository || release?.repository === repository ?
            () => controller.openRelease(locale, releaseUrl || null, exportProject) : undefined);
    const pages = item('git-github-links', `${gitHubLinksTitle(locale)}…`, 'github', () => controller.openGitHubLinks(locale));
    return MenuSection ? <MenuSection>{releases}{pages}</MenuSection> : <>{releases}{pages}</>;
}

type History = {commits: HistoryCommit[]; cursor: HistoryCursor | null; loading: boolean; failed: boolean};

/** The history of the panel's repository, read again whenever its branches move. */
function HistoryEntry({vm, locale, query}: {vm: object; locale: string; query: string}) {
    const {controller, state, folder, selected} = useController(vm);
    const labels = labelsFor(locale);
    const repository = state && controller?.repository || null;
    const [history, setHistory] = useState<History>({commits: [], cursor: null, loading: false, failed: false});
    const [preferences, setPreferences] = useState(false);
    const ticket = useRef(0);
    const root = useRef<HTMLDivElement>(null);
    const refs = state ? [state.head, ...state.branches, '', ...state.remoteBranches, '', ...state.originBranches ?? []].join('\n') : '';
    useEffect(() => {
        const current = ++ticket.current;
        if (!repository) {
            setHistory({commits: [], cursor: null, loading: false, failed: false});
            return;
        }
        // The rows read before stay until the new page arrives, so focus in the list is kept.
        setHistory(previous => ({...previous, cursor: null, loading: true, failed: false}));
        repository.history().then(page => {
            if (ticket.current === current) setHistory({commits: page.commits, cursor: page.cursor, loading: false, failed: false});
        }, () => {
            if (ticket.current === current) setHistory({commits: [], cursor: null, loading: false, failed: true});
        });
    }, [repository, refs]);
    // Each snapshot can follow a fetch or a push. The colors read before stay until the new ones arrive.
    const snapshot = controller?.snapshot ?? null;
    const [publication, setPublication] = useState<{repository: Repository; value: CommitPublication} | null>(null);
    useEffect(() => {
        if (!repository || history.loading || !history.commits.length) return;
        let live = true;
        repository.readCommitPublication(history.commits.map(commit => commit.oid)).then(value => {
            if (live) setPublication({repository, value});
        }, () => {if (live) setPublication(null);});
        return () => {live = false;};
    }, [repository, snapshot, history.commits, history.loading]);
    const showMore = () => {
        if (!repository || !history.cursor || history.loading) return;
        const current = ticket.current;
        setHistory(previous => ({...previous, loading: true}));
        repository.history({after: history.cursor}).then(page => {
            if (ticket.current === current) setHistory(previous => ({commits: [...previous.commits, ...page.commits],
                cursor: page.cursor, loading: false, failed: false}));
        }, () => {
            if (ticket.current === current) setHistory(previous => ({...previous, cursor: null, loading: false, failed: true}));
        });
    };
    // A commit chosen in the panel comes into view here, read first when it is on a later page.
    const listed = selected !== null && history.commits.some(commit => commit.oid === selected);
    const reads = selected !== null && !listed && !!history.cursor && !history.loading;
    useEffect(() => {if (reads) showMore();}, [reads, history.commits]);
    useEffect(() => {
        if (listed) root.current?.querySelector(`.twgit-graph-commit[data-oid="${selected}"]`)?.scrollIntoView?.({block: 'nearest'});
    }, [listed, selected]);
    const {report, reportDeletion, reportRemoteDeletion, reportRename, element: snackbar} = useBranchSnackbar(locale, !!state?.project, {
        open: () => controller?.open(locale), reload: () => controller?.reload()
    }, () => root.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({preventScroll: true}));
    if (!controller || !state) return null;
    const modes = controller.connectionModes;
    const {openFolder, openBrowserFolder, deviceFolders} = controller;
    // Before a repository is bound, this panel is where Git is set up: the GitHub connection mode, then the project folder.
    // A host with folder commands binds the opened folder's repository itself; other hosts let the panel choose one.
    if (!repository) return <div className="twgit-history-view twgit-setup" ref={root}>
        <h3>{labels.setupTitle}</h3>
        {openFolder && folder && <p role="status">{labels.setupNotRepository}</p>}
        <GitStart setup={controller.gitSetup} locale={locale}/>
        <ol>
            {modes.length > 0 && <li>
                <p>{labels.setupConnection}</p>
                <button type="button" onClick={() => controller.unifiedAccounts ? controller.connect(locale) : setPreferences(true)}>{labels.connectionMethod}</button>
            </li>}
            {openFolder ? <li>
                <p>{controller.gitSetup?.target() ? labels.setupOtherFolder : labels.setupFolder}</p>
                <div className="twgit-setup-actions">
                    {/* Safari and Firefox cannot pick folders on the device; the browser's folders stay available. */}
                    <button type="button" disabled={deviceFolders === false} onClick={() => openFolder(locale)}>{labels.openFolder}</button>
                    {openBrowserFolder && <button type="button" onClick={() => openBrowserFolder(locale)}>{labels.openBrowserFolder}</button>}
                </div>
                {deviceFolders === false && <p className="twgit-setup-note">{labels.deviceFoldersUnavailable}</p>}
            </li> : <li>
                <p>{labels.setupRepository}</p>
                <button type="button" onClick={() => void controller.choose(locale)}>{labels.choose}</button>
            </li>}
        </ol>
        <p>{openFolder ? labels.historyViewEmptyFolder : labels.historyViewEmpty}</p>
        {preferences && <GitConnectionPreferences view={window} modes={modes} locale={locale}
            onClose={() => setPreferences(false)}/>}
    </div>;
    const change = async (operation: BranchOperation) => {
        const result = await controller.changeBranch(operation);
        report(result, operation.kind === 'switchBranch' || !!operation.checkout);
        return result;
    };
    const term = query.trim().toLowerCase();
    const matches = term ? history.commits.filter(commit => [commit.message, commit.fullMessage ?? '', commit.author, commit.oid, ...commit.refs.map(ref => ref.name)]
        .some(value => value.toLowerCase().includes(term))) : history.commits;
    return <div className="twgit-history-view" ref={root}>
        {modes.length > 0 && <div className="twgit-history-actions">
            <button type="button" disabled={state.busy} title={connectionStateLabel(locale, controller.connectionStatus)}
                onClick={() => controller.connect(locale)}>
                <GitHubConnectionIcon status={controller.connectionStatus}/>{labels.connectGitHub}</button>
        </div>}
        {!term && <HistoryScope branch={state.branch} head={state.head} locale={locale}/>}
        {term && !history.loading && !matches.length && <p role="status">{history.cursor ? labels.historySearchMore : labels.historyNoMatches}</p>}
        <HistoryZoom locale={locale}>
        <HistoryGraph commits={matches} publication={publication?.repository === repository ? publication.value : null} flat={Boolean(term)} selected={selected} expandSelected={false} locale={locale} busy={state.busy}
            onShowWork={controller.collaboration?.showCommitWork} workLabel={controller.collaboration?.workLabel} onSelect={oid => {
            controller.openCommit(locale, repository, oid);
        }}
            hasMore={!!history.cursor} loadingMore={history.loading} onShowMore={showMore} localBranches={state.branches}
            onOpenVersion={controller.openVersion} onRestoreVersion={controller.restoreVersion}
            {...state.writable ? {
                // A refused create stays in the graph's form with its reason; only a done one is told in the snackbar.
                onCreateBranch: async (oid: string, name: string, checkout: boolean) => {
                    const result = await controller.changeBranch({kind: 'createBranch', name, at: oid, checkout});
                    if (result.done) report(result, checkout);
                    return result;
                },
                onSwitchBranch: (name: string) => change({kind: 'switchBranch', name}),
                onCreateFromRemote: (name: string) => change({kind: 'createBranch', name, fromRemote: true, checkout: true}),
                onDeleteBranch: async (name: string) => reportDeletion(await controller.deleteBranch(name)),
                onRenameBranch: async (name: string) => reportRename(await controller.renameBranch(name)),
                ...state.originBranches?.length ? {onDeleteRemoteBranch: async (name: string) =>
                    reportRemoteDeletion(await controller.deleteRemoteBranch(name))} : {}
            } : {}}/>
        </HistoryZoom>
        {history.loading && !history.commits.length && <p role="status">{labels.historyLoading}</p>}
        {history.failed && <p>{labels.historyFailed}</p>}
        {snackbar}
    </div>;
}

/**
 * Renders the history graph of the repository chosen in the panel mounted for `vm`, for a side panel of the host. It
 * opens the commit's changes in the panel on selection. It follows branch changes made anywhere, offers the graph's
 * branch actions when the panel allows writes and tells their results in the branch button's snackbar. Before a
 * repository is chosen it offers to choose one; it renders nothing while no panel is mounted for `vm`.
 */
export function renderHistoryView(createElement: (component: any, props: any, ...children: any[]) => any,
    {vm, locale = 'en', query = ''}: {vm: object; locale?: string; query?: string}) {
    return createElement(HistoryEntry, {vm, locale, query});
}

/** The placeholder of the search box above the history view. */
export const historySearchLabel = (locale = 'en') => /^ja(?:-|$)/i.test(locale) ? 'コミットを検索' : 'Search commits';

/** Reads the baseline of a project-folder file from a repository already accessible to the Editor. */
export async function readProjectHeadFile(vm: object, directory: FileSystemDirectoryHandle, path: string, limit: number) {
    const controller = controllers.get(vm);
    if (!controller) return null;
    const repository = controller.repository;
    if (repository) {
        const scope = await resolveFromRoot(repository.root, directory);
        if (scope) return repository.readHeadFile([...scope, path].join('/'), limit);
    }
    // The project itself may be the repository root even before a repository is chosen in the Git panel.
    try {
        await directory.getDirectoryHandle('.git');
    } catch (error) {
        if (['NotFoundError', 'TypeMismatchError'].includes((error as DOMException).name)) return null;
        throw error;
    }
    return (await openRepository(directory)).readHeadFile(path, limit);
}

/**
 * Follows the Git status of the files under `directory`, as the panel mounted for `vm` last read it, and calls
 * `listener` with their marks by path relative to `directory`. The marks are empty while no repository is chosen or
 * `directory` is outside it. Returns the function that stops following.
 */
export function followChangeMarks(vm: object, directory: FileSystemDirectoryHandle,
    listener: (marks: ReadonlyMap<string, ChangeMark>) => void) {
    let stopped = false;
    let read: Snapshot | null | undefined;
    let unfollow = () => {};
    const update = async (controller: Controller | undefined) => {
        const {repository, snapshot} = controller ?? {repository: null, snapshot: null};
        if (snapshot === read) return;
        read = snapshot;
        const path = repository && snapshot ? await resolveFromRoot(repository.root, directory).catch(() => null) : null;
        if (!stopped && read === snapshot) listener(path ? changeMarks(snapshot!.changes, path.join('/')) : new Map());
    };
    const unregister = findController(vm, controller => {
        unfollow();
        unfollow = controller ? controller.follow(() => void update(controller)) : () => {};
        void update(controller);
    });
    return () => {
        stopped = true;
        unregister();
        unfollow();
    };
}

/** Watches the open folder's Git status independently of the visibility of the Git panel. */
export function followFileStatuses(vm: object, directory: FileSystemDirectoryHandle,
    listener: (statuses: ReadonlyMap<string, FileStatus>) => void) {
    let repository: Repository | null | undefined;
    let unfollow = () => {};
    let stopWatching = () => {};
    let generation = 0;
    const follow = async (next: Repository | null | undefined) => {
        if (next === repository) return;
        repository = next;
        const ticket = ++generation;
        stopWatching();
        listener(new Map());
        if (!next) return;
        const path = await resolveFromRoot(next.root, directory).catch(() => null);
        if (!path || generation !== ticket) return;
        const scope = path.join('/');
        let fingerprint: string | undefined;
        let local: Awaited<ReturnType<Repository['readFileStatus']>> | undefined;
        let merged: MergedFileVersions = new Map();
        let remoteKey = '';
        let remoteRequest: AbortController | undefined;
        let checkAgain = 0;
        const publish = () => {
            if (local) listener(fileStatuses(local.changes, local.committed, local.upstream, merged, scope));
        };
        const checkRemote = () => {
            const name = gitHubRepositoryFromOrigin(local?.remote);
            const {branch, upstreamBranch, pushed} = local ?? {};
            const key = name && branch && upstreamBranch && pushed ? JSON.stringify([name, branch, upstreamBranch, pushed]) : '';
            if (key !== remoteKey) {
                remoteRequest?.abort();
                remoteRequest = undefined;
                remoteKey = key;
                merged = new Map();
                checkAgain = 0;
            }
            if (!name || !upstreamBranch || !pushed || remoteRequest || Date.now() < checkAgain) return;
            const request = new AbortController();
            remoteRequest = request;
            const timeout = setTimeout(() => request.abort(), 10000);
            void createGitHubPullRequests(name).mergedFileVersions(pushed, scope, request.signal, upstreamBranch).then(result => {
                if (!request.signal.aborted) {
                    merged = result;
                    publish();
                }
            }).catch(() => {
                // Keep the local status when GitHub cannot confirm the merge.
            }).finally(() => {
                clearTimeout(timeout);
                if (remoteRequest === request) {
                    remoteRequest = undefined;
                    checkAgain = Date.now() + 120000;
                }
            });
        };
        const stop = watchRepository(document, next.root, async stopped => {
            const probe = await next.probe(scope, true);
            if (stopped() || probe === 'locked') return;
            if (probe === fingerprint) {
                checkRemote();
                return;
            }
            try {
                const status = await next.readFileStatus(scope, probe);
                if (stopped()) return;
                local = status;
                fingerprint = probe;
                checkRemote();
                publish();
            } catch {
                if (stopped()) return;
                local = undefined;
                fingerprint = undefined;
                checkRemote();
                listener(new Map());
            }
        });
        stopWatching = () => {stop(); remoteRequest?.abort();};
    };
    const unregister = findController(vm, controller => {
        unfollow();
        const update = () => void follow(controller?.repository);
        unfollow = controller?.follow(update) ?? (() => {});
        update();
    });
    return () => {
        generation++;
        unregister();
        unfollow();
        stopWatching();
    };
}

/** Gives an explorer write actions only while its directory belongs to the selected writable repository. */
export function followExplorerGit(vm: object, directory: FileSystemDirectoryHandle,
    listener: (actions?: ExplorerGitActions) => void) {
    let ticket = 0;
    let unfollow = () => {};
    const unregister = findController(vm, controller => {
        unfollow();
        let previous: Repository | null | undefined;
        const update = async () => {
            const repository = controller?.branch.writable && controller.branch.branch ? controller.repository : null;
            if (repository === previous) return;
            previous = repository;
            const current = ++ticket;
            listener();
            if (!repository || !controller || !await resolveFromRoot(repository.root, directory).catch(() => null) || current !== ticket) return;
            listener({
                change: (kind, entry, isCurrent) => controller.changeExplorerEntry(repository, directory, kind, entry,
                    () => current === ticket && isCurrent()),
                refresh: () => current === ticket ? controller.refresh(false, true) : Promise.resolve()
            });
        };
        unfollow = controller?.follow(() => void update()) ?? (() => {});
        void update();
    });
    return () => {
        ticket++;
        unregister();
        unfollow();
    };
}
