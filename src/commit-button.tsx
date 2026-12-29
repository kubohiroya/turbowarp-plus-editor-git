import React, {useEffect, useRef, useState} from 'react';

let nextId = 0;

/** The filled button of the commit form, with a menu that changes what it does: add a commit, or correct the last one. */
export function CommitButton({amending, ready, busy, canAmend, labels, onMode}: {
    amending: boolean; ready: boolean; busy: boolean; canAmend: boolean;
    labels: {commitButton: string; amendButton: string; commitMode: string; amendHelp: string};
    onMode(amend: boolean): void;
}) {
    const [open, setOpen] = useState(false);
    const [id] = useState(() => `twgit-commit-mode-${++nextId}`);
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        if (open) root.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
    }, [open]);
    const close = () => {
        setOpen(false);
        trigger.current?.focus();
    };
    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
        }
        const items = [...root.current!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
        const index = items.indexOf(event.target as HTMLElement);
        const target = {ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1}[event.key];
        if (target === undefined) return;
        event.preventDefault();
        items[(target + items.length) % items.length].focus();
    };
    const label = amending ? labels.amendButton : labels.commitButton;
    return <div className="twgit-commit-button" ref={root} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
    }}>
        <button className="twgit-primary" type="submit" disabled={!ready}>{label}</button>
        {canAmend && <button className="twgit-commit-mode" type="button" ref={trigger} disabled={busy} aria-haspopup="menu" aria-expanded={open}
            aria-controls={open ? id : undefined} aria-label={labels.commitMode} title={labels.commitMode}
            onClick={() => setOpen(value => !value)} onKeyDown={event => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                event.preventDefault();
                setOpen(true);
            }}><span aria-hidden="true">▾</span></button>}
        {open && <div id={id} className="twgit-commit-modes" role="menu" aria-label={labels.commitMode} onKeyDown={onKeyDown}>
            {[false, true].map(amend => <button key={String(amend)} type="button" role="menuitemradio" tabIndex={-1} aria-checked={amend === amending} aria-label={amend ? labels.amendButton : undefined}
                aria-describedby={amend ? `${id}-help` : undefined} onClick={() => {
                    close();
                    if (amend !== amending) onMode(amend);
                }}>{amend ? labels.amendButton : labels.commitButton}{amend && <small id={`${id}-help`}>{labels.amendHelp}</small>}</button>)}
        </div>}
    </div>;
}
