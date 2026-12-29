import React, {useEffect, useRef, useState} from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {dialogWords} from './dialog-words.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {More} from './more.js';
import {originInput} from './origin-settings.js';
import {PanelIcon} from './panel-navigation.js';

const newRepositoryUrl = 'https://github.com/new';
export const originWords = (locale: string) => locale.startsWith('ja') ? {
    none: 'この作品には、まだ GitHub の送信先がありません。', noneList: '送信先を設定すると、まだ送っていないコミットを確認できます。', noneHint: '手元のコミットは、送信先がなくても残っています。',
    set: '送信先を設定…', change: '送信先を変更…', settings: '送信先の設定', detach: 'GitHub から切り離す…',
    setTitle: 'GitHub の送信先を設定', changeTitle: 'GitHub の送信先を変更', url: 'GitHub のリポジトリの URL',
    intro: 'この作品のコミットを送る、GitHub のリポジトリを1つ決めます。設定するだけでは、まだ何も送りません。',
    create: 'まだリポジトリがないときは', createLink: 'GitHub で新しいリポジトリを作る',
    createHint: 'README などを加えず、空のまま作り、できたページの URL をここに貼り付けます。',
    invalid: 'https://github.com/ユーザー名/リポジトリ名 の形の URL を入れてください。ほかのサイトや SSH の URL は使えません。',
    same: '今の送信先と同じです。', now: '今の送信先', next: '新しい送信先', other: 'GitHub 以外の送信先',
    changeNote: '前の送信先にあるコミットは消えません。前の送信先から取得した情報はこの作品から消えるので、変更した後に最新情報を取得してください。',
    unrelated: '別の履歴がすでにあるリポジトリには送れません。上書きもしません。',
    setAction: '送信先に設定', changeAction: '変更する',
    detachTitle: 'この作品を GitHub から切り離す', detachAction: '切り離す',
    detachMessage: '{name} を送信先から外します。手元のコミットと作品のファイル、GitHub 上のリポジトリは、どれも消えません。後から設定し直せます。',
    others: 'ほかのツールで加えたリモート（ここでは変えません）', done: 'GitHub の送信先を {name} に設定しました。',
    detached: 'この作品を GitHub から切り離しました。'
} : {
    none: 'This project has no destination on GitHub yet.', noneList: 'Set the destination to see the commits that are not there yet.', noneHint: 'Your commits are kept here without one.',
    set: 'Set Destination…', change: 'Change Destination…', settings: 'Destination settings', detach: 'Detach from GitHub…',
    setTitle: 'Set the GitHub destination', changeTitle: 'Change the GitHub destination', url: 'URL of the GitHub repository',
    intro: 'Choose the one GitHub repository that this project’s commits go to. Setting it does not send anything yet.',
    create: 'If there is no repository yet,', createLink: 'create one on GitHub',
    createHint: 'Create it empty, without a README, and paste the URL of its page here.',
    invalid: 'Enter a URL such as https://github.com/user/repository. Other sites and SSH addresses cannot be used.',
    same: 'This is the current destination.', now: 'Current destination', next: 'New destination', other: 'a destination outside GitHub',
    changeNote: 'Commits at the previous destination stay there. What was fetched from it leaves this project, so fetch after changing.',
    unrelated: 'A repository that already has a different history cannot be sent to. It is never overwritten.',
    setAction: 'Set Destination', changeAction: 'Change',
    detachTitle: 'Detach this project from GitHub', detachAction: 'Detach',
    detachMessage: 'Removes {name} as the destination. Your commits, the project’s files and the repository on GitHub all stay. You can set it again later.',
    others: 'Remotes added by other tools (not changed here)', done: 'The GitHub destination is now {name}.',
    detached: 'This project is detached from GitHub.'
};

/** The origin as shown: `owner/name`. Another address can hold a user name or a token, so it is only described. */
export const originName = (origin: string, locale: string) => gitHubRepositoryFromOrigin(origin) ?? originWords(locale).other;

export interface OriginSettingsProps {
    origin?: string; otherRemotes?: readonly string[]; locale: string; busy: boolean;
    /** Opens the dialog that asks for the address. */
    onEdit(): void;
    onDetach(): void;
}

/** Without an origin, the way to set it stands in place of sending; with one, changing it is folded. */
export function OriginSettings({origin, otherRemotes = [], locale, busy, onEdit, onDetach}: OriginSettingsProps) {
    const words = originWords(locale);
    const others = otherRemotes.length > 0 && <p className="twgit-origin-others">{words.others}: {otherRemotes.map((name, index) =>
        <React.Fragment key={name}>{index > 0 && ', '}<code>{name}</code></React.Fragment>)}</p>;
    return <div className="twgit-origin-settings">
        {origin ? <More label={words.settings}>
            <div className="twgit-origin-actions">
                <button type="button" disabled={busy} onClick={onEdit}>{words.change}</button>
                <button type="button" disabled={busy} onClick={onDetach}>{words.detach}</button>
            </div>
            {others}
        </More> : <>
            <p>{words.none}<br/><small>{words.noneHint}</small></p>
            <button type="button" className="twgit-primary" disabled={busy} onClick={onEdit}>{words.set}</button>
            {others}
        </>}
    </div>;
}

/** Shown outside the panel, whose button styles would reach the dialog's own. */
export function OriginDialog({origin, locale, onChange, onClose}: {
    origin?: string; locale: string; onChange(to: string): void; onClose(): void;
}) {
    const words = originWords(locale), dialog = dialogWords(locale);
    const [value, setValue] = useState('');
    const input = useRef<HTMLInputElement>(null);
    // After the frame has opened its dialog, which takes the focus.
    useEffect(() => {input.current?.focus();}, []);
    const next = originInput(value);
    const same = !!next && !!origin && originInput(origin)?.toLowerCase() === next.toLowerCase();
    const problem = value.trim() && !next ? words.invalid : same ? words.same : '';
    const submit = () => {if (next && !same) onChange(next);};
    return <PlusDialogFrame title={origin ? words.changeTitle : words.setTitle} closeLabel={dialog.close} onRequestClose={onClose}
        actions={<PlusDialogActions>
            <button type="button" data-dialog-action="cancel" onClick={onClose}>{dialog.cancel}</button>
            <button type="button" data-dialog-action="confirm" disabled={!next || same} onClick={submit}>
                {origin ? words.changeAction : words.setAction}</button>
        </PlusDialogActions>}>
        <form className="twgit-panel twgit-panel-embedded twgit-origin-dialog" onSubmit={event => {event.preventDefault(); submit();}}>
            <p>{words.intro}</p>
            <label>{words.url}
                <input type="url" value={value} ref={input} autoComplete="off" spellCheck={false} placeholder="https://github.com/user/repository"
                    aria-invalid={problem ? true : undefined} onChange={event => setValue(event.currentTarget.value)}/></label>
            <p className="twgit-origin-problem" role="status">{problem}</p>
            <p>{words.create} <a href={newRepositoryUrl} target="_blank" rel="noopener noreferrer">{words.createLink}<PanelIcon name="openWindow"/></a><br/>
                <small>{words.createHint}</small></p>
            {origin && <>
                <dl className="twgit-origin-change">
                    <div><dt>{words.now}</dt><dd>{originName(origin, locale)}</dd></div>
                    <div><dt>{words.next}</dt><dd>{next && !same ? originName(next, locale) : '—'}</dd></div>
                </dl>
                <p><small>{words.changeNote}</small></p>
            </>}
            <p><small>{words.unrelated}</small></p>
        </form>
    </PlusDialogFrame>;
}
