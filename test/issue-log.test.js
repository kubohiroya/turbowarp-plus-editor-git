import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createIssueLogHost, issueWriteId} from '@kubohiroya/turbowarp-plus-editor-git/issue-log';

const proxyOrigin = 'http://127.0.0.1:4567';
const bearer = 'r'.repeat(43);
const remote = 'https://github.com/Fixture/work';
const at = '2027-01-02T03:04:05Z';
const requestId = 'AAECAwQFBgcICQoLDA0ODw';
const json = (status, value) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json'}});
const repository = {id: 42, name: 'Fixture/work', private: true, canWrite: true};
const comment = {id: 9, body: 'hello', login: 'sora', association: 'OWNER', mine: true, createdAt: at, updatedAt: at};

/** `connections` maps the remotes a connection was made for to whether its sign-in allowed writing Issues. */
function setup(respond, {connections = {[remote]: true}, current = remote, clock = {at: Date.now()}} = {}) {
    const requests = [], sessions = [];
    const project = {remote: current};
    const host = createIssueLogHost({remote: async () => project.remote ?? undefined, now: () => clock.at,
        getSession: async (target, write, review, issues) => {
            sessions.push([target, write, review, issues]);
            return target in connections && (!issues || connections[target]) ?
                {connection: {mode: 'desktop', proxyOrigin}, account: {login: 'sora'}, bearer, expiresAt: clock.at + 60_000} : null;
        },
        fetch: async (url, init) => {
            requests.push({route: `${init.method} ${url.slice(proxyOrigin.length)}`, init});
            return url.endsWith('/repository') && init.method === 'GET' ? respond.repository?.() ?? json(200, repository) : respond(url, init);
        }});
    return {host, requests, sessions, project, clock};
}
const refuse = (status, code, more) => json(status, {code, ...more});

test('a request id always becomes the same UUID v4', () => {
    assert.equal(issueWriteId(requestId), '00010203-0405-4607-8809-0a0b0c0d0e0f');
    assert.equal(issueWriteId('_____________________w'), 'ffffffff-ffff-4fff-bfff-ffffffffffff');
    for (const bad of ['', requestId.slice(1), requestId + 'A', 'AAECAwQFBgcICQoLDA0OD+'])
        assert.throws(() => issueWriteId(bad), {code: 'INVALID_REQUEST_ID'}, bad);
});

test('the open repository is read with the session made for it', async () => {
    const {host, requests} = setup(() => assert.fail());
    const found = await host.current();
    assert.deepEqual({id: found.id, name: found.name, private: found.private, canWrite: found.canWrite}, repository);
    const [{route, init}] = requests;
    assert.equal(route, 'GET /v1/github/Fixture/work/repository');
    assert.deepEqual(init.headers, {Authorization: 'Bearer ' + bearer, Accept: 'application/json'});
    assert.deepEqual([init.credentials, init.redirect, init.cache, init.referrerPolicy], ['omit', 'error', 'no-store', 'no-referrer']);
});

test('without the grant for Issues the repository can be read but not written', async () => {
    const {host, requests} = setup(() => json(200, {issues: [{number: 3, title: 'Talk'}], more: false}), {connections: {[remote]: false}});
    const found = await host.current();
    assert.equal(found.canWrite, false);
    assert.deepEqual(await found.listIssues(1), {issues: [{number: 3, title: 'Talk'}], more: false});
    const before = requests.length;
    await assert.rejects(found.addComment(3, 'x', requestId), {code: 'SESSION_REQUIRED'});
    assert.equal(requests.length, before);
});

test('nobody signed in, no GitHub project, or a proxy that lets nobody in gives no repository', async () => {
    assert.equal(await setup(() => {}, {connections: {}}).host.current(), undefined);
    assert.equal(await setup(() => {}, {current: null}).host.current(), undefined);
    assert.equal(await setup(() => {}, {current: 'https://example.com/a/b'}).host.current(), undefined);
    for (const [status, code] of [[401, 'SESSION_EXPIRED'], [403, 'FORBIDDEN'], [403, 'ISSUES_PERMISSION_REQUIRED'], [404, 'GITHUB_API_UNAVAILABLE']]) {
        const respond = Object.assign(() => {}, {repository: () => refuse(status, code)});
        assert.equal(await setup(respond).host.current(), undefined, code);
    }
    // A passing trouble is not the same as having no access.
    const respond = Object.assign(() => {}, {repository: () => refuse(502, 'UPSTREAM_FAILURE')});
    await assert.rejects(setup(respond).host.open('Fixture/work'), {code: 'UPSTREAM_FAILURE'});
});

test('a repository stays reachable by name after another project was opened', async () => {
    const {host, project, sessions} = setup(() => {});
    await host.current();
    project.remote = 'https://github.com/other/project.git';
    assert.equal((await host.open('fixture/WORK')).id, 42);
    assert.equal(sessions.at(-1)[0], remote);
    // Not seen before: with and without `.git`.
    const fresh = setup(() => {}, {connections: {'https://github.com/a/b.git': true}, current: null});
    assert.equal((await fresh.host.open('a/b')).id, 42);
    assert.equal(await fresh.host.open('a/c'), undefined);
    assert.equal(await fresh.host.open('../c'), undefined);
});

test('comments are read in pages, and not again while they are unchanged', async () => {
    const answers = [json(200, {comments: [{...comment, extra: 'left out'}], more: true, etag: 'W/"a"'}), new Response(null, {status: 304}),
        json(200, {comments: [{...comment, id: 0}], more: false})];
    const {host, requests} = setup(() => answers.shift());
    const found = await host.current();
    assert.deepEqual(await found.listComments(3, {page: 1}), {comments: [comment], more: true, etag: 'W/"a"'});
    assert.equal(await found.listComments(3, {page: 1, since: at, etag: 'W/"a"'}), 'unchanged');
    assert.equal(requests.at(-1).route, 'GET /v1/github/Fixture/work/issues/3/comments?page=1&since=2027-01-02T03%3A04%3A05Z');
    assert.equal(requests.at(-1).init.headers['If-None-Match'], 'W/"a"');
    await assert.rejects(found.listComments(3, {page: 1}), {code: 'INVALID_RESPONSE'});
});

test('writes carry the id, and an edit only the words', async () => {
    const answers = [json(200, {number: 7}), json(200, {id: 9, updatedAt: at}), json(200, {updatedAt: at}),
        json(200, {number: 7, title: 'T', body: 'B', association: 'OWNER'})];
    const {host, requests, sessions} = setup(() => answers.shift());
    const found = await host.current();
    assert.deepEqual(await found.createIssue({title: 'T', body: 'B'}, requestId), {number: 7});
    assert.deepEqual(sessions.at(-1), [remote, false, false, true]);
    assert.deepEqual(await found.addComment(7, 'x', requestId), {id: 9, updatedAt: at});
    assert.deepEqual(await found.editComment(9, 'y'), {updatedAt: at});
    assert.deepEqual(await found.readIssue(7), {number: 7, title: 'T', body: 'B', association: 'OWNER'});
    const path = '/v1/github/Fixture/work';
    assert.deepEqual(requests.slice(1).map(({route, init}) => [route, init.body, init.headers['Issue-Write-Id']]), [
        [`POST ${path}/issues`, '{"title":"T","body":"B"}', issueWriteId(requestId)],
        [`POST ${path}/issues/7/comments`, '{"body":"x"}', issueWriteId(requestId)],
        [`PATCH ${path}/issues/comments/9`, '{"body":"y"}', undefined],
        [`GET ${path}/issues/7`, undefined, undefined]
    ]);
});

test('a refusal is told by its code alone, and GitHub is left alone as long as it asks', async () => {
    const answers = [refuse(409, 'ISSUE_WRITE_PENDING', {message: 'secret upstream text'}), refuse(422, 'FORBIDDEN'),
        new Response('<p>', {status: 418}), refuse(429, 'RATE_LIMITED', {retryAfter: 90}), json(200, {updatedAt: at})];
    const {host, requests, clock} = setup(() => answers.shift());
    const found = await host.current(), edit = () => found.editComment(9, 'y');
    await assert.rejects(edit(), error => error.code === 'ISSUE_WRITE_PENDING' && !JSON.stringify(error).includes('secret'));
    await assert.rejects(edit(), {code: 'ISSUE_WRITE_REJECTED'});
    await assert.rejects(edit(), {code: 'UPSTREAM_FAILURE'});
    await assert.rejects(edit(), {code: 'RATE_LIMITED', retryAfter: 90});
    const before = requests.length;
    clock.at += 89_000;
    await assert.rejects(host.open('Fixture/work'), {code: 'RATE_LIMITED', retryAfter: 1});
    assert.equal(requests.length, before);
    clock.at += 1000;
    assert.deepEqual(await edit(), {updatedAt: at});
});
