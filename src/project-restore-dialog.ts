import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {labelsFor} from './messages.js';
import type {ProjectRestorePlan} from './project-version.js';

export function confirmProjectRestore(document: Document, plan: ProjectRestorePlan, labels: ReturnType<typeof labelsFor>) {
    const frame = createPlusDialog(document, {title: labels.historyRestoreVersion, closeLabel: labels.close,
        className: 'twgit-change-review'});
    const description = document.createElement('p');
    description.textContent = (plan.folder ? labels.restoreSummary : labels.restoreSummaryRoot).replace('{folder}', () => plan.folder)
        .replace('{branch}', () => plan.branch).replace('{oid}', () => plan.oid.slice(0, 12));
    const list = document.createElement('ul');
    const prefix = plan.folder ? plan.folder.length + 1 : 0;
    for (const {path, before, after} of plan.changes) {
        const item = document.createElement('li');
        const name = document.createElement('code');
        name.textContent = path.slice(prefix);
        item.append((!before ? labels.added : !after ? labels.deleted : labels.modified) + ' ', name);
        list.append(item);
    }
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = labels.cancel;
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.textContent = labels.restoreConfirm;
    let restore = false;
    cancel.onclick = () => frame.close();
    apply.onclick = () => {restore = true; frame.close();};
    frame.body.append(description, list);
    frame.actions(dialogAction(cancel, 'cancel'), dialogAction(apply, 'confirm'));
    return new Promise<boolean>(resolve => {
        frame.dialog.addEventListener('close', () => {
            frame.dialog.remove();
            resolve(restore);
        }, {once: true});
        frame.showModal();
        cancel.focus();
    });
}
