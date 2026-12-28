import {composeProject, linkedElements, projectElements, type PartialProject} from './partial-project.js';
import type {ProjectChangeList} from './project-change-model.js';
import {actorStateDirectory} from './version-files.js';

export interface ElementSelection {
    /** Files that are recorded as they are in the working tree. */
    paths: ReadonlySet<string>;
    /** Rows of the project that are recorded without the rest of the project file. */
    elements: ReadonlySet<string>;
}

export interface ElementSelectionContext {
    list: ProjectChangeList;
    sources: {before: string | null; after: string | null};
    /** The project folder, `''` for the repository root. */
    folder: string;
    /** Saved changes that are not recorded yet, by path, with the working tree's version. */
    pending: ReadonlyMap<string, {after: string | null}>;
}

const join = (folder: string, path: string) => folder ? folder + '/' + path : path;
const projectPath = (context: ElementSelectionContext) => join(context.folder, 'project.source.json');
const rowsWithFiles = (context: ElementSelectionContext) =>
    projectElements(context.list).filter(element => element.files.some(file => context.pending.has(file.path)));

/** The files that a selection of every row records: the rows' own files and the settings files that belong to them. */
function wholeProject(context: ElementSelectionContext) {
    const paths = new Set([projectPath(context)]);
    for (const element of rowsWithFiles(context)) for (const file of element.files) paths.add(file.path);
    for (const path of context.pending.keys()) {
        if (['sb3-source.json', 'embedded-extensions.json'].some(name => path === join(context.folder, name)) ||
            path.startsWith(join(context.folder, 'extensions/'))) paths.add(path);
    }
    return [...paths].filter(path => context.pending.has(path));
}

/** Whether a row only stands for a file whose project data did not change, such as an edited asset. */
const isFileRow = (context: ElementSelectionContext, key: string) =>
    !projectElements(context.list).find(element => element.key === key)?.files.some(file => file.path === projectPath(context));

/** Selects or clears one row, with the rows that belong to it. Every row together records the files as they are. */
export function toggleElement(context: ElementSelectionContext, selection: ElementSelection, key: string, included: boolean): ElementSelection {
    const project = projectPath(context);
    const paths = new Set(selection.paths), elements = new Set(selection.elements);
    if (isFileRow(context, key)) {
        const files = projectElements(context.list).find(element => element.key === key)?.files ?? [];
        for (const {path} of files) included && context.pending.has(path) ? paths.add(path) : paths.delete(path);
        return {paths, elements};
    }
    const rows = rowsWithFiles(context).map(element => element.key).filter(item => !isFileRow(context, item));
    const linked = linkedElements(context.list, key, context.sources.before !== null);
    if (included) {
        if (paths.has(project)) return selection;
        for (const item of linked) elements.add(item);
        if (!rows.every(item => elements.has(item))) return {paths, elements};
        for (const path of wholeProject(context)) paths.add(path);
        return {paths, elements: new Set()};
    }
    if (paths.has(project)) {
        for (const path of wholeProject(context)) paths.delete(path);
        for (const item of rows) elements.add(item);
    }
    for (const item of linked) elements.delete(item);
    return {paths, elements};
}

export const isPartial = (context: ElementSelectionContext, selection: ElementSelection) =>
    selection.elements.size > 0 && !selection.paths.has(projectPath(context));

export function composeSelection(context: ElementSelectionContext, elements: ReadonlySet<string>): PartialProject | null {
    const {before, after} = context.sources;
    return before === null || after === null ? null : composeProject(before, after, context.list, elements);
}

/** The changed files that follow a partial selection, and so are not chosen one by one. */
export function followingFiles(context: ElementSelectionContext, partial: PartialProject) {
    const {folder, pending, list} = context;
    /** Paths that follow the selection, with whether they are recorded. */
    const files = new Map<string, boolean>();
    files.set(projectPath(context), true);
    const manifest = join(folder, 'sb3-source.json');
    const assetsChanged = partial.assets.size !== partial.baseAssets.size || [...partial.assets].some(name => !partial.baseAssets.has(name));
    if (pending.has(manifest)) files.set(manifest, assetsChanged);
    for (const element of projectElements(list)) for (const [version, name] of Object.entries(element.md5ext ?? {})) {
        // An edited asset that the project data does not mention as changed is chosen as a file.
        if (isFileRow(context, element.key)) continue;
        const file = name && element.files.find(({path}) => path.endsWith('/' + name));
        if (!file || !pending.has(file.path)) continue;
        const present = pending.get(file.path)!.after !== null;
        files.set(file.path, files.get(file.path) || (present ? partial.assets.has(name) && !partial.baseAssets.has(name) :
            version === 'before' && !partial.assets.has(name)));
    }
    if (partial.extensions) for (const path of pending.keys()) {
        if (path === join(folder, 'embedded-extensions.json') || path.startsWith(join(folder, 'extensions/'))) files.set(path, true);
    }
    return files;
}

/** Changed actor state documents that are left out although selected code uses them. */
export function omittedStates(context: ElementSelectionContext, selection: ElementSelection, partial: PartialProject | null) {
    const text = partial?.text ?? (selection.paths.has(projectPath(context)) ? context.sources.after : null);
    if (!text?.includes('"twplusactorstate_')) return [];
    return [...context.pending.keys()].filter(path =>
        path.startsWith(join(context.folder, actorStateDirectory + '/')) && !selection.paths.has(path));
}
