import {createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {labelsFor} from './messages.js';
import {dialogWords} from './dialog-words.js';
import {mergePlanPathLabel, type MergePlan} from './merge-plan.js';
import type {prepareMergeCommit} from './merge-plan-commit.js';
import {createMergePlanTestSummary, type MergePlanTestResult} from './merge-plan-tests.js';

let nextForm = 0;

export function confirmMergeCommit(document: Document, locale: string, title: string, plan: MergePlan,
    changes: Awaited<ReturnType<typeof prepareMergeCommit>>, labels: ReturnType<typeof labelsFor>, result: MergePlanTestResult | null) {
    const ja = locale.startsWith('ja');
    const headingText = ja ? 'マージコミットを確認' : 'Review merge commit';
    const frame = createPlusDialog(document, {title: headingText, closeLabel: dialogWords(locale).close,
        className: 'twgit-change-review'});
    const summary = document.createElement('p');
    // The repository's root folder has no name worth showing.
    summary.textContent = plan.folder ? `${title} · ${plan.folder}` : title;
    const parents = document.createElement('p');
    const {current, incoming} = plan.inputs;
    parents.textContent = `${incoming.name} @ ${incoming.oid.slice(0, 12)} → ${current.name} @ ${current.oid.slice(0, 12)}`;
    const content = document.createElement('p');
    const contentId = document.createElement('code');
    contentId.className = 'twgit-merge-content-id';
    contentId.textContent = plan.contentId;
    content.append(ja ? '内容ID ' : 'Content ID ', contentId);
    const list = document.createElement('ul');
    for (const {relative, before, after} of changes) {
        const row = document.createElement('li');
        const path = document.createElement('code');
        path.textContent = mergePlanPathLabel(relative);
        row.append((!before ? labels.added : !after ? labels.deleted : labels.modified) + ' ', path);
        list.append(row);
    }
    if (!changes.length) {
        const row = document.createElement('li');
        row.textContent = ja ? 'ファイルの変更なし。2つの親を持つコミットを作成します。' :
            'The files match the current branch. The merge commit will record both parents.';
        list.append(row);
    }
    const form = document.createElement('form');
    form.id = `twgit-merge-commit-${++nextForm}`;
    const label = document.createElement('label');
    const message = document.createElement('input');
    message.value = `Merge ${incoming.name} into ${current.name}`;
    message.required = true;
    label.append(labels.commitLabel + ' ', message);
    form.append(label);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = labels.cancel;
    const apply = document.createElement('button');
    apply.type = 'submit';
    apply.setAttribute('form', form.id);
    apply.textContent = ja ? 'マージコミットを作成' : 'Create merge commit';
    frame.body.append(summary, parents, content, createMergePlanTestSummary(document, locale, result), list, form);
    frame.actions(dialogAction(cancel, 'cancel'), dialogAction(apply, 'confirm'));
    let applied = false;
    cancel.onclick = () => frame.close();
    form.onsubmit = event => {
        event.preventDefault();
        applied = true;
        frame.close();
    };
    return new Promise<string | undefined>(resolve => {
        frame.dialog.addEventListener('close', () => {
            frame.dialog.remove();
            resolve(applied ? message.value : undefined);
        }, {once: true});
        frame.showModal();
        cancel.focus();
    });
}
