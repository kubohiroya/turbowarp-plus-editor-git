export type CommitPushState = 'pushed' | 'unpushed' | 'unknown';
export interface CommitPublication {
    states: Record<string, CommitPushState>;
    refs: string[];
    checkedAt?: number;
    checkedBranch?: string;
}

/** Bound a read of remote ancestry; an incomplete negative result is never called unpushed. */
export const publicationWalkLimit = 1000;
export async function classifyCommitPublication(oids: readonly string[], tips: readonly string[],
    readParents: (oid: string) => Promise<readonly string[] | null>, limit = publicationWalkLimit) {
    const reached = new Set(tips), queue = [...reached];
    let cursor = 0, incomplete = false;
    while (cursor < queue.length && cursor < limit && oids.some(oid => !reached.has(oid))) {
        const parents = await readParents(queue[cursor++]);
        if (!parents) {incomplete = true; continue;}
        for (const parent of parents) if (!reached.has(parent)) {reached.add(parent); queue.push(parent);}
    }
    const complete = tips.length > 0 && cursor === queue.length && !incomplete;
    return Object.fromEntries(oids.map(oid => [oid, reached.has(oid) ? 'pushed' : complete ? 'unpushed' : 'unknown'])) as
        Record<string, CommitPushState>;
}
