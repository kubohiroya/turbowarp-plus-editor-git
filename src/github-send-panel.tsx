import React, {useEffect, useRef, useState} from 'react';
import {canSignIn, publicReadOrigin} from './connection-settings.js';
import type {GitConnectionSettings} from './connection-settings.js';
import {CommitLog} from './commit-log.js';
import {FileDiffView} from './file-diff-view.js';
import {FileIdentity} from './file-presentation.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {labelsFor} from './messages.js';
import {OriginSettings, originWords} from './origin-settings-view.js';
import {PanelIcon} from './panel-navigation.js';
import {upstreamWalkLimit} from './repository.js';
import type {FileChange, FileDiff, HistoryCommit, Repository, Snapshot} from './repository.js';
import type {RemoteOperation} from './remote-operations.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';

export type SendStatus = Awaited<ReturnType<Repository['readSendStatus']>>;
const words = (locale: string) => locale.startsWith('ja') ? {
    comparison: 'GitHubとの比較', ahead: '未送信', behind: '取り込み可能', unknown: '未確認', unit: '件', checked: '最終確認',
    receive: 'GitHubから取得・取り込み', fetch: '最新情報を取得（fetch）', pull: '変更を取り込む（pull）',
    pullHint: '現在のブランチと作業ファイルにGitHubの変更を取り込みます。',
    dirty: '取り込む前に、実行を止め、編集中の変更をコミットするか取り消してください。',
    send: 'GitHubへ送る（push）', destination: '送信先と実行', branch: '送信先ブランチ',
    outgoing: '未送信コミット', inspect: 'コミットのログ・差分', choose: 'コミットを選ぶとログと差分を表示します。',
    loading: '読み込み中…', failed: '送信内容を読み込めませんでした。ローカル状態を更新してください。',
    unknownList: '最新情報を取得すると、未送信のコミットを確認できます。',
    large: '履歴が大きいため、未送信コミットの一覧を表示できません。送信対象はブランチ全体です。',
    empty: '未送信のコミットはありません。', pending: '{count}件のコミットをGitHubへ送ります。',
    complete: 'コミットはすべてGitHubに送信済みです。', incoming: 'GitHub側にも変更があります。先に取得・取り込みを確認してください。',
    wholeBranch: 'このブランチのコミットをまとめて送信します。', pr: 'PRを作成へ進む', files: '変更ファイル'
} : {
    comparison: 'Comparison with GitHub', ahead: 'Unsent', behind: 'Available to pull', unknown: 'Not checked', unit: ' commits', checked: 'Last checked',
    receive: 'Fetch and pull from GitHub', fetch: 'Get latest information (fetch)', pull: 'Apply incoming changes (pull)',
    pullHint: 'Apply GitHub changes to the current branch and working files.',
    dirty: 'Stop the project and commit or discard edits before pulling.',
    send: 'Send to GitHub (push)', destination: 'Destination and push', branch: 'Destination branch',
    outgoing: 'Unsent commits', inspect: 'Commit log and diff', choose: 'Select a commit to inspect its log and diff.',
    loading: 'Loading…', failed: 'Could not read the push preview. Refresh the local state.',
    unknownList: 'Fetch the latest information to identify unsent commits.',
    large: 'This history is too large to list unsent commits. Push sends the whole branch.',
    empty: 'There are no unsent commits.', pending: 'Send {count} commits to GitHub.',
    complete: 'All commits have been sent to GitHub.', incoming: 'GitHub also has changes. Check fetch and pull before sending.',
    wholeBranch: 'Push sends the commits on this branch together.', pr: 'Continue to Create PR', files: 'Changed files'
};

export function SendCounts({status, locale}: {status?: SendStatus; locale: string}) {
    const labels = words(locale);
    const known = status && status.upstream.state !== 'unknown';
    const count = (value: number) => `${value}${value >= upstreamWalkLimit ? '+' : ''}${labels.unit}`;
    return <div className="twgit-send-status" data-git-upstream={status?.upstream.state ?? 'unknown'}>
        <dl className="twgit-send-counts" aria-label={labels.comparison}>
            <div data-send-count="ahead"><dt>{labels.ahead}</dt><dd>{known ? count(status.upstream.ahead) : labels.unknown}</dd></div>
            <div data-send-count="behind"><dt>{labels.behind}</dt><dd>{known ? count(status.upstream.behind) : labels.unknown}</dd></div>
        </dl>
        <small>{status?.trackingBranch && <><code>{status.trackingBranch}</code> · </>}{labels.checked}: {status?.checkedAt ?
            <time dateTime={new Date(status.checkedAt).toISOString()}>{new Date(status.checkedAt).toLocaleString(locale)}</time> : labels.unknown}</small>
    </div>;
}

/** The same comparison in one line, for the folded history. Counts that ask for something to be done stand out. */
export function SendSummary({status, locale}: {status?: SendStatus; locale: string}) {
    const labels = words(locale);
    if (!status || status.upstream.state === 'unknown') return null;
    const {ahead, behind} = status.upstream;
    return <span className="twgit-send-summary" aria-label={labels.comparison} role="group">
        {([[labels.ahead, ahead], [labels.behind, behind]] as const).map(([name, value]) =>
            <span key={name} data-pending={value > 0 || undefined}>{name} <strong>{value}{value >= upstreamWalkLimit ? '+' : ''}{labels.unit}</strong></span>)}
    </span>;
}

export interface TransferControls {
    settings?: GitConnectionSettings; status?: SendStatus; locale: string; busy: boolean;
    canPull: boolean; dirty: boolean; needsFetch: boolean;
    runOperation(operation: RemoteOperation): Promise<void>;
}

export function ReceiveControls({settings, status, locale, busy, canPull, dirty, runOperation}: TransferControls) {
    const labels = words(locale), connection = settings?.getView();
    const connected = !!settings?.getSession && !!connection?.mode && connection.state.status === 'connected';
    const available = !!gitHubRepositoryFromOrigin(status?.origin) && !busy;
    // Without a connection the operation asks to sign in first and then continues.
    const usable = connected || canSignIn(settings);
    const canFetch = usable || !!publicReadOrigin(settings);
    const noIncoming = status?.upstream.state === 'same' || status?.upstream.state === 'ahead';
    return <div className="twgit-receive" role="group" aria-label={labels.receive}>
        <SendCounts status={status} locale={locale}/>
        <div className="twgit-receive-actions">
            <button type="button" disabled={!available || !canFetch} onClick={() => void runOperation('fetch')}>
                <PanelIcon name="refresh"/>{labels.fetch}</button>
            <button type="button" disabled={!available || !usable || !status?.branch || !canPull || dirty || noIncoming}
                title={dirty ? labels.dirty : labels.pullHint} onClick={() => void runOperation('pull')}>
                <PanelIcon name="download"/>{labels.pull}</button>
        </div>
        {dirty && <small>{labels.dirty}</small>}
    </div>;
}

export function CommitInspection({repository, snapshot, oid, locale, busy, renderBlock}: {
    repository: Repository; snapshot: Snapshot; oid: string | null; locale: string; busy: boolean; renderBlock?: ProjectBlockRenderer;
}) {
    const labels = words(locale), gitLabels = labelsFor(locale);
    const [record, setRecord] = useState<{oid: string; snapshot: Snapshot; commit: HistoryCommit; changes: FileChange[];
        selected: FileChange | null; diff: FileDiff | null}>();
    const [failed, setFailed] = useState(false);
    const ticket = useRef(0);
    useEffect(() => {
        const turn = ++ticket.current;
        setFailed(false);
        if (!oid || busy) return;
        void (async () => {
            try {
                const commit = await repository.readCommitInfo(oid);
                const changes = await repository.historyChanges(snapshot, oid);
                const selected = changes.find(change => change.path.endsWith('project.source.json')) ?? changes[0] ?? null;
                const diff = selected ? await repository.readDiff(snapshot, selected) : null;
                if (ticket.current === turn) setRecord({oid, snapshot, commit, changes, selected, diff});
            } catch {if (ticket.current === turn) setFailed(true);}
        })();
        return () => {ticket.current++;};
    }, [repository, snapshot, oid, busy]);
    if (!oid) return <p className="twgit-nothing-chosen">{labels.choose}</p>;
    if (failed) return <p role="alert">{labels.failed}</p>;
    if (!record || record.oid !== oid || record.snapshot !== snapshot || busy) return <p role="status">{labels.loading}</p>;
    return <>
        <CommitLog commit={record.commit} locale={locale}/>
        <ul className="twgit-send-files" aria-label={labels.files}>{record.changes.map(change => <li key={change.path}>
            <button type="button" aria-pressed={record.selected?.path === change.path} onClick={() => {
                const turn = ++ticket.current;
                setRecord({...record, selected: change, diff: null});
                void repository.readDiff(snapshot, change).then(diff => {
                    if (ticket.current === turn) setRecord({...record, selected: change, diff});
                }, () => {if (ticket.current === turn) setFailed(true);});
            }}><FileIdentity path={change.path}/></button>
        </li>)}</ul>
        {record.selected && <FileDiffView change={record.selected} diff={record.diff} labels={gitLabels} locale={locale} renderBlock={renderBlock}/>}
    </>;
}

export function GitHubSendPanel({repository, snapshot, status, locale, selected, onSelect, onCreatePR, renderBlock, connectButton, originActions, ...controls}: {
    repository: Repository; snapshot: Snapshot; selected: string | null; onSelect(oid: string): void; onCreatePR(): void;
    renderBlock?: ProjectBlockRenderer; connectButton?: React.ReactNode;
    /** Set or change, and remove, the origin that is shown. Without them, the destination is only shown. */
    originActions?: {edit(origin: string | undefined): void; detach(origin: string): void};
} & TransferControls) {
    const labels = words(locale), gitLabels = labelsFor(locale);
    const connection = controls.settings?.getView();
    const connected = !!controls.settings?.getSession && !!connection?.mode && connection.state.status === 'connected';
    const signIn = canSignIn(controls.settings);
    const target = gitHubRepositoryFromOrigin(status?.origin);
    const relation = status?.upstream;
    const same = relation?.state === 'same', incoming = !!relation?.behind;
    const origin = status && originActions && <OriginSettings origin={status.origin} otherRemotes={status.otherRemotes} locale={locale}
        busy={controls.busy} onEdit={() => originActions.edit(status.origin)} onDetach={() => {if (status.origin) originActions.detach(status.origin);}}/>;
    // Without a destination there is nothing to connect to, compare with or send to.
    const unset = !!origin && !status.origin;
    const count = relation ? `${relation.ahead}${relation.ahead >= upstreamWalkLimit ? '+' : ''}` : '';
    return <div className="twgit-send-layout">
        <aside className="twgit-send-commits" aria-label={labels.outgoing}>
            <h3>{labels.outgoing}</h3>
            {unset ? <p>{originWords(locale).noneList}</p> : !status || relation?.state === 'unknown' ? <p>{labels.unknownList}</p> : !status.complete ? <p>{labels.large}</p> :
                !status.commits.length ? <p>{labels.empty}</p> : <ul>{status.commits.map(commit => <li key={commit.oid}>
                    <button type="button" aria-pressed={selected === commit.oid} onClick={() => onSelect(commit.oid)}>
                        <strong>{commit.message}</strong><code>{commit.oid.slice(0, 8)}</code>
                        <time dateTime={new Date(commit.timestamp * 1000).toISOString()}>{new Date(commit.timestamp * 1000).toLocaleString(locale)}</time>
                    </button>
                </li>)}</ul>}
        </aside>
        <main className="twgit-send-inspection" aria-label={labels.inspect}>
            <CommitInspection repository={repository} snapshot={snapshot} oid={selected} locale={locale} busy={controls.busy} renderBlock={renderBlock}/>
        </main>
        <aside className="twgit-send-destination" aria-label={labels.destination}>
            <h3>{labels.destination}</h3>
            {unset ? origin : <>
            {connectButton}
            {target && <p><PanelIcon name="github"/> <a href={`https://github.com/${target}`} target="_blank" rel="noopener noreferrer">{target}</a></p>}
            {origin}
            <p>{labels.branch}: <code>{status?.trackingBranch?.replace(/^origin\//, '') ?? snapshot.branch ?? '—'}</code></p>
            <SendCounts status={status} locale={locale}/>
            <p>{controls.needsFetch ? gitLabels.pushUnknown : incoming ? labels.incoming : same ? labels.complete :
                relation && relation.state !== 'unknown' ? labels.pending.replace('{count}', count) : labels.unknownList}</p>
            <button type="button" className="twgit-primary twgit-send-execute"
                disabled={controls.busy || !(connected ? connection?.write : signIn) || !target || !snapshot.branch || same || incoming || controls.needsFetch}
                onClick={() => void controls.runOperation('push')}><PanelIcon name="github"/>{labels.send}</button>
            <small>{labels.wholeBranch}</small>
            {same && <button type="button" onClick={onCreatePR}>{labels.pr}</button>}
            {!connected && <p>{signIn ? gitLabels.signInFirst : controls.settings ? gitLabels.session : gitLabels.githubUnavailable}</p>}
            <details className="twgit-send-receive"><summary>{labels.receive}</summary>
                <ReceiveControls {...controls} status={status} locale={locale}/>
            </details>
            </>}
        </aside>
    </div>;
}
