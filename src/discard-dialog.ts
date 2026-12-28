import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {labelsFor} from './messages.js';
import type {DiscardFile, DiscardPlan} from './discard-changes.js';
import type {DiscardUndo, ProjectDiscardPlan} from './discard-project.js';

type Labels = ReturnType<typeof labelsFor>;
export const discardReason = (labels: Labels, reason: DiscardPlan['refused'][number]['reason']) => labels.discardReasons[reason];

interface Item {name: string; before?: string; note?: string; plain?: boolean}
interface Question {title: string; message: string; confirm: string; items: readonly Item[]; notes?: readonly string[]; skipped?: readonly Item[]}

const fileItems = (labels: Labels, files: readonly Pick<DiscardFile, 'path' | 'head' | 'worktree'>[]): Item[] => files.map(({path, head, worktree}) =>
    ({name: path, before: !head ? labels.added : !worktree ? labels.deleted : labels.modified}));

/** Asks before changes are discarded, and separately before new files are deleted. Resolves `true` when all is confirmed. */
export async function confirmDiscard(document: Document, plan: DiscardPlan, labels: Labels) {
    const restored = plan.files.filter(file => file.head), created = plan.files.filter(file => !file.head);
    const skipped = plan.refused.map(({path, reason}) => ({name: path, note: discardReason(labels, reason)}));
    if (restored.length && !await ask(document, labels, {title: labels.discardTitle, message: labels.discardMessage,
        confirm: labels.discardConfirm, items: fileItems(labels, restored), skipped})) return false;
    return !created.length || ask(document, labels, {title: labels.discardNewTitle, message: labels.discardNewMessage,
        confirm: labels.discardNewConfirm, items: fileItems(labels, created), skipped: restored.length ? [] : skipped});
}

/** Asks before the project goes back to the last commit: all of it, by file, or only `rows`, named as in the change list. */
export function confirmProjectDiscard(document: Document, plan: ProjectDiscardPlan, labels: Labels,
    rows?: readonly {label: string; status: 'added' | 'removed' | 'updated'}[]) {
    const status = {added: labels.added, removed: labels.deleted, updated: labels.modified};
    const notes = [...plan.definitions.length ? [labels.discardDefinitions.replace('{names}', () => plan.definitions.join(', '))] : [],
        ...plan.addedExtensions ? [labels.discardExtensions] : [], labels.discardKept];
    return ask(document, labels, rows ? {title: labels.discardTitle, message: labels.discardRowsMessage, confirm: labels.discardConfirm,
        items: rows.map(row => ({name: row.label, before: status[row.status], plain: true})), notes} :
        {title: labels.discardProjectTitle, message: labels.discardProjectMessage, confirm: labels.discardProjectConfirm,
            items: fileItems(labels, plan.files), notes});
}

export function confirmDiscardUndo(document: Document, undo: DiscardUndo, labels: Labels) {
    return ask(document, labels, {title: labels.discardUndoTitle, message: labels.discardUndoMessage, confirm: labels.discardUndoConfirm,
        items: undo.files.map(({path, before, after}) => ({name: path, before: !before ? labels.deleted : !after ? labels.added : labels.modified}))});
}

function ask(document: Document, labels: Labels, {title, message, confirm, items, notes = [], skipped = []}: Question) {
    const frame = createPlusDialog(document, {title, closeLabel: labels.close, className: 'twgit-change-review'});
    const paragraph = (text: string) => Object.assign(document.createElement('p'), {textContent: text});
    const list = (entries: readonly Item[]) => {
        const element = document.createElement('ul');
        for (const {name, before, note, plain} of entries) {
            const item = document.createElement('li');
            item.append(before ? before + ' ' : '', plain ? name : Object.assign(document.createElement('code'), {textContent: name}), note ? ' ' + note : '');
            element.append(item);
        }
        return element;
    };
    frame.body.append(paragraph(message), list(items), ...notes.map(paragraph));
    if (skipped.length) frame.body.append(paragraph(labels.discardSkipped), list(skipped));
    const cancel = Object.assign(document.createElement('button'), {type: 'button', textContent: labels.cancel});
    const apply = Object.assign(document.createElement('button'), {type: 'button', textContent: confirm});
    let confirmed = false;
    cancel.onclick = () => frame.close();
    apply.onclick = () => {confirmed = true; frame.close();};
    frame.actions(dialogAction(cancel, 'cancel'), dialogAction(apply, 'confirm'));
    return new Promise<boolean>(resolve => {
        frame.dialog.addEventListener('close', () => {
            frame.dialog.remove();
            resolve(confirmed);
        }, {once: true});
        frame.showModal();
        cancel.focus();
    });
}
