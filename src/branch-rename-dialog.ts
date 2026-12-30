import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import {branchNameProblem, type BranchRename} from './branch-rename.js';
import type {labelsFor} from './messages.js';

/** Asks for the new name of a branch and tells what happens to it on GitHub. Resolves `null` when cancelled. */
export function askBranchName(document: Document, rename: BranchRename, labels: ReturnType<typeof labelsFor>) {
    const frame = createPlusDialog(document, {title: labels.renameBranchTitle, closeLabel: labels.close, className: 'twgit-branch-rename'});
    const form = document.createElement('form');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.value = rename.name;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    label.append(labels.renameBranchLabel.replace('{name}', () => rename.name), input);
    const problem = document.createElement('p');
    problem.className = 'twgit-origin-problem';
    problem.setAttribute('role', 'status');
    const note = document.createElement('p');
    const {destination} = rename;
    note.textContent = destination.kind === 'none' ? labels.renameBranchLocal :
        (destination.kind === 'kept' ? labels.renameBranchKept : labels.renameBranchApart).replace('{remote}', () => destination.remote);
    form.append(label, problem, note);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = labels.cancel;
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.textContent = labels.renameBranchConfirm;
    let chosen: string | null = null;
    const check = () => {
        const name = input.value.trim();
        const code = !name || name === rename.name ? null : branchNameProblem(rename.name, name, rename.branches);
        problem.textContent = code ? labels[code] : '';
        input.setAttribute('aria-invalid', String(code !== null));
        apply.disabled = !name || name === rename.name || code !== null;
        return apply.disabled ? null : name;
    };
    const submit = () => {
        const name = check();
        if (name === null) return;
        chosen = name;
        frame.close();
    };
    input.oninput = check;
    form.onsubmit = event => {event.preventDefault(); submit();};
    cancel.onclick = () => frame.close();
    apply.onclick = submit;
    check();
    frame.body.append(form);
    frame.actions(dialogAction(cancel, 'cancel'), dialogAction(apply, 'confirm'));
    return new Promise<string | null>(resolve => {
        frame.dialog.addEventListener('close', () => {
            frame.dialog.remove();
            resolve(chosen);
        }, {once: true});
        frame.showModal();
        input.focus();
        input.select();
    });
}
