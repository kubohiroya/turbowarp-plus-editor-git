import React, {useEffect, useRef, useState} from 'react';
import {GitPanelError} from './filesystem.js';
import {signInLabel} from './connection-settings.js';
import {CommitInspection} from './github-send-panel.js';
import {ensurePublicationBase, inspectPublicationRepository} from './publish-ref.js';
import type {PublicationRepository} from './publish-ref.js';
import type {PreparedPublication, PullRequestPublication} from './publication-ui-port.js';
import type {GetRemoteSession} from './remote-operations.js';
import type {Repository, Snapshot} from './repository.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';
import {remoteUrl} from './smart-http.js';

const en = {
    source: 'Working branch', sourceDetails: 'About the source branch', actualSource: 'PR source branch', base: 'Base branch', commits: 'Commits in this PR',
    inspect: 'Commit log and diff', form: 'PR destination and details', title: 'PR title', description: 'PR description', submit: 'Create PR',
    scope: 'Every commit on the working branch that the selected base does not contain. Selecting a row only changes the preview.',
    loading: 'Reading branches and commits…', prepare: 'Review PR details', pending: 'Creating the PR…', refresh: 'Refresh branches',
    edit: 'Edit PR details', noCommits: 'There are no additional commits for the selected base.',
    unavailable: 'Connect to GitHub with write access to create a PR.', unsupported: 'This connection does not support creating PRs.',
    failed: 'Could not prepare or create the PR. Check the connection and refresh the branches.',
    changed: 'The branch changed. Refresh the branches before creating the PR.', retry: 'Check creation status',
    canceled: 'PR creation was canceled.', approve: 'Continue to GitHub to approve', ready: 'Review the source branch and create the PR.',
    created: 'Open PR #{number} on GitHub', unsent: 'Send this working branch to GitHub before creating the PR.',
    send: 'Go to Send to GitHub', dedicated: 'A dedicated PR branch will carry the exact working-branch history. Its name is shown before creation.',
    incomplete: 'The comparison is incomplete, so the complete PR scope cannot be confirmed.', comparison: 'Comparison',
    outside: 'This commit is outside the current PR scope. You are only inspecting its history.'
};
const ja: typeof en = {
    source: '作業ブランチ', sourceDetails: '送信元の詳細', actualSource: 'PRの送信元ブランチ', base: '取り込み先ブランチ', commits: 'PRの対象コミット',
    inspect: 'コミットのログ・差分', form: 'PRの送信先と内容', title: 'PRのタイトル', description: 'PRの説明', submit: 'PRを作成',
    scope: '作業ブランチの履歴のうち、選んだ取り込み先に含まれないコミット全体です。一覧の選択は確認対象だけを切り替えます。',
    loading: 'ブランチとコミットを読み込み中…', prepare: 'PRの内容を確認', pending: 'PRを作成中…', refresh: 'ブランチを再取得',
    edit: 'PRの内容を編集', noCommits: '選んだ取り込み先に追加するコミットはありません。',
    unavailable: 'PRを作成するには、書き込みを許可してGitHubに接続してください。', unsupported: 'このGitHub接続ではPRを作成できません。',
    failed: 'PRの準備または作成に失敗しました。接続を確認し、ブランチを再取得してください。',
    changed: 'ブランチが変更されました。作成前にブランチを再取得してください。', retry: '作成状況を確認',
    canceled: 'PRの作成を取り消しました。', approve: 'GitHubで内容を承認', ready: '送信元のブランチと内容を確認し、PRを作成します。',
    created: 'GitHubでPR #{number}を開く', unsent: 'PRを作成する前に、この作業ブランチをGitHubへ送ってください。',
    send: 'GitHubへ送る画面へ', dedicated: '作業ブランチと同じ履歴のPR専用ブランチを使います。作成前に実際の送信元名を表示します。',
    incomplete: '履歴の比較が不完全なため、PRの対象全体を確認できません。', comparison: '比較対象',
    outside: 'このコミットは現在のPR対象に含まれません。履歴の確認だけを行っています。'
};
export interface PullRequestDraft {base: string; title: string; body: string}

export function PullRequestCreation({repository, snapshot, branch: working, locale, publication, getSession, connected,
    isCurrent, selected, onSelect, onSend, onSignIn, renderBlock, draft, onDraftChange, canWrite = true}: {
    repository: Repository; snapshot: Snapshot; branch?: string; locale: string; publication?: PullRequestPublication;
    getSession?: GetRemoteSession; connected: boolean; isCurrent(): boolean; selected: string | null; onSelect(oid: string): void;
    onSend?(): void;
    /** Asks to sign in while there is no connection. The branches are read as soon as there is one. */
    onSignIn?(): void;
    renderBlock?: ProjectBlockRenderer; draft?: PullRequestDraft; onDraftChange?(value: PullRequestDraft): void;
    canWrite?: boolean;
}) {
    const labels = locale.startsWith('ja') ? ja : en, head = snapshot.head;
    const [localDraft, setLocalDraft] = useState<PullRequestDraft>({base: '', title: '', body: ''});
    const value = draft ?? localDraft;
    const latestDraft = useRef(value); latestDraft.current = value;
    const updateDraft = (patch: Partial<PullRequestDraft>) => {
        const next = {...latestDraft.current, ...patch}; latestDraft.current = next;
        if (onDraftChange) onDraftChange(next); else setLocalDraft(next);
    };
    const [target, setTarget] = useState<PublicationRepository>();
    const [comparison, setComparison] = useState<Awaited<ReturnType<Repository['readPullRequestComparison']>>>();
    const [prepared, setPrepared] = useState<PreparedPublication>();
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string>();
    const [, update] = useState(0);
    const mounted = useRef(true), refreshTicket = useRef(0), selection = useRef(selected); selection.current = selected;
    const current = () => mounted.current && isCurrent();
    const guard = () => {if (!current()) throw new GitPanelError('changed');};
    useEffect(() => {mounted.current = true; return () => {mounted.current = false; refreshTicket.current++;};}, []);
    const status = prepared?.progress();
    useEffect(() => prepared?.subscribe(() => update(value => value + 1)), [prepared]);
    const inspect = () => inspectPublicationRepository({root: repository.root, getSession: getSession!, guard, write: false});
    const refresh = async () => {
        const turn = ++refreshTicket.current;
        setTarget(undefined); setComparison(undefined); setPrepared(undefined); setError(undefined);
        if (!connected || !publication || !getSession) return;
        try {
            const next = await inspect();
            if (!current() || refreshTicket.current !== turn) return;
            const previous = latestDraft.current.base;
            updateDraft({base: next.branches.some(branch => branch.name === previous) ? previous : next.defaultBranch ?? next.branches[0]?.name ?? ''});
            setTarget(next);
        } catch {if (current() && refreshTicket.current === turn) setError(labels.unavailable);}
    };
    useEffect(() => {void refresh();}, [repository, snapshot, working, connected, publication, getSession]);
    useEffect(() => {
        const base = target?.branches.find(branch => branch.name === value.base);
        setComparison(undefined); setPrepared(undefined);
        if (!base || !head || !getSession) return;
        let active = true;
        setError(undefined);
        void (async () => {
            try {
                await ensurePublicationBase(repository.root, base, getSession, () => {guard(); if (!active) throw new GitPanelError('changed');});
                const result = await repository.readPullRequestComparison(base.oid);
                if (!active || !current()) return;
                if (result.head !== head || result.branch !== working) throw new GitPanelError('changed');
                setComparison(result);
                if (!result.commits.some(commit => commit.oid === selection.current) && result.commits[0]) onSelect(result.commits[0].oid);
            } catch (failure) {
                if (active && current()) setError(failure instanceof GitPanelError && failure.code === 'changed' ? labels.changed : labels.failed);
            }
        })();
        return () => {active = false;};
    }, [repository, head, working, target, value.base, getSession, locale]);
    const published = !!working && !!head && target?.branches.some(branch => branch.name === working && branch.oid === head);
    const comparisonCurrent = comparison?.head === head && comparison?.base === target?.branches.find(branch => branch.name === value.base)?.oid;
    const canPrepare = connected && canWrite && published && comparisonCurrent && comparison?.complete && !!comparison.commits.length && !!value.title.trim();
    const prepare = async () => {
        if (!canPrepare || !target || !publication || !head || submitting) return;
        setSubmitting(true); setError(undefined);
        try {
            guard();
            const fresh = await inspect();
            const base = target.branches.find(branch => branch.name === value.base)!;
            if (fresh.remote !== target.remote || fresh.branches.find(branch => branch.name === value.base)?.oid !== base.oid ||
                fresh.branches.find(branch => branch.name === working)?.oid !== head) throw new GitPanelError('changed');
            const next = await publication.prepare({root: repository.root, guard,
                commit: {id: crypto.randomUUID(), message: value.title, commitOid: head}});
            guard();
            if (next.remote !== target.remote || next.branches.find(branch => branch.name === value.base)?.oid !== base.oid ||
                next.branches.find(branch => branch.name === working)?.oid !== head)
                throw new GitPanelError('changed');
            if (!next.capabilities.includes('pulls-write')) throw new Error('UNAVAILABLE');
            setPrepared(next);
        } catch (failure) {if (current()) setError(failure instanceof GitPanelError && failure.code === 'changed' ? labels.changed : labels.failed);}
        finally {if (current()) setSubmitting(false);}
    };
    const submit = async () => {
        if (!prepared || submitting) return;
        setSubmitting(true); setError(undefined);
        try {
            guard();
            const accepted = status?.approvalIntent && prepared.approvePending ? await prepared.approvePending(current) :
                await prepared.submit({base: value.base, title: value.title.trim(), body: value.body.trim(), goal: 'pr'}, current);
            if (!accepted && current()) setError(labels.canceled);
        } catch {if (current()) setError(labels.failed);}
        finally {if (current()) setSubmitting(false);}
    };
    const job = status?.job, created = job?.status === 'done' && job.pullNumber;
    const href = created && target ? remoteUrl(target.remote).replace(/\.git$/u, '') + '/pull/' + created : undefined;
    const busy = submitting || !!status?.running;
    return <section className="twgit-pr-create twgit-pr-layout" aria-label={labels.commits}>
        <aside className="twgit-pr-commits" aria-label={labels.commits}>
            <h3>{labels.commits}</h3>
            <p className="twgit-scope-note">{labels.scope}</p>
            {!target && connected && publication && getSession && !error && <p role="status">{labels.loading}</p>}
            {target && !comparison && !error && <p role="status">{labels.loading}</p>}
            {comparison && !comparison.complete && <p>{labels.incomplete}</p>}
            {comparison?.complete && !comparison.commits.length && <p>{labels.noCommits}</p>}
            <ul>{comparison?.commits.map(commit => <li key={commit.oid}>
                <button type="button" className="twgit-pr-commit" aria-pressed={selected === commit.oid} onClick={() => onSelect(commit.oid)}>
                    <strong>{commit.message}</strong><code>{commit.oid.slice(0, 8)}</code>
                    <span>{new Date(commit.timestamp * 1000).toLocaleString(locale)}</span>
                </button>
            </li>)}</ul>
        </aside>
        <main className="twgit-pr-inspection" aria-label={labels.inspect}>
            {selected && comparison?.complete && !comparison.commits.some(commit => commit.oid === selected) && <p>{labels.outside}</p>}
            <CommitInspection repository={repository} snapshot={snapshot} oid={selected} locale={locale} busy={busy} renderBlock={renderBlock}/>
        </main>
        <aside className="twgit-pr-form" aria-label={labels.form}>
            <h3>{labels.form}</h3>
            {!publication || !getSession ? <p>{labels.unsupported}</p> : !connected || !canWrite ? <p>{labels.unavailable}</p> : null}
            {error && <p className="twgit-error" role="alert">{error}</p>}
            <form onSubmit={event => {event.preventDefault(); void (prepared ? submit() : prepare());}}>
                <label>{labels.base}<select aria-label={labels.base} value={value.base} disabled={busy || !!prepared || !target}
                    onChange={event => updateDraft({base: event.currentTarget.value})}>
                    {target?.branches.map(branch => <option key={branch.name}>{branch.name}</option>)}
                </select></label>
                <p className="twgit-scope-flow" aria-label={labels.comparison}><code>{prepared?.head ?? working ?? 'HEAD'}</code>{' → '}<code>{value.base || '—'}</code></p>
                <label>{labels.title}<input aria-label={labels.title} required maxLength={256} value={value.title} disabled={busy || !!prepared}
                    onChange={event => updateDraft({title: event.currentTarget.value})}/></label>
                <label>{labels.description}<textarea aria-label={labels.description} rows={5} maxLength={16000} value={value.body} disabled={busy || !!prepared}
                    onChange={event => updateDraft({body: event.currentTarget.value})}/></label>
                {target && !published && !prepared && <p>{labels.unsent}{onSend && <button type="button" onClick={onSend}>{labels.send}</button>}</p>}
                <details className="twgit-more"><summary>{labels.sourceDetails}</summary>
                    <p>{labels.source}: <code>{working ?? 'HEAD'}</code></p>
                    {prepared && <p>{labels.actualSource}: <code>{prepared.head}</code></p>}
                    <small>{labels.dedicated}</small>
                </details>
                {busy && <p role="status">{prepared ? labels.pending : labels.loading}</p>}
                {prepared && !job && !busy && <p>{labels.ready}</p>}
                {(status?.error || job?.pause) && <p className="twgit-error" role="alert">{labels.failed}</p>}
                {href && <a href={href} target="_blank" rel="noreferrer">{labels.created.replace('{number}', String(created))}</a>}
                {job && !href && !busy && <button type="button" onClick={() => prepared?.resume()}>{labels.retry}</button>}
                {!connected && onSignIn && <button type="button" className="twgit-primary" onClick={onSignIn}>{signInLabel(locale)}</button>}
                {!job && (connected || !onSignIn) && <button type="submit" className="twgit-primary" disabled={busy || (!prepared && !canPrepare)}>
                    {status?.approvalIntent ? labels.approve : prepared ? labels.submit : labels.prepare}
                </button>}
                {!job && <button type="button" disabled={busy || !connected || !publication || !getSession} onClick={() => {
                    if (prepared) setPrepared(undefined); else void refresh();
                }}>{prepared ? labels.edit : labels.refresh}</button>}
            </form>
        </aside>
    </section>;
}
