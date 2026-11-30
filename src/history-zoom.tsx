import React, {useLayoutEffect, useRef, useState} from 'react';

/** Zoom only the external history graph, keeping its controls readable and the visible record anchored. */
export function HistoryZoom({locale, children}: {locale: string; children: React.ReactNode}) {
    const labels = locale.startsWith('ja') ?
        {group: '履歴の拡大率', out: '履歴を縮小', in: '履歴を拡大'} :
        {group: 'History zoom', out: 'Zoom history out', in: 'Zoom history in'};
    const [zoom, setZoom] = useState(1);
    const content = useRef<HTMLDivElement>(null);
    const anchor = useRef<{element: HTMLElement; scroller: Element; top: number} | null>(null);
    const change = (amount: number) => {
        const root = content.current;
        if (root) {
            const view = root.ownerDocument.defaultView!;
            let scroller: Element | null = root.parentElement;
            while (scroller && !(scroller.scrollHeight > scroller.clientHeight &&
                /auto|scroll/.test(view.getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
            scroller ??= root.ownerDocument.scrollingElement;
            if (scroller) {
                const viewportTop = scroller === root.ownerDocument.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
                const bottom = viewportTop + (scroller === root.ownerDocument.scrollingElement ? view.innerHeight : scroller.clientHeight);
                const top = Math.max(viewportTop, root.parentElement?.querySelector('.twgit-history-zoom-toolbar')?.getBoundingClientRect().bottom ?? viewportTop);
                const visible = [...root.querySelectorAll<HTMLElement>('[data-oid]')].filter(row => {
                    const bounds = row.getBoundingClientRect();
                    return bounds.bottom > top && bounds.top < bottom;
                });
                const row = visible.find(row => row.matches('[aria-pressed="true"]')) ?? visible[0];
                if (row) anchor.current = {element: row, scroller, top: row.getBoundingClientRect().top};
            }
        }
        setZoom(value => Math.max(.5, Math.min(3, Math.round((value + amount) * 100) / 100)));
    };
    useLayoutEffect(() => {
        const saved = anchor.current;
        anchor.current = null;
        if (saved?.element.isConnected)
            saved.scroller.scrollTop += saved.element.getBoundingClientRect().top - saved.top;
    }, [zoom]);
    return <section className="twgit-history-zoom" aria-label={labels.group}>
        <div className="twgit-history-zoom-toolbar" role="group" aria-label={labels.group}>
            <button type="button" aria-label={labels.out} title={labels.out} disabled={zoom <= .5} onClick={() => change(-.25)}>−</button>
            <output aria-label={labels.group}>{Math.round(zoom * 100)}%</output>
            <button type="button" aria-label={labels.in} title={labels.in} disabled={zoom >= 3} onClick={() => change(.25)}>＋</button>
        </div>
        <div className="twgit-history-zoom-content" ref={content} style={{zoom: Math.min(zoom, 1.25),
            '--twgit-history-geometry-scale': zoom / Math.min(zoom, 1.25)} as React.CSSProperties}>{children}</div>
    </section>;
}
