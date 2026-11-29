import {GitPanelError, openRepository, upstreamWalkLimit} from './repository.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';

/** Describes a stored folder using local refs only. Never exposes credentials from an origin URL. */
export async function readBrowserRepositoryInfo(root: FileSystemDirectoryHandle) {
    try {
        const repository = await openRepository(root);
        const {origin, branch, trackingBranch, upstream, checkedAt} = await repository.readSummary();
        let safeOrigin = origin;
        const parsed = origin && URL.parse(origin);
        if (parsed && parsed.protocol === 'https:' && parsed.hostname === 'github.com') {
            parsed.username = ''; parsed.password = ''; parsed.search = ''; parsed.hash = '';
            safeOrigin = parsed.href;
        }
        const github = gitHubRepositoryFromOrigin(safeOrigin);
        return {
            name: github?.split('/')[1],
            url: github ? `https://github.com/${github}` : undefined,
            branch, upstream: trackingBranch,
            ahead: upstream.state === 'unknown' ? undefined : upstream.ahead,
            behind: upstream.state === 'unknown' ? undefined : upstream.behind,
            countsLimited: upstream.ahead >= upstreamWalkLimit || upstream.behind >= upstreamWalkLimit,
            ...(checkedAt === undefined ? {} : {checkedAt})
        };
    } catch (error) {
        if (error instanceof GitPanelError && error.code === 'invalid') return null;
        throw error;
    }
}
