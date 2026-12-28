import {equal, isRecord} from './project-source-patch.js';
import {orderKeys} from './merge-json.js';
import {checkProject, formatProjectSource, normalizeLayerOrder, parseSourceProject, projectReferences,
    type ProjectProblem, type SourceProject, type SourceTarget} from './project-source-merge.js';
import {projectAssetNames} from './project-folder-merge.js';
import {definitionDefault, stateKeys, type ProjectChangeList, type ProjectElementChange} from './project-change-model.js';

/** What a commit of selected elements records for the project file, and what it takes along. */
export interface PartialProject {
    text: string;
    /** Asset file names that the recorded project uses, and that the last commit's project uses. */
    assets: ReadonlySet<string>;
    baseAssets: ReadonlySet<string>;
    /** Names of variables, lists and messages whose definitions the selected code brings along. */
    definitions: string[];
    /** The extension settings are recorded, with the extension files. */
    extensions: boolean;
    /** The extension settings were not selected, and are recorded because the selection needs them. */
    addedExtensions: boolean;
    /** References that would not resolve in the recorded version. */
    problems: (ProjectProblem | {target: string; kind: 'missing-extension'; id: string})[];
}

const clone = <T>(value: T): T => value === undefined ? value : structuredClone(value);
const targetKey = (target: SourceTarget) => target.isStage ? 'stage' : 'sprite:' + target.name;
const elementKey = (target: string, kind: string, name = '', repeat = 0) =>
    JSON.stringify(repeat ? [target, kind, name, repeat] : [target, kind, name]);
const nameOf = (value: unknown) => isRecord(value) && typeof value.name === 'string' ? value.name : '';
const section = (target: SourceTarget | undefined, key: string): Record<string, unknown> => {
    const value = target?.[key];
    return isRecord(value) ? value : {};
};
const listOf = (target: SourceTarget | undefined, key: string): unknown[] => {
    const value = target?.[key];
    return Array.isArray(value) ? value : [];
};
const definitionSections = ['variables', 'lists', 'broadcasts'] as const;
/** Project properties that describe the project on their own. The others belong to its extensions and go together. */
const plainProjectKeys = new Set(['monitors', 'meta', 'targetOrder']);
const isExtensionElement = (element: ProjectElementChange) => !(element.properties ?? []).every(key => plainProjectKeys.has(key));

/** Every selectable row of the project. */
export function projectElements(list: ProjectChangeList): ProjectElementChange[] {
    return [...list.targets.flatMap(target => target.elements), ...list.project];
}

/**
 * The rows that are selected together with `key`: a sprite is added or removed as a whole, and so are the extension
 * settings. A project without an earlier version is recorded as a whole.
 */
export function linkedElements(list: ProjectChangeList, key: string, hasBase = true): string[] {
    if (!hasBase) return projectElements(list).map(element => element.key);
    const target = list.targets.find(item => item.elements.some(element => element.key === key));
    if (target) return target.status === 'updated' ? [key] : target.elements.map(element => element.key);
    const element = list.project.find(item => item.key === key);
    return element && isExtensionElement(element) ?
        list.project.filter(isExtensionElement).map(item => item.key) : [key];
}

const extensionOf = (opcode: unknown) => typeof opcode === 'string' ? opcode.slice(0, Math.max(opcode.indexOf('_'), 0)) : '';
const extensionIds = (project: SourceProject) =>
    new Set(Array.isArray(project.extensions) ? project.extensions.filter((id): id is string => typeof id === 'string') : []);
function* usedExtensions(project: SourceProject, known: ReadonlySet<string>) {
    for (const target of project.targets) for (const block of Object.values(section(target, 'blocks'))) {
        const id = isRecord(block) ? extensionOf(block.opcode) : '';
        if (known.has(id)) yield {target: target.name, id};
    }
}

/** The costumes or sounds with only the selected entries changed, pairing repeated names in order as the list does. */
function composeEntries(before: SourceTarget, after: SourceTarget, kind: 'costumes' | 'sounds', selected: (key: string) => boolean) {
    const key = targetKey(after);
    const label = (entries: unknown[]) => {
        const seen = new Map<string, number>();
        return entries.map(entry => {
            const name = nameOf(entry), repeat = seen.get(name) ?? 0;
            seen.set(name, repeat + 1);
            return elementKey(key, kind, name, repeat);
        });
    };
    const old = listOf(before, kind), next = listOf(after, kind);
    const oldKeys = label(old), nextKeys = label(next);
    const result = new Map<string, unknown>();
    for (const [index, id] of oldKeys.entries()) if (nextKeys.includes(id) || !selected(id)) result.set(id, old[index]);
    for (const [index, id] of nextKeys.entries()) if (selected(id)) result.set(id, next[index]);
    const reordered = selected(elementKey(key, 'settings'));
    const order = reordered ? orderKeys(oldKeys, nextKeys, nextKeys) : orderKeys(oldKeys, oldKeys, nextKeys);
    return order.filter(id => result.has(id)).map(id => clone(result.get(id)));
}

/** Comments go with their block when its code is selected, and with the settings otherwise. */
function composeComments(before: SourceTarget, after: SourceTarget, blocks: Record<string, unknown>, code: boolean, settings: boolean) {
    const old = section(before, 'comments'), next = section(after, 'comments');
    const result: Record<string, unknown> = {};
    for (const id of orderKeys(Object.keys(old), Object.keys(old), Object.keys(next))) {
        const attached = [old[id], next[id]].some(comment => isRecord(comment) && typeof comment.blockId === 'string');
        let value = settings || (attached && code) ? next[id] : old[id];
        // A block that stays as it was keeps the comment it names.
        if (value === undefined && Object.values(blocks).some(block => isRecord(block) && block.comment === id)) value = old[id];
        if (value === undefined || (isRecord(value) && typeof value.blockId === 'string' && !Object.hasOwn(blocks, value.blockId))) continue;
        result[id] = clone(value);
    }
    return result;
}

function composeTarget(before: SourceTarget, after: SourceTarget, selected: (key: string) => boolean, code: boolean): SourceTarget {
    const key = targetKey(after);
    const [data, values, settings, state] = ['data', 'values', 'settings', 'state'].map(kind => selected(elementKey(key, kind)));
    const result: Record<string, unknown> = {};
    const blocks = clone(section(code ? after : before, 'blocks'));
    const composed: Record<string, unknown> = {
        blocks, comments: composeComments(before, after, blocks, code, settings),
        costumes: composeEntries(before, after, 'costumes', selected), sounds: composeEntries(before, after, 'sounds', selected)
    };
    for (const name of definitionSections) {
        const old = section(before, name), next = section(after, name);
        const entries: Record<string, unknown> = {};
        for (const id of orderKeys(Object.keys(old), Object.keys(old), Object.keys(next))) {
            const definition = data && Object.hasOwn(next, id) ? withValue(name, next[id], old[id]) : old[id];
            // Removals are applied once the code that uses the definition is known.
            if (definition === undefined) continue;
            entries[id] = values && Object.hasOwn(next, id) ? withValue(name, definition, next[id]) : clone(definition);
        }
        composed[name] = entries;
    }
    for (const name of orderKeys(Object.keys(before), Object.keys(before), Object.keys(after))) {
        const source = Object.hasOwn(composed, name) ? undefined : (stateKeys.has(name) ? state : settings) ? after : before;
        if (source) {
            if (Object.hasOwn(source, name)) result[name] = clone(source[name]);
        } else if (Object.hasOwn(before, name) || Object.keys(composed[name] as object).length) {
            result[name] = composed[name];
        }
    }
    // The costume shown is an index, so it follows the costume's name when the list around it changed.
    if (typeof result.currentCostume === 'number') {
        const from = state ? after : before;
        const costumes = listOf(result as SourceTarget, 'costumes');
        const shown = costumes.findIndex(costume => nameOf(costume) === nameOf(listOf(from, 'costumes')[from.currentCostume as number]));
        result.currentCostume = shown >= 0 ? shown : Math.max(0, Math.min(result.currentCostume, costumes.length - 1));
    }
    return result as SourceTarget;
}

/** `definition` ([name, value, …], or a message's name) with the value of `source`, or the empty value without one. */
function withValue(name: string, definition: unknown, source: unknown) {
    if (name === 'broadcasts' || !Array.isArray(definition)) return clone(definition);
    const value = Array.isArray(source) ? source[1] : definitionDefault(name);
    return [definition[0], clone(value), ...clone(definition.slice(2))];
}

/**
 * Builds the project file that records only the selected rows of `list` on top of the last commit. The working copy
 * is not touched, as with `git add -p`. Selected code brings the definitions it uses, with the last commit's value or
 * an empty one, and the extensions it needs.
 */
export function composeProject(beforeText: string, afterText: string, list: ProjectChangeList, keys: ReadonlySet<string>): PartialProject {
    const before = parseSourceProject(beforeText)!, after = parseSourceProject(afterText)!;
    const selected = (key: string) => keys.has(key);
    const oldTargets = new Map(before.targets.map(target => [targetKey(target), target]));
    const newTargets = new Map(after.targets.map(target => [targetKey(target), target]));
    const statuses = new Map(list.targets.map(target => [target.key, target]));
    const codeSelected = (key: string) => selected(elementKey(key, 'code')) || !!statuses.get(key)?.elements.some(element =>
        element.kind === 'settings' && element.properties?.includes('blockLayout') && keys.has(element.key));
    const targets = new Map<string, SourceTarget>();
    for (const [key, target] of oldTargets) {
        const next = newTargets.get(key);
        if (next) targets.set(key, composeTarget(target, next, selected, codeSelected(key)));
        else if (!statuses.get(key)?.elements.some(element => keys.has(element.key))) targets.set(key, clone(target));
    }
    for (const [key, target] of newTargets) {
        if (!oldTargets.has(key) && statuses.get(key)?.elements.some(element => keys.has(element.key))) targets.set(key, clone(target));
    }
    const oldOrder = [...oldTargets.keys()], newOrder = [...newTargets.keys()];
    const order = selected(JSON.stringify(['project', 'settings', 'targetOrder'])) ?
        orderKeys(oldOrder, newOrder, newOrder) : orderKeys(oldOrder, oldOrder, newOrder);

    const project = {} as SourceProject;
    const extensionElements = list.project.filter(isExtensionElement);
    const settle = (extensions: boolean) => {
        for (const name of Object.keys(project)) delete project[name];
        for (const name of orderKeys(Object.keys(before), Object.keys(before), Object.keys(after))) {
            if (name === 'targets') {
                project.targets = order.filter(key => targets.has(key)).map(key => targets.get(key)!);
                continue;
            }
            const source = selected(JSON.stringify(['project', 'settings', name])) || (extensions && !plainProjectKeys.has(name)) ?
                after : before;
            if (Object.hasOwn(source, name)) project[name] = clone(source[name]);
        }
    };
    let extensions = extensionElements.some(element => keys.has(element.key));
    settle(extensions);

    const known = new Set([...extensionIds(before), ...extensionIds(after)]);
    const missing = () => [...usedExtensions(project, known)].filter(({id}) => !extensionIds(project).has(id));
    let addedExtensions = false;
    if (!extensions && extensionElements.length && missing().some(({id}) => extensionIds(after).has(id))) {
        extensions = addedExtensions = true;
        settle(true);
    }

    const definitions = new Set<string>();
    for (const [key, target] of targets) {
        // An added sprite brings its own definitions, and can use new ones of the stage.
        if (oldTargets.has(key) && !codeSelected(key)) continue;
        const references = projectReferences(target);
        for (const name of definitionSections) for (const id of references[name].keys()) {
            const ownerKey = [key, 'stage'].find(item => Object.hasOwn(section(newTargets.get(item), name), id));
            const owner = ownerKey && targets.get(ownerKey);
            if (!ownerKey || !owner) continue;
            const definition = section(newTargets.get(ownerKey), name)[id];
            const current = section(owner, name)[id];
            const recorded = withValue(name, definition, current);
            if (equal(current, recorded)) continue;
            if (!isRecord(owner[name])) owner[name] = {};
            (owner[name] as Record<string, unknown>)[id] = recorded;
            definitions.add(String(Array.isArray(definition) ? definition[0] : definition));
        }
    }
    for (const [key, target] of targets) {
        if (!oldTargets.has(key) || !newTargets.has(key) || !selected(elementKey(key, 'data'))) continue;
        for (const name of definitionSections) for (const id of Object.keys(section(target, name))) {
            // Code that still uses a removed variable or list is reported below; a message is only a name.
            if (!Object.hasOwn(section(newTargets.get(key), name), id) && !(name === 'broadcasts' &&
                project.targets.some(user => projectReferences(user).broadcasts.has(id)))) delete (target[name] as Record<string, unknown>)[id];
        }
    }
    normalizeLayerOrder(project.targets);

    const same = (problem: object) => JSON.stringify(problem);
    const existing = new Set(checkProject(before).map(same));
    return {
        text: formatProjectSource(project), assets: projectAssetNames(project), baseAssets: projectAssetNames(before),
        definitions: [...definitions], extensions, addedExtensions,
        problems: [...checkProject(project).filter(problem => !existing.has(same(problem))),
            ...missing().map(({target, id}) => ({target, kind: 'missing-extension' as const, id}))]
    };
}

/** `sb3-source.json` with the archive entries of the recorded assets, in the order the two versions list them. */
export function composeManifest(beforeText: string, afterText: string, assets: ReadonlySet<string>,
    known: ReadonlySet<string>): string {
    const before: unknown = JSON.parse(beforeText), after: unknown = JSON.parse(afterText);
    if (!isRecord(before) || !Array.isArray(before.archiveEntries)) return beforeText;
    const listed = (value: unknown) => isRecord(value) && Array.isArray(value.archiveEntries) ?
        value.archiveEntries.filter((name): name is string => typeof name === 'string') : [];
    const old = listed(before);
    const entries = orderKeys(old, old, [...new Set([...listed(after), ...assets])])
        .filter(name => known.has(name) || assets.has(name) ? assets.has(name) : old.includes(name));
    return equal(entries, before.archiveEntries) ? beforeText : formatProjectSource({...before, archiveEntries: entries});
}
