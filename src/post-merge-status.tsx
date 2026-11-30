import React, {useEffect, useState} from 'react';
import type {BranchRefs, Repository} from './repository.js';

const words = (locale: string) => locale.startsWith('ja') ? {
    title: 'マージ後の反映', destination: '取り込み先', merge: 'マージコミット', current: '手元のブランチ',
    opened: 'Plus Editor で開いた版', unverified: '未照合',
    openedRelation: {exact: 'マージコミットと同じ版', included: 'マージを含む後続版', missing: 'このマージを含まない版', unknown: 'マージとの関係は未照合'},
    detached: 'ブランチ未選択', noProof: 'マージコミットを取得できませんでした。GitHubで確認してください。',
    exact: '手元はマージコミットと同じ版です。', included: '手元の履歴にマージコミットが含まれています。現在はその後の版です。',
    missing: '手元のブランチには、まだマージコミットが含まれていません。',
    unknown: '手元の履歴を照合できませんでした。', choose: 'メニューバーから取り込み先のブランチに切り替えてください。',
    sync: 'コミット履歴の右から fetch し、取り込み可能なら pull してください。',
    reopen: '作品を再読込', blocked: '作品を停止し、未保存・未コミットの変更を整理してから開き直してください。',
    checks: 'GitHubでチェックを確認', cleanup: 'ブランチを整理する',
    remoteCleanup: 'GitHubでPR用ブランチを確認',
    localCleanup: 'ローカルの作業ブランチと確認用ブランチ {review} は、各ブランチの変更を確認してからCLIなどで整理してください。'
} : {
    title: 'After merge', destination: 'Target branch', merge: 'Merge commit', current: 'Local branch',
    opened: 'Version opened in Plus Editor', unverified: 'Unverified',
    openedRelation: {exact: 'Same as the merge commit', included: 'Later version containing the merge',
        missing: 'Version without this merge', unknown: 'Relationship to the merge is unverified'},
    detached: 'Detached HEAD', noProof: 'Could not read the merge commit. Check it on GitHub.',
    exact: 'The local branch is at the merge commit.', included: 'The local branch contains the merge commit and is at a later version.',
    missing: 'The local branch does not yet contain the merge commit.',
    unknown: 'Could not verify the local history.', choose: 'Switch to the target branch using the menu bar.',
    sync: 'Fetch next to the commit timeline, then pull if incoming changes are available.',
    reopen: 'Reload Project', blocked: 'Stop the project and clear unsaved and uncommitted changes before reloading.',
    checks: 'View checks on GitHub', cleanup: 'Clean up branches', remoteCleanup: 'Review the PR branch on GitHub',
    localCleanup: 'Check each local working branch and the {review} review branch for remaining changes before cleaning them up with Git or your usual tool.'
};

export interface MergeHandoff {
    local: Pick<BranchRefs, 'branch' | 'head'>;
    dirty: boolean;
    busy: boolean;
    opened?: {version?: {branch: string; head: string}};
    reload?: () => void;
}

export function PostMergeStatus({repository, target, oid, url, reviewBranch, work, locale}: {
    repository: Repository; target?: string; oid?: string; url: string; reviewBranch: string; work?: MergeHandoff; locale: string;
}) {
    const labels = words(locale), local = work?.local;
    const branch = local?.branch, head = local?.head;
    type Relation = Awaited<ReturnType<Repository['readLocalMergeRelation']>>;
    const [checked, setChecked] = useState<{oid: string; branch?: string; head: string; value: Relation}>();
    useEffect(() => {
        if (!oid || !head) return;
        const controller = new AbortController();
        const update = (value: Relation) => {
            if (!controller.signal.aborted) setChecked({oid, branch, head, value});
        };
        void repository.readLocalMergeRelation(oid, {branch, head}, controller.signal)
            .then(update, () => update('unknown'));
        return () => controller.abort();
    }, [repository, oid, branch, head, local]);
    const relation = checked && checked.oid === oid && checked.branch === branch && checked.head === head ? checked.value : undefined;
    const onTarget = !!target && branch === target;
    const opened = work?.opened?.version;
    const openedHead = opened?.head;
    const [openedCheck, setOpenedCheck] = useState<{repository: Repository; oid: string; head: string; value: Relation}>();
    useEffect(() => {
        if (!oid || !openedHead) return;
        const controller = new AbortController();
        const update = (value: Relation) => {
            if (!controller.signal.aborted) setOpenedCheck({repository, oid, head: openedHead, value});
        };
        void repository.readCommitMergeRelation(oid, openedHead, controller.signal).then(update, () => update('unknown'));
        return () => controller.abort();
    }, [repository, oid, openedHead]);
    const openedRelation = openedCheck && openedCheck.repository === repository && openedCheck.oid === oid &&
        openedCheck.head === openedHead ? openedCheck.value : undefined;

    return <section className="twgit-post-merge" aria-label={labels.title}>
        <h4>{labels.title}</h4>
        <dl className="twgit-merge-targets">
            {target && <div><dt>{labels.destination}</dt><dd><code>{target}</code></dd></div>}
            {oid && <div><dt>{labels.merge}</dt><dd><code title={oid}>{oid.slice(0, 12)}</code></dd></div>}
            {local && <div><dt>{labels.current}</dt><dd><code>{branch ?? labels.detached}</code>
                {head && <small title={head}>{head.slice(0, 12)}</small>}</dd></div>}
            {work?.opened && <div><dt>{labels.opened}</dt><dd>{opened ? <>
                <code>{opened.branch}</code><small title={opened.head}>{opened.head.slice(0, 12)}</small>
                {openedRelation && <span>{labels.openedRelation[openedRelation]}</span>}
            </> : labels.unverified}</dd></div>}
        </dl>
        {!oid && <p>{labels.noProof}</p>}
        {oid && (relation || !head) && <p role="status">{labels[relation ?? 'unknown']}</p>}
        {target && local && !onTarget && <p>{labels.choose}</p>}
        {onTarget && (relation === 'missing' || relation === 'unknown') && <p>{labels.sync}</p>}
        {work?.reload && onTarget && (relation === 'exact' || relation === 'included') && <>
            <button type="button" disabled={work.busy || work.dirty} onClick={work.reload}>{labels.reopen}</button>
            {work.dirty && <p>{labels.blocked}</p>}
        </>}
        <p><a href={url + '/checks'} target="_blank" rel="noreferrer">{labels.checks}</a></p>
        <details><summary>{labels.cleanup}</summary>
            <p><a href={url} target="_blank" rel="noreferrer">{labels.remoteCleanup}</a></p>
            <p>{labels.localCleanup.replace('{review}', reviewBranch)}</p>
        </details>
    </section>;
}
