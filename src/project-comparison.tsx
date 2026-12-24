import React, {useEffect, useRef} from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {keepDialogInView, rememberView} from './dialog-viewport.js';
import {dialogWords} from './dialog-words.js';
import {render, unmountComponentAtNode} from 'react-dom';
import {ProjectSourceComparison} from './project-source-review.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';

/** One comparison of two project.source.json texts, shown under its own heading. */
export interface ProjectComparisonSection {
    title: string;
    before: string | null;
    after: string | null;
    /** Starts with the first changed code open. */
    expandFirst?: boolean;
}
export interface ProjectComparisonAction {
    id: string;
    label: string;
}
export interface ProjectComparisonOptions {
    title: string;
    description?: string;
    /** Notes shown after the description, such as edits the comparison cannot show. */
    notes?: readonly string[];
    sections: readonly ProjectComparisonSection[];
    /** The first action is the one the dialog focuses. Closing the dialog or pressing Escape chooses none. */
    actions: readonly ProjectComparisonAction[];
    /** The tooltip and accessible name of the X button that closes the dialog. By default, "Close" in the locale. */
    closeLabel?: string;
    renderBlock: ProjectBlockRenderer;
    locale?: string;
}
export interface ProjectComparisonDialogProps extends ProjectComparisonOptions {
    onChoose(action: string | null): void;
}

/** A modal that lays project comparisons side by side in sections and asks the user to choose an action. */
export function ProjectComparisonDialog({title, description, notes = [], sections, actions, closeLabel,
    renderBlock, locale = 'en', onChoose}: ProjectComparisonDialogProps) {
    const body = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const dialog = body.current?.closest('dialog');
        return dialog ? keepDialogInView(dialog) : undefined;
    }, []);
    // The first action loses the least, so it takes the focus; the last is the main one, drawn on the right.
    return <PlusDialogFrame title={title} closeLabel={closeLabel ?? dialogWords(locale).close} size="full"
        className="twgit-comparison" onRequestClose={() => onChoose(null)} actions={<PlusDialogActions>
            {actions.map((action, index) => <button key={action.id} type="button"
                data-initial-focus={index === 0 ? '' : undefined}
                data-dialog-action={index === actions.length - 1 && actions.length > 1 ? 'confirm' : undefined}
                data-twgit-action={action.id} onClick={() => onChoose(action.id)}>{action.label}</button>)}
        </PlusDialogActions>}>
        <div ref={body} className="twgit-panel twgit-panel-embedded twgit-comparison-body">
            {description && <p>{description}</p>}
            {notes.map(note => <p key={note} role="note">{note}</p>)}
            {sections.map(section => <section key={section.title} aria-label={section.title} data-twgit-comparison="">
                <h3>{section.title}</h3>
                <ProjectSourceComparison before={section.before} after={section.after} expandFirst={section.expandFirst}
                    renderBlock={renderBlock} locale={locale}/>
            </section>)}
        </div>
    </PlusDialogFrame>;
}

/** Shows {@link ProjectComparisonDialog} and resolves with the chosen action's id, or `null` when it is closed. */
export function openProjectComparison(document: Document, options: ProjectComparisonOptions): Promise<string | null> {
    const root = document.createElement('div');
    document.body.append(root);
    const restoreView = rememberView(document);
    return new Promise(resolve => {
        const choose = (action: string | null) => {
            unmountComponentAtNode(root);
            root.remove();
            restoreView();
            resolve(action);
        };
        render(<ProjectComparisonDialog {...options} onChoose={choose}/>, root);
    });
}
