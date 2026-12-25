import React from 'react';
import {render} from 'react-dom';
import {PullRequestReviewPanel} from '../src/pull-request-panel.tsx';
import gitStyle from '../dist/style.css';
import windowsStyle from '@kubohiroya/turbowarp-plus-editor-windows/styles.css';

// The host loads the shared dialog frame's stylesheet beside the panel's.
const style = windowsStyle + gitStyle;

globalThis.mountMergeScreen = ({locale = 'ja', layout = 'merge'} = {}) => {
    document.head.append(Object.assign(document.createElement('style'), {textContent: style}));
    const base = 'a'.repeat(40), heads = {7: 'b'.repeat(40), 8: 'd'.repeat(40), 9: 'e'.repeat(40)};
    const digest = 'c'.repeat(64), mergeOid = '1'.repeat(40), laterOid = '2'.repeat(40);
    const patch = '@@ -1 +1 @@\n-{"steps":20}\n+{"steps":30}\n';
    const state = {connected: true, write: true, checks: 'passed', review: 'approved', mergeable: 'ready',
        mismatch: false, unavailable: false, response: 'merged', error: false, closed: false, draft: false, diffDigest: digest,
        downstackOpen: false, localBranch: 'main', localHead: base, dirty: false, mergeOid: true};
    globalThis.mergeFixture = {state, requests: [], mergeCalls: [], reloads: 0};
    const metadata = number => ({number, title: number === 7 ? '歩数を30歩に変更' : number === 8 ? 'チェックが失敗している変更' : '取り込み済みの変更',
        body_text: '動作確認後に取り込みます。', user: {login: 'fixture'}, changed_files: 1,
        state: number === 9 || state.closed ? 'closed' : 'open', draft: state.draft,
        merged_at: number === 9 ? '2026-11-29T08:00:00Z' : null, merge_commit_sha: state.mergeOid ? mergeOid : null, mergeable: true, mergeable_state: 'clean',
        base: {sha: base, ref: 'main', repo: {full_name: 'fixture/work'}},
        head: {sha: heads[number], ref: 'feature-' + number, repo: {full_name: 'fixture/work'}}});
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        const target = new URL(url);
        if (target.origin !== 'https://api.github.com') return nativeFetch(url, init);
        mergeFixture.requests.push(target.pathname + target.search);
        const route = target.pathname.replace('/repos/fixture/work', '');
        if (route === '/pulls') return Response.json([7, 8, 9].map(metadata));
        const match = route.match(/^\/pulls\/(7|8|9)(\/files)?$/);
        if (match) return Response.json(match[2] ? [{filename: 'project.source.json', sha: heads[match[1]], status: 'modified',
            additions: 1, deletions: 1, patch}] : metadata(Number(match[1])));
        if (route.startsWith('/compare/')) return Response.json({merge_base_commit: {sha: base}});
        if (route.endsWith('/check-runs')) return Response.json({total_count: 1, check_runs: [{id: 1, name: 'CI', status: 'completed', conclusion: 'success'}]});
        if (route.startsWith('/contents/')) return new Response('{"steps":20}\n');
        return Response.json({}, {status: 404});
    };
    const repository = {
        readOrigin: async () => 'https://github.com/fixture/work.git',
        async readLocalMergeRelation(oid, local) {
            if (oid !== mergeOid) return 'unknown';
            if (local.head === mergeOid) return 'exact';
            return local.head === laterOid ? 'included' : 'missing';
        },
        fetchPullRequest: async (number, _session, guard) => {guard();return {head: heads[number], branches: ['main'], defaultBranch: 'main'};},
        readPullRequest: async head => ({head, base: {sha: base, ref: 'main'}, files: [{path: 'project.source.json', patch}]}),
        pullRequestCommits: async head => ({commits: [{oid: head, message: '歩数の変更', fullMessage: '歩数の変更\n\n変更前20歩、変更後30歩。',
            author: 'Fixture', timestamp: 1_800_000_000, parents: [base]}], limited: false})
    };
    const connection = {getSession: async () => null, connected: () => state.connected,
        reviewGranted: () => false, writeGranted: () => state.write,
        requestReview: remote => {mergeFixture.reviewRequests.push(remote);}};
    mergeFixture.reviewRequests = [];
    const observation = number => ({number, repositoryId: 1, headRepositoryId: 1, head: 'feature-' + number, base: 'main',
        headOid: state.mismatch ? 'f'.repeat(40) : heads[number], baseOid: base,
        state: number === 9 ? 'merged' : state.closed ? 'closed' : 'open',
        checks: number === 8 ? 'failed' : state.checks, review: state.review, mergeable: state.mergeable,
        diffDigest: state.diffDigest, downstackOpen: state.downstackOpen});
    const publication = {
        async mergeStatus(_remote, number) {if (state.unavailable) throw new Error('Unavailable');return observation(number);},
        async pullRequestChecks(_remote, number) {return {head: heads[number], base, checks: number === 8 ? 'failed' : state.checks};},
        async mergePullRequest(remote, expected) {
            mergeFixture.mergeCalls.push({remote, expected});
            if (state.error) throw new Error('Unknown result');
            return {state: state.response};
        }
    };
    const host = document.createElement('div');
    host.className = 'twgit-panel twgit-panel-tab';host.setAttribute('role', 'region');host.setAttribute('aria-label', 'Merge fixture');
    host.style.cssText = 'position:absolute;inset:20px;width:auto;height:auto;container-type:inline-size;--twgit-border:GrayText;--twgit-accent:#5746bd';
    document.body.replaceChildren(host);
    const draw = () => render(React.createElement(PullRequestReviewPanel, {
        repository, connection, publication, locale, layout,
        handoff: {local: {branch: state.localBranch, head: state.localHead}, dirty: state.dirty, busy: false,
            reload: () => {mergeFixture.reloads++;}}
    }), host);
    globalThis.configureMergeScreen = patch => {Object.assign(state, patch);draw();};
    draw();
};
