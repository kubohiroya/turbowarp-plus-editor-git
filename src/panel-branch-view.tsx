import React from 'react';
import type {BranchDeletion} from './branch-deletion.js';
import {askBranchName} from './branch-rename-dialog.js';
import type {BranchRename} from './branch-rename.js';
import {confirmGit} from './dialog-words.js';
import type {HistoryActionResult} from './history-graph-view.js';
import type {Labels} from './messages.js';
import type {BranchOperation} from './panel-branches.js';
import type {RemoteBranchDeletion} from './remote-branch.js';
import type {BranchRefs} from './repository.js';

export function branchPrompts(document: Document, locale: string, labels: Labels, report: (error: string) => void) {
    const remove = (deletion: BranchDeletion) => {
        const {name, oid, message, checked, containing, unmerged} = deletion;
        const words: Record<string, string> = {name, oid: oid.slice(0, 8), message, checked: checked.join(', '), containing: containing.join(', '),
            others: checked.filter(branch => !containing.includes(branch)).join(', '), count: String(unmerged)};
        const fill = (text: string) => text.replace(/\{(\w+)\}/g, (match, key) => words[key] ?? match);
        return confirmGit(document, locale, unmerged ? {title: labels.deleteBranchUnmergedTitle, message: fill(labels.deleteBranchUnmerged),
            confirmLabel: labels.deleteBranchUnmergedConfirm, destructive: true} :
            {title: labels.deleteBranchTitle, message: fill(words.others ? labels.deleteBranchMergedElsewhere : labels.deleteBranchMerged), confirmLabel: labels.deleteBranchConfirm,
                destructive: true});
    };
    const removeRemote = async (deletion: RemoteBranchDeletion): Promise<HistoryActionResult> => {
        const {name, oid, gone, pullRequests, checked, containing, unmerged} = deletion;
        // The local branch has the same name as the one on GitHub.
        const told = (branch: string) => branch === name ? labels.localBranchNamed.replace('{name}', () => name) : branch;
        const words: Record<string, string> = {name, repository: deletion.repository, oid: oid.slice(0, 8), message: deletion.message,
            checked: checked.map(told).join(', '), containing: containing.map(told).join(', '), count: String(unmerged),
            pulls: (pullRequests ?? []).map(pull => `#${pull.number}`).join(', ')};
        const fill = (...texts: (string | false)[]) => texts.filter(text => text !== false).join('\n\n')
            .replace(/\{(\w+)\}/g, (match, key) => words[key] ?? match);
        if (pullRequests?.length) {
            const error = fill(labels.remoteBranchUsed);
            report(error);
            return {done: false, error};
        }
        const coverage = unmerged ? labels.deleteRemoteBranchUnmerged : containing.length > 0 && labels.deleteRemoteBranchContained;
        if (!await confirmGit(document, locale, gone ? {title: labels.forgetRemoteBranchTitle, confirmLabel: labels.forgetRemoteBranchConfirm,
            message: fill(labels.forgetRemoteBranchMessage, coverage), destructive: true} :
            {title: labels.deleteRemoteBranchTitle, confirmLabel: labels.deleteRemoteBranchConfirm, destructive: true,
                message: fill(labels.deleteRemoteBranchMessage, coverage, pullRequests === null && labels.deleteRemoteBranchUnchecked,
                    labels.deleteRemoteBranchOthers)})) return {done: false};
        return {done: true};
    };
    return {
        switched: labels.switched, branchCreated: labels.branchCreated, remove, removeRemote,
        rename: (details: BranchRename) => askBranchName(document, details, labels),
        missing: () => confirmGit(document, locale, {title: labels.projectMissingTitle, message: labels.projectMissing,
            confirmLabel: labels.projectMissingConfirm})
    };
}

export function PanelBranches({snapshot, panelBusy, labels, deletable, newBranch, setNewBranch, switchAfterCreate,
    setSwitchAfterCreate, changeBranch, deleteBranch, renameBranch, deleteRemoteBranch}: {
    snapshot: BranchRefs; panelBusy: boolean; labels: Labels; deletable: string[];
    newBranch: string; setNewBranch(value: string): void; switchAfterCreate: boolean; setSwitchAfterCreate(value: boolean): void;
    changeBranch(operation: BranchOperation): void;
    deleteBranch(name: string): void; renameBranch(name: string): void; deleteRemoteBranch(name: string): void;
}) {
    return <section className="twgit-branches" aria-label={labels.branches}>
        <h3>{labels.branches}</h3>
        <ul>{snapshot.branches.map(name => <li key={name}><code>{name}</code>
            {name === snapshot.branch ? <small> · {labels.currentBranch}</small> :
                <><button type="button" disabled={panelBusy} aria-label={`${labels.switchTo}: ${name}`}
                    onClick={() => void changeBranch({kind: 'switchBranch', name})}>{labels.switchTo}</button>
                <button type="button" disabled={panelBusy} aria-label={labels.deleteBranchNamed.replace('{name}', () => name)}
                    onClick={() => void deleteBranch(name)}>{labels.deleteBranchItem}</button></>}
            <button type="button" disabled={panelBusy} aria-label={labels.renameBranchNamed.replace('{name}', () => name)}
                onClick={() => void renameBranch(name)}>{labels.renameBranchItem}</button>
        </li>)}</ul>
        {snapshot.head && <form onSubmit={event => {
            event.preventDefault();
            if (newBranch.trim()) void changeBranch({kind: 'createBranch', name: newBranch.trim(), checkout: switchAfterCreate});
        }}>
            <label>{labels.newBranch} <input value={newBranch} disabled={panelBusy}
                onChange={event => setNewBranch(event.currentTarget.value)}/></label>
            <label><input type="checkbox" checked={switchAfterCreate} disabled={panelBusy}
                onChange={event => setSwitchAfterCreate(event.currentTarget.checked)}/> {labels.switchAfterCreate}</label>
            <button type="submit" disabled={panelBusy || !newBranch.trim()}>{labels.createBranch}</button>
        </form>}
        {snapshot.originBranches.length > 0 && <>
            <h3>{labels.remoteBranches}</h3>
            <ul>{snapshot.originBranches.map(name => <li key={name}><code>origin/{name}</code>
                {snapshot.remoteBranches.includes(name) && <button type="button" disabled={panelBusy} aria-label={`${labels.createFromRemote}: origin/${name}`}
                    onClick={() => void changeBranch({kind: 'createBranch', name, fromRemote: true, checkout: true})}>
                    {labels.createFromRemote}</button>}
                {deletable.includes(name) && <button type="button" disabled={panelBusy}
                    aria-label={labels.deleteRemoteBranchNamed.replace('{name}', () => name)}
                    onClick={() => void deleteRemoteBranch(name)}>{labels.deleteBranchItem}</button>}</li>)}</ul>
        </>}
    </section>;
}
