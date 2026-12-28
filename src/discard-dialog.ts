import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {labelsFor} from './messages.js';
import type {DiscardFile, DiscardPlan} from './discard-changes.js';

type Labels = ReturnType<typeof labelsFor>;
export const discardReason = (labels: Labels, reason: DiscardPlan['refused'][number]['reason']) => labels.discardReasons[reason];

/** Asks before changes are discarded, and separately before new files are deleted. Resolves `true` when all is confirmed. */
export async function confirmDiscard(document: Document, plan: DiscardPlan, labels: Labels) {
    const restored = plan.files.filter(file => file.head), created = plan.files.filter(file => !file.head);
    const refused = plan.refused.map(({path, reason}) => ({path, note: discardReason(labels, reason)}));
    if (restored.length && !await ask(document, labels, {title: labels.discardTitle, message: labels.discardMessage,
        confirm: labels.discardConfirm, files: restored, refused})) return false;
    return !created.length || ask(document, labels, {title: labels.discardNewTitle, message: labels.discardNewMessage,
        confirm: labels.discardNewConfirm, files: created, refused: restored.length ? [] : refused});
}

function ask(document: Document, labels: Labels, {title, message, confirm, files, refused}: {
    title: string; message: string; confirm: string; files: readonly DiscardFile[]; refused: readonly {path: string; note: string}[];
}) {
    const frame = createPlusDialog(document, {title, closeLabel: labels.close, className: 'twgit-change-review'});
    const paragraph = (text: string) => Object.assign(document.createElement('p'), {textContent: text});
    const list = (items: readonly {path: string; before?: string; note?: string}[]) => {
        const element = document.createElement('ul');
        for (const {path, before, note} of items) {
            const item = document.createElement('li');
            item.append(before ? before + ' ' : '', Object.assign(document.createElement('code'), {textContent: path}), note ? ' ' + note : '');
            element.append(item);
        }
        return element;
    };
    frame.body.append(paragraph(message), list(files.map(({path, head, worktree}) =>
        ({path, before: !head ? labels.added : !worktree ? labels.deleted : labels.modified}))));
    if (refused.length) frame.body.append(paragraph(labels.discardSkipped), list(refused));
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
