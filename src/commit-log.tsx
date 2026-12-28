import React from 'react';

interface CommitRecord {
    oid: string; message: string; fullMessage?: string; author: string; timestamp: number; parents?: readonly string[];
}
const labelsFor = (locale: string) => locale.startsWith('ja') ?
    {log: 'コミットログ', id: 'コミットID', author: '作成者', date: '日時', parents: '親コミット', message: 'コミットメッセージ', more: 'IDと親コミット'} :
    {log: 'Commit log', id: 'Commit ID', author: 'Author', date: 'Date', parents: 'Parents', message: 'Commit message', more: 'ID and parents'};

/** Render messages as plain text, preserving the complete subject and body. */
export function CommitLog({commit, locale}: {commit: CommitRecord; locale: string}) {
    const labels = labelsFor(locale);
    const date = new Date(commit.timestamp * 1000);
    return <section className="twgit-commit-log" aria-label={labels.log}>
        <h4>{labels.log}</h4>
        <pre className="twgit-commit-message" aria-label={labels.message}>{(commit.fullMessage ?? commit.message).trimEnd()}</pre>
        <dl>
            <div><dt>{labels.author}</dt><dd>{commit.author}</dd></div>
            <div><dt>{labels.date}</dt><dd>{Number.isFinite(date.getTime()) ?
                <time dateTime={date.toISOString()}>{date.toLocaleString(locale)}</time> : '—'}</dd></div>
        </dl>
        <details className="twgit-more"><summary>{labels.more}</summary>
            <dl>
                <div><dt>{labels.id}</dt><dd><code>{commit.oid}</code></dd></div>
                {!!commit.parents?.length && <div><dt>{labels.parents}</dt><dd>{commit.parents.map(parent =>
                    <code key={parent}>{parent}</code>)}</dd></div>}
            </dl>
        </details>
    </section>;
}

/** One collapsible record, shared by PR selection and remote PR details. */
export function CommitAccordion({commit, locale, open, children}: {
    commit: CommitRecord; locale: string; open?: boolean; children?: React.ReactNode;
}) {
    return <details className="twgit-commit-accordion" open={open}>
        <summary><span className="twgit-commit-chevron" aria-hidden="true">▸</span>
            <span>{commit.message.split('\n')[0]}</span><code>{commit.oid.slice(0, 8)}</code></summary>
        <CommitLog commit={commit} locale={locale}/>{children}
    </details>;
}
