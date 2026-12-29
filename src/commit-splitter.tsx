import React, {useLayoutEffect, useRef, useState} from 'react';

export function CommitSplitter({value, onChange, locale, controls}: {
    value: number; onChange(value: number): void; locale: string; controls: string;
}) {
    const element = useRef<HTMLDivElement>(null);
    const latest = useRef({value, onChange});
    latest.current = {value, onChange};
    const [bounds, setBounds] = useState({min: 0, max: 100, height: 1});
    const drag = useRef<{pointer: number; y: number; value: number; height: number} | null>(null);
    const clamp = (next: number) => Math.max(bounds.min, Math.min(bounds.max, next));
    const japanese = locale.startsWith('ja');
    const label = japanese ? 'コミット履歴と編集領域のサイズ変更' : 'Resize commit history and editor';
    useLayoutEffect(() => {
        const handle = element.current;
        const parent = handle?.parentElement;
        const view = handle?.ownerDocument.defaultView;
        if (!handle || !parent || !view) return;
        const measure = () => {
            if (!parent.clientHeight) return;
            const minimum = (sibling: Element | null) => sibling ? parseFloat(view.getComputedStyle(sibling).minHeight) || 0 : 0;
            const top = minimum(handle.previousElementSibling);
            let bottom = 0;
            for (let next = handle.nextElementSibling; next; next = next.nextElementSibling) bottom += minimum(next);
            const height = Math.max(parent.clientHeight - handle.offsetHeight, top + bottom, 1);
            const min = top / height * 100, max = (height - bottom) / height * 100;
            setBounds(previous => previous.min === min && previous.max === max && previous.height === height ?
                previous : {min, max, height});
            const next = Math.max(min, Math.min(max, latest.current.value));
            if (next !== latest.current.value) latest.current.onChange(next);
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(parent);
        observer?.observe(handle);
        return () => observer?.disconnect();
    }, []);
    return <div ref={element} className="twgit-commit-splitter" role="separator" tabIndex={0}
        aria-label={label} aria-orientation="horizontal" aria-controls={controls}
        aria-valuemin={Math.round(bounds.min)} aria-valuemax={Math.round(bounds.max)} aria-valuenow={Math.round(value)}
        aria-valuetext={japanese ? `履歴 ${Math.round(value)}%、編集 ${Math.round(100 - value)}%` :
            `History ${Math.round(value)}%, editor ${Math.round(100 - value)}%`}
        title={japanese ? 'ドラッグまたは上下キーで調整。ダブルクリックで初期比率に戻す。' :
            'Drag or use arrow keys to resize. Double-click to reset.'}
        onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {pointer: event.pointerId, y: event.clientY, value, height: bounds.height};
        }} onPointerMove={event => {
            const start = drag.current;
            if (start?.pointer === event.pointerId)
                onChange(clamp(start.value + (event.clientY - start.y) / start.height * 100));
        }} onPointerUp={event => {
            if (drag.current?.pointer !== event.pointerId) return;
            drag.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
        }} onPointerCancel={() => {drag.current = null;}} onLostPointerCapture={() => {drag.current = null;}}
        onDoubleClick={() => onChange(clamp(100 / 3))}
        onKeyDown={event => {
            const step = event.shiftKey ? 1 : 5;
            const next = event.key === 'ArrowUp' ? value - step : event.key === 'ArrowDown' ? value + step :
                event.key === 'Home' ? bounds.min : event.key === 'End' ? bounds.max : undefined;
            if (next === undefined) return;
            event.preventDefault();
            onChange(clamp(next));
        }}><span aria-hidden="true"/></div>;
}
