import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {HistoryCommit} from './repository.js';
import type {CommitPublication} from './commit-publication.js';

const labelsFor = (locale: string) => locale.startsWith('ja') ? {
    timeline: 'コミット履歴のタイムライン', current: '現在のコミット',
    zoom: 'タイムラインの拡大率', in: '拡大', out: '縮小', changes: '作業中の変更へ戻る',
    more: '以前のコミットを表示', loading: '履歴を読み込み中…', empty: 'コミットはまだありません。',
    failed: '履歴を読み込めませんでした。', fresh: '新規', pushed: 'push済み', unpushed: '未push', unknown: '未確認',
    publication: 'GitHubへの反映状況', comparison: '取得済み origin/* との比較', checked: '最終確認', fetch: 'fetchで確認'
} : {
    timeline: 'Commit timeline', current: 'Current commit',
    zoom: 'Timeline zoom', in: 'Zoom in', out: 'Zoom out', changes: 'Back to working changes',
    more: 'Show earlier commits', loading: 'Reading history…', empty: 'No commits yet.',
    failed: 'Could not read history.', fresh: 'New', pushed: 'Pushed', unpushed: 'Not pushed', unknown: 'Unknown',
    publication: 'GitHub publication status', comparison: 'Compared with fetched origin/* refs', checked: 'Last checked', fetch: 'Fetch to check'
};

/** An event timeline: commits remain legible at equal intervals, with their exact dates below each point. */
export function CommitTimeline({id, commits, head, selected, recent, locale, busy, loading, failed, hasMore, publication,
    onSelect, onWorkingChanges, onShowMore, remoteControls, zoom: zoomValue, onZoomChange, showWorkingButton = true}: {
    id?: string; commits: readonly HistoryCommit[]; head: string | null; selected: string | null; recent?: string;
    publication?: CommitPublication;
    locale: string; busy: boolean; loading: boolean; failed: boolean; hasMore: boolean;
    onSelect(oid: string): void; onWorkingChanges(): void; onShowMore(): void;
    remoteControls?: React.ReactNode; zoom?: number; onZoomChange?(zoom: number): void;
    showWorkingButton?: boolean;
}) {
    const labels = labelsFor(locale);
    const checked = publication?.checkedAt ? new Date(publication.checkedAt).toLocaleString(locale, {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }) : `${labels.unknown} · ${labels.fetch}`;
    const observation = `${labels.comparison}${publication?.refs.length ? ` (${publication.refs.join(', ')})` : ''} · ` +
        `${labels.checked}${publication?.checkedBranch ? ` (${publication.checkedBranch})` : ''}: ${checked}`;
    const ordered = useMemo(() => [...commits].reverse().sort((a, b) => a.timestamp - b.timestamp), [commits]);
    const viewport = useRef<HTMLDivElement>(null);
    const points = useRef<(HTMLButtonElement | null)[]>([]);
    const [localZoom, setLocalZoom] = useState(1);
    const zoom = zoomValue ?? localZoom;
    const [viewportWidth, setViewportWidth] = useState(0);
    const [focused, setFocused] = useState<string | null>(null);
    const oldestRequested = useRef(false);
    const zoomCenter = useRef<number | null>(null);
    const step = Math.max(104, (viewportWidth - 268) / Math.max(1, ordered.length - 1)) * zoom;
    const position = (index: number) => 48 + index * step;
    const active = [focused, selected, head].find(oid => ordered.some(commit => commit.oid === oid)) ??
        ordered[ordered.length - 1]?.oid;
    useLayoutEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const readWidth = () => setViewportWidth(element.clientWidth);
        readWidth();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(readWidth);
        observer?.observe(element);
        return () => observer?.disconnect();
    }, []);
    useLayoutEffect(() => {
        const element = viewport.current;
        if (!element || !ordered.length) return;
        if (oldestRequested.current) {
            element.scrollLeft = 0;
            oldestRequested.current = false;
            return;
        }
        const target = selected ?? head ?? ordered[ordered.length - 1].oid;
        const index = ordered.findIndex(commit => commit.oid === target);
        if (index >= 0) element.scrollLeft = position(index) - element.clientWidth / 2;
    }, [ordered, selected, head, viewportWidth]);
    useLayoutEffect(() => {
        if (viewport.current && zoomCenter.current !== null) {
            viewport.current.scrollLeft = position(zoomCenter.current) - viewport.current.clientWidth / 2;
            zoomCenter.current = null;
        }
    }, [zoom]);
    const changeZoom = (amount: number) => {
        if (viewport.current) {
            const current = (viewport.current.scrollLeft + viewport.current.clientWidth / 2 - 48) / step;
            const selectedIndex = ordered.findIndex(commit => commit.oid === selected);
            zoomCenter.current = selectedIndex >= 0 ? selectedIndex : Math.max(0, Math.min(ordered.length - 1, Math.round(current)));
        }
        const next = Math.max(.5, Math.min(3, zoom + amount));
        if (onZoomChange) onZoomChange(next); else setLocalZoom(next);
    };
    const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
        const next = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: ordered.length - 1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const element = points.current[Math.max(0, Math.min(ordered.length - 1, next))];
        element?.focus();
        element?.scrollIntoView({block: 'nearest', inline: 'center'});
    };
    return <section id={id} className="twgit-timeline" aria-label={labels.timeline}>
        <div className="twgit-timeline-body">
        <div className="twgit-timeline-chart">
        {(selected && showWorkingButton || loading) && <header>
            {selected && showWorkingButton && <button type="button" disabled={busy} onClick={onWorkingChanges}>{labels.changes}</button>}
            {loading && <span>{labels.loading}</span>}
        </header>}
        <div className="twgit-timeline-viewport" ref={viewport}>
            {!ordered.length && <p>{failed ? labels.failed : loading ? labels.loading : labels.empty}</p>}
            <div className="twgit-timeline-track" style={{width: position(Math.max(0, ordered.length - 1)) + 220}}>
                <span className="twgit-timeline-axis" aria-hidden="true"/>
                {ordered.map((commit, index) => {
                    const date = new Date(commit.timestamp * 1000);
                    const known = Number.isFinite(date.getTime());
                    const dateLabel = known ? date.toLocaleDateString(locale, {year: 'numeric', month: '2-digit', day: '2-digit'}) : '—';
                    const timeLabel = known ? date.toLocaleTimeString(locale, {hour: '2-digit', minute: '2-digit'}) : '';
                    const current = commit.oid === head;
                    const pushState = publication?.states[commit.oid] ?? 'unknown';
                    return <div className="twgit-timeline-event" key={commit.oid} style={{left: position(index)}}>
                        <button type="button" className="twgit-timeline-point" ref={element => {points.current[index] = element;}}
                            data-timeline-oid={commit.oid} data-current-head={current || undefined}
                            data-push-state={pushState}
                            data-new-commit={commit.oid === recent || undefined} aria-pressed={selected === commit.oid}
                            tabIndex={active === commit.oid ? 0 : -1} disabled={busy || loading}
                            aria-label={[commit.message, commit.author, dateLabel, timeLabel, labels[pushState], current ? labels.current : ''].filter(Boolean).join(', ')}
                            title={`${commit.fullMessage ?? commit.message}\n${labels[pushState]} · ${labels.checked}: ${checked}`} onFocus={() => setFocused(commit.oid)}
                            onKeyDown={event => onKeyDown(event, index)} onClick={() => onSelect(commit.oid)}>
                            <span className="twgit-timeline-dot" aria-hidden="true"/>
                            <span className="twgit-timeline-push-state" aria-hidden="true">{labels[pushState]}</span>
                            <span className="twgit-timeline-subject" aria-hidden="true">
                                {commit.oid === recent && <span className="twgit-timeline-new">{labels.fresh} </span>}{commit.message}
                            </span>
                        </button>
                        <time className="twgit-timeline-date" dateTime={known ? date.toISOString() : undefined}>
                            <span>{dateLabel}</span><span>{timeLabel}</span>
                        </time>
                    </div>;
                })}
            </div>
        </div>
        <footer>
            {hasMore && <button type="button" disabled={loading || busy} onClick={() => {
                oldestRequested.current = true; onShowMore();
            }}>{labels.more}</button>}
            <span id={id ? `${id}-publication-info` : undefined} hidden>{observation}</span>
            <div className="twgit-timeline-legend" role="group" aria-label={labels.publication} title={observation}
                aria-describedby={id ? `${id}-publication-info` : undefined}>
                {(['unpushed', 'pushed', 'unknown'] as const).map(status =>
                    <span key={status} data-push-state={status}>{labels[status]}</span>)}
            </div>
            <div className="twgit-timeline-zoom" role="group" aria-label={labels.zoom}>
                <button type="button" aria-label={labels.out} title={labels.out} disabled={zoom <= .5} onClick={() => changeZoom(-.25)}>−</button>
                <output>{Math.round(zoom * 100)}%</output>
                <button type="button" aria-label={labels.in} title={labels.in} disabled={zoom >= 3} onClick={() => changeZoom(.25)}>＋</button>
            </div>
        </footer>
        </div>
        {remoteControls && <aside className="twgit-timeline-remote">{remoteControls}</aside>}
        </div>
    </section>;
}
