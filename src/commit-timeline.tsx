import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {HistoryCommit} from './repository.js';
import {pushStateLabels} from './commit-publication.js';
import type {CommitPublication} from './commit-publication.js';
import {layoutHistory} from './history-graph.js';
import {laneColors} from './history-graph-view.js';

const labelsFor = (locale: string) => locale.startsWith('ja') ? {
    timeline: 'コミット履歴のタイムライン', title: '履歴', latest: '最新', current: '現在のコミット',
    zoom: 'タイムラインの拡大率', in: '拡大', out: '縮小', changes: '作業中の変更へ戻る',
    more: '以前のコミットを表示', loading: '履歴を読み込み中…', empty: 'コミットはまだありません。',
    failed: '履歴を読み込めませんでした。', fresh: '新規', working: '未コミットの変更', count: '件',
    publication: 'GitHubへの反映状況', comparison: '取得済み origin/* との比較', checked: '最終確認', fetch: 'fetchで確認'
} : {
    timeline: 'Commit timeline', title: 'History', latest: 'Latest', current: 'Current commit',
    zoom: 'Timeline zoom', in: 'Zoom in', out: 'Zoom out', changes: 'Back to working changes',
    more: 'Show earlier commits', loading: 'Reading history…', empty: 'No commits yet.',
    failed: 'Could not read history.', fresh: 'New', working: 'Uncommitted changes', count: '',
    publication: 'GitHub publication status', comparison: 'Compared with fetched origin/* refs', checked: 'Last checked', fetch: 'Fetch to check'
};

/** The distance of the uncommitted changes from the last commit, before zooming. */
const workingRoom = 120;
const openKey = 'turbowarp-plus-git:timeline-open';
/** Whether the timeline is unfolded, kept in this browser. It starts folded: the task below it comes first. */
export function useTimelineOpen(): [boolean, (open: boolean) => void] {
    const [open, setOpen] = useState(() => {
        try {return globalThis.localStorage?.getItem(openKey) === '1';} catch {return false;}
    });
    return [open, value => {
        setOpen(value);
        try {globalThis.localStorage?.setItem(openKey, value ? '1' : '0');} catch {}
    }];
}

/** The color that the history graph gives to the lane of the current commit, for everything that stands for the branch. */
export function branchColor(commits: readonly HistoryCommit[], head: string | null): string | undefined {
    const {rows} = layoutHistory(commits);
    const row = rows.find(entry => entry.oid === head) ?? rows[0];
    return row && laneColors[row.color % laneColors.length];
}

/** A vertical "〜" across the end of the axis: the history goes on beyond this side of the view. */
const AxisBreak = ({side}: {side: 'left' | 'right'}) => <svg className="twgit-timeline-axis-break" data-side={side}
    width="12" height="28" viewBox="0 0 12 28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 2C1 8 1 10 6 14S11 20 6 26"/>
</svg>;

/** An event timeline of one branch: commits remain legible at equal intervals, with their exact dates below each point. */
export function CommitTimeline({id, commits, head, selected, recent, locale, busy, loading, failed, hasMore, publication,
    onSelect, onWorkingChanges, onShowMore, remoteControls, remoteSummary, open, onOpenChange, zoom: zoomValue, onZoomChange, showWorkingButton = true, branch, working, tip = head, color}: {
    id?: string; commits: readonly HistoryCommit[]; head: string | null;
    /** The last commit of the shown branch, when that is not the current one. */
    tip?: string | null;
    /** The color of the line. Without it, that of the lane of `tip` among `commits`. */
    color?: string; selected: string | null; recent?: string;
    publication?: CommitPublication;
    locale: string; busy: boolean; loading: boolean; failed: boolean; hasMore: boolean;
    onSelect(oid: string): void; onWorkingChanges(): void; onShowMore(): void;
    /** Folded, one line is left: the latest commit and `remoteSummary`. */
    open: boolean; onOpenChange(open: boolean): void;
    remoteControls?: React.ReactNode; remoteSummary?: React.ReactNode; zoom?: number; onZoomChange?(zoom: number): void;
    showWorkingButton?: boolean;
    /** The branch that the timeline belongs to, at the head of its line. */
    branch?: React.ReactNode;
    /** The number of changes not committed yet. They are a point of their own after the last commit, selected with no commit. */
    working?: number;
}) {
    const labels = {...labelsFor(locale), ...pushStateLabels(locale)};
    const checked = publication?.checkedAt ? new Date(publication.checkedAt).toLocaleString(locale, {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }) : `${labels.unknown} · ${labels.fetch}`;
    const observation = `${labels.comparison}${publication?.refs.length ? ` (${publication.refs.join(', ')})` : ''} · ` +
        `${labels.checked}${publication?.checkedBranch ? ` (${publication.checkedBranch})` : ''}: ${checked}`;
    const ordered = useMemo(() => [...commits].reverse().sort((a, b) => a.timestamp - b.timestamp), [commits]);
    // The line has the color that the history graph gives to the lane of the current commit.
    const lineColor = useMemo(() => color ?? branchColor(commits, tip), [commits, tip, color]);
    const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
    const points = useRef<(HTMLButtonElement | null)[]>([]);
    const [localZoom, setLocalZoom] = useState(1);
    const zoom = zoomValue ?? localZoom;
    const textZoom = Math.min(zoom, 1.25);
    const [viewportWidth, setViewportWidth] = useState(0);
    const [focused, setFocused] = useState<string | null>(null);
    const oldestRequested = useRef(false);
    const zoomCenter = useRef<{index: number; offset: number; bottom: number; zoom: number} | null>(null);
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const step = Math.max(104, (viewportWidth - 268 - (working === undefined ? 0 : workingRoom)) / Math.max(1, ordered.length - 1));
    const position = (index: number) => (48 + index * step) * zoom;
    const lastIndex = ordered.length - 1;
    const workingAt = position(Math.max(0, lastIndex)) + workingRoom * zoom;
    // Opens the line under the timeline below the selected point: what is shown below is a part of the branch.
    const chosen = ordered.findIndex(commit => commit.oid === selected);
    const stemAt = chosen >= 0 ? position(chosen) : !selected && working !== undefined && lastIndex >= 0 ? workingAt : null;
    const [scrolled, setScrolled] = useState(0);
    const [beyond, setBeyond] = useState({left: false, right: false});
    // Which sides have commits out of view: scrolled away, or earlier ones not read yet.
    const readBeyond = () => {
        if (!viewport) return;
        setScrolled(viewport.scrollLeft);
        const left = lastIndex >= 0 && (hasMore || position(0) < viewport.scrollLeft);
        const right = lastIndex >= 0 && position(lastIndex) > viewport.scrollLeft + viewport.clientWidth;
        setBeyond(value => value.left === left && value.right === right ? value : {left, right});
    };
    const active = [focused, selected, tip].find(oid => ordered.some(commit => commit.oid === oid)) ??
        ordered[ordered.length - 1]?.oid;
    useLayoutEffect(() => {
        const element = viewport;
        if (!element) return;
        const readWidth = () => {
            setViewportWidth(element.clientWidth);
            // The dates are at the bottom: when the height does not fit, they stay in view.
            element.scrollTop = element.scrollHeight;
        };
        readWidth();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(readWidth);
        observer?.observe(element);
        return () => observer?.disconnect();
    }, [viewport]);
    useLayoutEffect(() => {
        const element = viewport;
        if (!element || !ordered.length) return;
        element.scrollTop = element.scrollHeight;
        if (oldestRequested.current) {
            element.scrollLeft = 0;
            oldestRequested.current = false;
            return;
        }
        const target = selected ?? tip ?? ordered[ordered.length - 1].oid;
        const index = ordered.findIndex(commit => commit.oid === target);
        if (index >= 0) element.scrollLeft = position(index) - element.clientWidth / 2;
    }, [ordered, selected, tip, viewportWidth, viewport]);
    useLayoutEffect(() => {
        if (viewport && zoomCenter.current !== null) {
            const anchor = zoomCenter.current;
            viewport.scrollLeft = position(anchor.index) - anchor.offset;
            viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight - anchor.bottom * textZoom / Math.min(anchor.zoom, 1.25);
            zoomCenter.current = null;
        }
    }, [zoom, viewport]);
    // After the effects above have placed the scroll position.
    useLayoutEffect(readBeyond);
    const changeZoom = (amount: number, clientX?: number) => {
        const previous = zoomRef.current;
        const next = Math.max(.5, Math.min(3, Math.round((previous + amount) * 1000) / 1000));
        if (next === previous) return;
        if (viewport) {
            const offset = clientX === undefined ? viewport.clientWidth / 2 : clientX - viewport.getBoundingClientRect().left;
            zoomCenter.current = {index: ((viewport.scrollLeft + offset) / previous - 48) / step, offset,
                bottom: viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop, zoom: previous};
        }
        zoomRef.current = next;
        if (onZoomChange) onZoomChange(next); else setLocalZoom(next);
    };
    const zoomHandler = useRef(changeZoom);
    zoomHandler.current = changeZoom;
    useLayoutEffect(() => {
        if (!viewport) return;
        let gesture: {zoom: number; distance?: number} | null = null;
        const wheel = (event: WheelEvent) => {
            if (!event.ctrlKey) return;
            event.preventDefault();
            if (gesture) return;
            const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
            zoomHandler.current(zoomRef.current * (Math.exp(-event.deltaY * unit * .01) - 1), event.clientX);
        };
        const gestureStart = (event: Event) => {event.preventDefault();gesture = {zoom: zoomRef.current};};
        const gestureChange = (event: Event) => {
            event.preventDefault();
            const pinch = event as Event & {scale: number; clientX?: number};
            if (gesture && Number.isFinite(pinch.scale)) zoomHandler.current(gesture.zoom * pinch.scale - zoomRef.current, pinch.clientX);
        };
        const end = () => {gesture = null;};
        const distance = (event: TouchEvent) => Math.hypot(event.touches[0].clientX - event.touches[1].clientX,
            event.touches[0].clientY - event.touches[1].clientY);
        const touchStart = (event: TouchEvent) => {
            if (event.touches.length !== 2) return;
            event.preventDefault();gesture = {zoom: zoomRef.current, distance: distance(event)};
        };
        const touchMove = (event: TouchEvent) => {
            if (event.touches.length !== 2 || !gesture?.distance) return;
            event.preventDefault();
            zoomHandler.current(gesture.zoom * distance(event) / gesture.distance - zoomRef.current,
                (event.touches[0].clientX + event.touches[1].clientX) / 2);
        };
        const listeners: [string, EventListener][] = [['wheel', wheel as EventListener], ['gesturestart', gestureStart],
            ['gesturechange', gestureChange], ['gestureend', end], ['touchstart', touchStart as EventListener],
            ['touchmove', touchMove as EventListener], ['touchend', end], ['touchcancel', end]];
        for (const [name, handler] of listeners) viewport.addEventListener(name, handler, {passive: false});
        return () => {for (const [name, handler] of listeners) viewport.removeEventListener(name, handler);};
    }, [viewport]);
    const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
        const next = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: working === undefined ? ordered.length - 1 : ordered.length}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const element = points.current[Math.max(0, Math.min(working === undefined ? lastIndex : ordered.length, next))];
        element?.focus();
        element?.scrollIntoView({block: 'nearest', inline: 'center'});
    };
    const latest = ordered.find(commit => commit.oid === tip);
    return <section id={id} className="twgit-timeline" aria-label={labels.timeline} data-folded={!open || undefined}>
        <header className="twgit-timeline-bar">
            {branch}
            <button type="button" className="twgit-disclosure" aria-expanded={open} aria-controls={id && `${id}-body`}
                onClick={() => onOpenChange(!open)}>{labels.title}</button>
            {!open && <span className="twgit-timeline-latest">{latest ? <><small>{labels.latest}</small> <strong>{latest.message}</strong></> :
                <small>{failed ? labels.failed : loading ? labels.loading : labels.empty}</small>}</span>}
            {!open && remoteSummary}
            {open && loading && <small data-loading>{labels.loading}</small>}
            {selected && showWorkingButton && <button type="button" className="twgit-timeline-back" disabled={busy}
                onClick={onWorkingChanges}>{labels.changes}</button>}
        </header>
        {open && <div className="twgit-timeline-body" id={id && `${id}-body`}>
        <div className="twgit-timeline-chart">
        {stemAt !== null && viewport && stemAt >= scrolled && stemAt <= scrolled + viewport.clientWidth &&
            <span className="twgit-timeline-stem" aria-hidden="true" style={{left: stemAt - scrolled}}/>}
        <div className="twgit-timeline-viewport" ref={setViewport} onScroll={readBeyond}>
            {!ordered.length && <p>{failed ? labels.failed : loading ? labels.loading : labels.empty}</p>}
            <div className="twgit-timeline-track" style={{width: position(Math.max(0, ordered.length - 1)) + (220 + (working === undefined ? 0 : workingRoom)) * zoom,
                minHeight: 132 * textZoom, '--twgit-timeline-text-zoom': textZoom, '--twgit-timeline-line': lineColor} as React.CSSProperties}>
                {lastIndex >= 0 && <span className="twgit-timeline-axis" aria-hidden="true" style={{bottom: 48 * textZoom,
                    left: hasMore ? 0 : position(0), width: position(lastIndex) - (hasMore ? 0 : position(0))}}/>}
                {working !== undefined && lastIndex >= 0 &&
                    <span className="twgit-timeline-working-axis" aria-hidden="true" style={{bottom: 48 * textZoom,
                        left: position(lastIndex), width: workingRoom * zoom}}/>}
                {ordered.map((commit, index) => {
                    const date = new Date(commit.timestamp * 1000);
                    const known = Number.isFinite(date.getTime());
                    const dateLabel = known ? date.toLocaleDateString(locale, {year: 'numeric', month: '2-digit', day: '2-digit'}) : '—';
                    const timeLabel = known ? date.toLocaleTimeString(locale, {hour: '2-digit', minute: '2-digit'}) : '';
                    const current = commit.oid === head;
                    const pushState = publication?.states[commit.oid] ?? 'unknown';
                    return <div className="twgit-timeline-event" key={commit.oid} style={{left: position(index), bottom: 48 * textZoom,
                        transform: `scale(${textZoom})`, transformOrigin: '0 0'}}>
                        <button type="button" className="twgit-timeline-point" ref={element => {points.current[index] = element;}}
                            data-timeline-oid={commit.oid} data-current-head={current || undefined}
                            data-push-state={pushState}
                            data-new-commit={commit.oid === recent || undefined} aria-pressed={selected === commit.oid}
                            tabIndex={active === commit.oid ? 0 : -1} disabled={busy || loading}
                            aria-label={[commit.message, commit.author, dateLabel, timeLabel, labels[pushState], current ? labels.current : ''].filter(Boolean).join(', ')}
                            title={`${commit.fullMessage ?? commit.message}\n${labels[pushState]} · ${labels.checked}: ${checked}`} onFocus={() => setFocused(commit.oid)}
                            onKeyDown={event => onKeyDown(event, index)} onClick={() => onSelect(commit.oid)}>
                            <span className="twgit-timeline-dot" style={{transform: `scale(${zoom / textZoom})`}} aria-hidden="true"/>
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
                {working !== undefined && lastIndex >= 0 &&
                    <div className="twgit-timeline-event" data-working-changes="" style={{left: workingAt, bottom: 48 * textZoom,
                        transform: `scale(${textZoom})`, transformOrigin: '0 0'}}>
                        <button type="button" className="twgit-timeline-point" ref={element => {points.current[ordered.length] = element;}}
                            aria-pressed={!selected} tabIndex={-1} disabled={busy || loading} title={`${labels.working}: ${working}`}
                            aria-label={`${labels.working}: ${working}`} onKeyDown={event => onKeyDown(event, ordered.length)} onClick={onWorkingChanges}>
                            <span className="twgit-timeline-dot" style={{transform: `scale(${zoom / textZoom})`}} aria-hidden="true"/>
                            <span className="twgit-timeline-subject" aria-hidden="true">{labels.working}</span>
                        </button>
                        <span className="twgit-timeline-date" aria-hidden="true"><span>{working}{labels.count}</span></span>
                    </div>}
                <div className="twgit-timeline-axis-breaks" style={{bottom: 48 * textZoom}} aria-hidden="true">
                    {beyond.left && <AxisBreak side="left"/>}
                    {beyond.right && <AxisBreak side="right"/>}
                </div>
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
        </div>}
    </section>;
}
