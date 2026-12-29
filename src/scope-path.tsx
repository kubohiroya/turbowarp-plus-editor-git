import React from 'react';

/**
 * Names what the lower half shows as a part of a part: the branch, the commit chosen on its timeline (or the changes
 * not committed yet), and the item chosen in that commit's list. It stays when the timeline is folded.
 */
export function ScopePath({label, branch, commit, item, onCommit}: {
    label: string;
    /** Left out while it is not known which branch has the commit. */
    branch?: string; commit: React.ReactNode; item?: string | null;
    /** Goes back from one item to the whole commit. */
    onCommit?(): void;
}) {
    return <nav className="twgit-scope-path" aria-label={label}><ol>
        {branch !== undefined && <li data-scope="branch"><span>{branch}</span></li>}
        <li data-scope="commit" aria-current={item ? undefined : 'location'}>{item && onCommit ?
            <button type="button" onClick={onCommit}>{commit}</button> : <span>{commit}</span>}</li>
        {item && <li data-scope="item" aria-current="location"><span>{item}</span></li>}
    </ol></nav>;
}
