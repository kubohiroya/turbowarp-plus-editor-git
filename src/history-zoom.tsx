import React, {useLayoutEffect, useRef, useState} from 'react';
import {listenZoomGestures} from './zoom-gestures.js';

/**
 * Zooms only the external history graph, keeping its controls readable and the visible record anchored. The controls
 * show in the corner while the history has the pointer or the focus; Ctrl and the wheel, or a pinch, zoom as well.
 */
export function HistoryZoom({locale, children}: {locale: string; children: React.ReactNode}) {
    const labels = locale.startsWith('ja') ?
        {group: '履歴の拡大率', out: '履歴を縮小', in: '履歴を拡大'} :
        {group: 'History zoom', out: 'Zoom history out', in: 'Zoom history in'};
    const [zoom, setZoom] = useState(1);
    const zoomRef = useRef(1);
    const section = useRef<HTMLElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const anchor = useRef<{element: HTMLElement; scroller: Element; top: number} | null>(null);
    /** Keeps the row at `clientY` in place, or without it the selected one in view, else the first in view. */
    const change = (amount: number, clientY?: number) => {
        const next = Math.max(.5, Math.min(3, Math.round((zoomRef.current + amount) * 1000) / 1000));
        if (next === zoomRef.current) return;
        zoomRef.current = next;
        const root = content.current;
        // Several steps can come before the next layout: the first one has read the place.
        if (root && !anchor.current) {
            const view = root.ownerDocument.defaultView!;
            let scroller: Element | null = root.parentElement;
            while (scroller && !(scroller.scrollHeight > scroller.clientHeight &&
                /auto|scroll/.test(view.getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
            scroller ??= root.ownerDocument.scrollingElement;
            if (scroller) {
                const top = scroller === root.ownerDocument.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
                const bottom = top + (scroller === root.ownerDocument.scrollingElement ? view.innerHeight : scroller.clientHeight);
                const visible = [...root.querySelectorAll<HTMLElement>('[data-oid]')].filter(row => {
                    const bounds = row.getBoundingClientRect();
                    return bounds.bottom > top && bounds.top < bottom;
                });
                const row = clientY === undefined ? visible.find(row => row.matches('[aria-pressed="true"]')) ?? visible[0] :
                    visible.filter(row => row.getBoundingClientRect().top <= clientY).pop() ?? visible[0];
                if (row) anchor.current = {element: row, scroller, top: row.getBoundingClientRect().top};
            }
        }
        setZoom(next);
    };
    const handler = useRef(change);
    handler.current = change;
    useLayoutEffect(() => section.current ? listenZoomGestures(section.current, () => zoomRef.current,
        (amount, point) => handler.current(amount, point?.clientY)) : undefined, []);
    useLayoutEffect(() => {
        const saved = anchor.current;
        anchor.current = null;
        if (saved?.element.isConnected)
            saved.scroller.scrollTop += saved.element.getBoundingClientRect().top - saved.top;
    }, [zoom]);
    return <section className="twgit-history-zoom" aria-label={labels.group} ref={section}>
        <div className="twgit-history-zoom-content" ref={content} style={{zoom: Math.min(zoom, 1.25),
            '--twgit-history-geometry-scale': zoom / Math.min(zoom, 1.25)} as React.CSSProperties}>{children}</div>
        <div className="twgit-history-zoom-toolbar" role="group" aria-label={labels.group} data-zoomed={zoom !== 1 || undefined}>
            <button type="button" aria-label={labels.out} title={labels.out} disabled={zoom <= .5} onClick={() => change(-.25)}>−</button>
            <output aria-label={labels.group}>{Math.round(zoom * 100)}%</output>
            <button type="button" aria-label={labels.in} title={labels.in} disabled={zoom >= 3} onClick={() => change(.25)}>＋</button>
        </div>
    </section>;
}
