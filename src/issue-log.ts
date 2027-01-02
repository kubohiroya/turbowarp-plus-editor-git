import type {GitProxySession} from '@kubohiroya/turbowarp-plus-editor-auth';
import {checkConnection, remoteUrl} from './smart-http.js';

/**
 * The Issues and Issue comments that keep the conversation of a chat room, through the connection's proxy (the
 * keybroker Worker or the Desktop loopback proxy), under `/v1/github/<owner>/<repo>/`. The proxy keeps the GitHub token
 * and decides what may be written: only with the grant for Issues, and only comments the chat itself made can be changed.
 * The shapes are those the chat package asks its host for.
 */

const proxyCodes = {
    400: ['BAD_REQUEST'],
    401: ['SESSION_REQUIRED', 'SESSION_EXPIRED', 'REAUTH_REQUIRED'],
    403: ['FORBIDDEN', 'ISSUES_PERMISSION_REQUIRED'],
    // A proxy without the route group answers 404 too, so an unnamed 404 means the route is unavailable.
    404: ['GITHUB_API_UNAVAILABLE', 'ISSUE_NOT_FOUND', 'ISSUE_COMMENT_NOT_FOUND'],
    409: ['ISSUE_WRITE_PENDING', 'ISSUE_WRITE_CONFLICT', 'ISSUES_DISABLED', 'REDIRECT_REJECTED'],
    411: ['LENGTH_REQUIRED'],
    413: ['PAYLOAD_TOO_LARGE'],
    422: ['ISSUE_WRITE_REJECTED'],
    429: ['RATE_LIMITED'],
    500: ['GITHUB_API_MISCONFIGURED'],
    502: ['UPSTREAM_FAILURE'],
    504: ['UPSTREAM_TIMEOUT']
} as const;

type ProxyCode = (typeof proxyCodes)[keyof typeof proxyCodes][number];
export type IssueLogErrorCode = ProxyCode | 'INVALID_REQUEST_ID' | 'SESSION_UNAVAILABLE' | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

export class IssueLogError extends Error {
    constructor(readonly code: IssueLogErrorCode, readonly options: {status?: number; requestId?: string; retryAfter?: number} = {}) {
        super(code);
        this.name = 'IssueLogError';
    }
    get retryAfter() {return this.options.retryAfter;}
}

export interface IssueLogComment {
    id: number;
    body: string;
    login: string;
    association: string;
    mine: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface IssueLogCommentPage {comments: IssueLogComment[]; more: boolean; etag?: string}
export interface IssueLogRepository {
    readonly id: number;
    /** `owner/name`. */
    readonly name: string;
    readonly private: boolean;
    readonly canWrite: boolean;
    listIssues(page: number): Promise<{issues: {number: number; title: string}[]; more: boolean}>;
    readIssue(number: number): Promise<{number: number; title: string; body: string; association: string}>;
    listComments(number: number, options: {page: number; since?: string; etag?: string}): Promise<IssueLogCommentPage | 'unchanged'>;
    /** `requestId` is 16 random bytes in base64url. The same one with the same text does not make a second one. */
    createIssue(draft: {title: string; body: string}, requestId: string): Promise<{number: number}>;
    addComment(number: number, body: string, requestId: string): Promise<{id: number; updatedAt: string}>;
    editComment(id: number, body: string): Promise<{updatedAt: string}>;
}
export interface IssueLogOptions {
    /** The GitHub remote of the project that is open, as its connection was made for it. */
    readonly remote: () => Promise<string | undefined>;
    /** The connection's session for `remote`; with `issues`, only one whose sign-in allowed writing Issues. */
    readonly getSession: (remote: string, write: boolean, review?: boolean, issues?: boolean) => Promise<GitProxySession | null>;
    readonly fetch?: typeof fetch;
    readonly now?: () => number;
}

const mib = 1024 * 1024;
const requestIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
const invalid = () => new IssueLogError('INVALID_RESPONSE');

/** The proxy takes a lowercase UUID v4. The same request always gets the same one. */
export function issueWriteId(requestId: string) {
    if (!/^[A-Za-z0-9_-]{21}[AQgw]$/u.test(requestId)) throw new IssueLogError('INVALID_REQUEST_ID');
    const bytes = Uint8Array.from(atob(requestId.replace(/-/gu, '+').replace(/_/gu, '/')), character => character.charCodeAt(0));
    bytes[6] = bytes[6] & 0x0f | 0x40;
    bytes[8] = bytes[8] & 0x3f | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

// Shape readers. Only the contracted fields are passed on.
function record(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid();
    return value as Record<string, unknown>;
}
function list(value: unknown): unknown[] {
    if (!Array.isArray(value)) throw invalid();
    return value;
}
function text(value: unknown): string {
    if (typeof value !== 'string') throw invalid();
    return value;
}
function flag(value: unknown): boolean {
    if (typeof value !== 'boolean') throw invalid();
    return value;
}
function id(value: unknown): number {
    if (!Number.isSafeInteger(value) || Number(value) < 1) throw invalid();
    return Number(value);
}
function readComment(value: unknown): IssueLogComment {
    const comment = record(value);
    return {id: id(comment.id), body: text(comment.body), login: text(comment.login), association: text(comment.association),
        mine: flag(comment.mine), createdAt: text(comment.createdAt), updatedAt: text(comment.updatedAt)};
}

async function readJson(response: Response, limit: number): Promise<unknown> {
    if (response.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' || !response.body) throw invalid();
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', {fatal: true});
    let read = '', size = 0;
    try {
        for (;;) {
            const {done, value} = await reader.read();
            if (done) return JSON.parse(read + decoder.decode());
            size += value.byteLength;
            if (size > limit) throw invalid();
            read += decoder.decode(value, {stream: true});
        }
    } catch {
        throw invalid();
    } finally {
        void reader.cancel().catch(() => {});
    }
}

/** Codes with which the proxy says that this person has no way to the repository's Issues, now or with this sign-in. */
const shut: readonly IssueLogErrorCode[] = ['SESSION_REQUIRED', 'SESSION_EXPIRED', 'REAUTH_REQUIRED', 'FORBIDDEN',
    'ISSUES_PERMISSION_REQUIRED', 'GITHUB_API_UNAVAILABLE'];

export function createIssueLogHost({remote, getSession, fetch: send = (...args) => fetch(...args), now = Date.now}: IssueLogOptions) {
    /** The remotes as the connections know them, by lowercase `owner/name`. */
    const remotes = new Map<string, string>();
    /** GitHub asks to be left alone until then. */
    let quietUntil = 0;

    async function session(target: string, issues: boolean) {
        let value: GitProxySession | null;
        try {
            value = await getSession(target, false, false, issues);
        } catch {
            throw new IssueLogError('SESSION_UNAVAILABLE');
        }
        if (!value) throw new IssueLogError('SESSION_REQUIRED');
        if (!Number.isFinite(value.expiresAt) || value.expiresAt <= now()) throw new IssueLogError('SESSION_EXPIRED');
        try {
            checkConnection(value.connection);
        } catch {
            throw new IssueLogError('SESSION_UNAVAILABLE');
        }
        if (typeof value.bearer !== 'string' || !/^[A-Za-z0-9._~+\/-]+=*$/u.test(value.bearer))
            throw new IssueLogError('SESSION_UNAVAILABLE');
        return value;
    }

    async function refusal(response: Response) {
        const allowed: readonly ProxyCode[] | undefined = proxyCodes[response.status as keyof typeof proxyCodes];
        let code: IssueLogErrorCode = allowed?.[0] ?? 'UPSTREAM_FAILURE';
        let requestId: string | undefined, retryAfter: number | undefined;
        try {
            const said = record(await readJson(response, 4096));
            if (allowed?.includes(said.code as ProxyCode)) code = said.code as ProxyCode;
            if (typeof said.requestId === 'string' && requestIdPattern.test(said.requestId)) requestId = said.requestId;
            if (Number.isSafeInteger(said.retryAfter) && Number(said.retryAfter) >= 0) retryAfter = Number(said.retryAfter);
        } catch {
            // An untrusted error body never becomes part of a client error.
        }
        // At most the hour in which GitHub counts.
        if (code === 'RATE_LIMITED') quietUntil = now() + Math.min(retryAfter ?? 60, 3600) * 1000;
        return new IssueLogError(code, {status: response.status, requestId, retryAfter});
    }

    async function call(target: string, route: string, {method = 'GET', issues = method !== 'GET', body, writeId, etag, limit = mib}: {
        method?: 'GET' | 'POST' | 'PATCH'; issues?: boolean; body?: unknown; writeId?: string; etag?: string; limit?: number;
    } = {}): Promise<unknown> {
        const wait = quietUntil - now();
        if (wait > 0) throw new IssueLogError('RATE_LIMITED', {retryAfter: Math.ceil(wait / 1000)});
        const current = await session(target, issues);
        const headers: Record<string, string> = {Authorization: 'Bearer ' + current.bearer, Accept: 'application/json'};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (writeId !== undefined) headers['Issue-Write-Id'] = writeId;
        if (etag !== undefined) headers['If-None-Match'] = etag;
        const path = '/v1/github' + remoteUrl(target).slice('https://github.com'.length).replace(/\.git$/u, '');
        let response: Response;
        try {
            response = await send(current.connection.proxyOrigin + path + route, {
                method, headers, body: body === undefined ? undefined : JSON.stringify(body),
                credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer'
            });
        } catch {
            throw new IssueLogError('NETWORK_ERROR');
        }
        if (response.status === 304 && etag !== undefined) return 'unchanged';
        if (response.status !== 200) throw await refusal(response);
        return readJson(response, limit);
    }

    async function read(target: string): Promise<IssueLogRepository> {
        // The proxy tells whether the person may push. Whether the sign-in allowed writing Issues is known here.
        let granted = true;
        const found = record(await call(target, '/repository', {issues: true}).catch(error => {
            if (!(error instanceof IssueLogError) || error.code !== 'SESSION_REQUIRED' || error.options.status !== undefined) throw error;
            granted = false;
            return call(target, '/repository');
        }));
        const name = text(found.name);
        remotes.set(name.toLowerCase(), target);
        return {
            id: id(found.id), name, private: flag(found.private), canWrite: flag(found.canWrite) && granted,
            async listIssues(page) {
                const answer = record(await call(target, '/issues?page=' + page, {limit: mib}));
                return {more: flag(answer.more), issues: list(answer.issues).map(value => {
                    const issue = record(value);
                    return {number: id(issue.number), title: text(issue.title)};
                })};
            },
            async readIssue(number) {
                const issue = record(await call(target, '/issues/' + number));
                return {number: id(issue.number), title: text(issue.title), body: text(issue.body), association: text(issue.association)};
            },
            async listComments(number, {page, since, etag}) {
                const query = '?page=' + page + (since === undefined ? '' : '&since=' + encodeURIComponent(since));
                const answer = await call(target, `/issues/${number}/comments${query}`, {etag, limit: 16 * mib});
                if (answer === 'unchanged') return answer;
                const found = record(answer);
                return {comments: list(found.comments).map(readComment), more: flag(found.more),
                    ...found.etag !== undefined && {etag: text(found.etag)}};
            },
            async createIssue({title, body}, requestId) {
                const made = record(await call(target, '/issues', {method: 'POST', body: {title, body}, writeId: issueWriteId(requestId)}));
                return {number: id(made.number)};
            },
            async addComment(number, body, requestId) {
                const made = record(await call(target, `/issues/${number}/comments`,
                    {method: 'POST', body: {body}, writeId: issueWriteId(requestId)}));
                return {id: id(made.id), updatedAt: text(made.updatedAt)};
            },
            async editComment(comment, body) {
                return {updatedAt: text(record(await call(target, '/issues/comments/' + comment, {method: 'PATCH', body: {body}})).updatedAt)};
            }
        };
    }

    /** The first of these remotes that a connection was made for and that lets this person in. */
    async function find(targets: readonly string[]): Promise<IssueLogRepository | undefined> {
        for (const target of targets) {
            try {
                return await read(target);
            } catch (error) {
                if (!(error instanceof IssueLogError) || !shut.includes(error.code)) throw error;
            }
        }
        return undefined;
    }
    const isRemote = (value: string) => {
        try {return !!remoteUrl(value);} catch {return false;}
    };

    return {
        /** The repository of the open project; `undefined` without one, or when nobody is signed in for it. */
        async current() {
            const target = await remote();
            return target !== undefined && isRemote(target) ? find([target]) : undefined;
        },
        /** As it is at the moment, by `owner/name`; `undefined` when this person cannot see it. */
        async open(name: string) {
            const known = remotes.get(name.toLowerCase()), url = 'https://github.com/' + name;
            if (!isRemote(url)) return undefined;
            // A connection belongs to the remote as the project writes it, with or without `.git`.
            const configured = known === undefined ? await remote() : undefined;
            const same = configured !== undefined && isRemote(configured) && remoteUrl(configured).toLowerCase() === remoteUrl(url).toLowerCase();
            return find([...new Set([...known !== undefined ? [known] : [], ...same ? [configured!] : [], remoteUrl(url), url])]);
        }
    };
}
