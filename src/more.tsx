import React, {useEffect, useState} from 'react';

// React 16 hosts have no useId.
let nextId = 0;

/** What a step does not need, behind ▶. It unfolds when `open` turns true, and only the person folds it again. */
export function More({label, open = false, children}: {label: string; open?: boolean; children: React.ReactNode}) {
    const [shown, setShown] = useState(open);
    const [id] = useState(() => `twgit-more-${++nextId}`);
    useEffect(() => {if (open) setShown(true);}, [open]);
    return <div className="twgit-more">
        <button type="button" className="twgit-disclosure" aria-expanded={shown} aria-controls={id}
            onClick={() => setShown(value => !value)}>{label}</button>
        <div id={id} hidden={!shown}>{children}</div>
    </div>;
}
