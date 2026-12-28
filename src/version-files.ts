/** The project files at the root of an sb3-toolchain v1 project folder. */
export const projectSourceFiles = ['project.source.json', 'sb3-source.json', 'embedded-extensions.json'] as const;
/**
 * The directory of actor state documents (`@kubohiroya/turbowarp-plus-editor-actor-state`). `project.source.json`
 * refers to the directory as a whole, so each file in it is part of the project.
 */
export const actorStateDirectory = 'actor-states';
/** The directories whose files belong to the project, in the same form. */
export const projectDirectories = ['assets', 'extensions', actorStateDirectory] as const;

/*
 * The rules below follow sb3-toolchain's `actor-states.ts`. Its browser entry also brings the extension loader and
 * the archive reader, so they are repeated here; `test/version-files.test.js` checks them against sb3-toolchain.
 */
const actorStateName = /^(?![.\s])[^/\\:*?"<>|\u0000-\u001f]{1,100}(?<!\s)\.yml$/u;
const actorStateReference = `directory:${actorStateDirectory}`;

/** Whether a path, relative to the project folder, is an actor state document. */
export const isActorStatePath = (path: string) => path.startsWith(actorStateDirectory + '/') &&
    actorStateName.test(path.slice(actorStateDirectory.length + 1));

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Puts the actor state documents back into the project's extension storage, as an SB3 holds them. */
export function embedActorStates(project: unknown, files: ReadonlyMap<string, Uint8Array>) {
    const storage = isRecord(project) && isRecord(project.extensionStorage) ? project.extensionStorage.twplusactorstate : undefined;
    if (!isRecord(storage) || storage.files !== actorStateReference) return;
    const decoder = new TextDecoder('utf-8', {fatal: true});
    storage.files = Object.fromEntries([...files.keys()].filter(isActorStatePath).sort()
        .map(path => [path, decoder.decode(files.get(path))]));
}
