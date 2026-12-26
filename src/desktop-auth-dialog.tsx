import React, {useState} from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {deviceCodeTitle} from './device-code-dialog.js';
import {dialogWords} from './dialog-words.js';

export type DesktopAuthOptions =
    | {method: 'github-app'}
    | {method: 'fine-grained-pat'; remember: boolean}
    | {method: 'git-credential-helper'; login: string};
export type DesktopAuthMethod = DesktopAuthOptions['method'];
type FormMethod = Exclude<DesktopAuthMethod, 'github-app'>;

const en = {
    'fine-grained-pat': 'Authenticate with an access token', 'git-credential-helper': 'Authenticate with the credentials saved in Git',
    connect: 'Connect',
    tokenHelp: 'Uses a token you created on GitHub. Press “{action}”, then enter the token in the dialog that opens.',
    createToken: 'Create a fine-grained token on GitHub',
    tokenCaution: 'Limit the token to this repository and to the Contents permission (read and write if you send changes), and set an expiration date. Never show the token to anyone.',
    reviewTokenCaution: 'Limit the token to this repository and to the Contents and Pull requests permissions (Pull requests: read and write), and set an expiration date. Never show the token to anyone.',
    remember: 'Save the token on this device', restore: 'Connect with the saved token',
    credentialHelp: 'Uses the GitHub credentials that Git on this device already has saved. Enter the account they belong to.',
    credentialCaution: 'After you press “{action}”, a dialog asks whether these credentials may be used.',
    login: 'GitHub account name'
};
const ja: typeof en = {
    'fine-grained-pat': 'アクセストークンで認証する', 'git-credential-helper': 'Git に保存済みの認証情報で認証する',
    connect: '接続',
    tokenHelp: 'GitHub で作ったトークンを使います。「{action}」を押し、次に開くダイアログにトークンを入力してください。',
    createToken: 'GitHub で Fine-grained トークンを作成する',
    tokenCaution: 'トークンの対象はこのリポジトリだけ、権限は Contents だけ（変更を送るなら読み書き）にし、有効期限を付けてください。トークンは他人に見せないでください。',
    reviewTokenCaution: 'トークンの対象はこのリポジトリだけ、権限は Contents と Pull requests（Pull requests は読み書き）だけにし、有効期限を付けてください。トークンは他人に見せないでください。',
    remember: 'この端末にトークンを保存する', restore: '保存したトークンで接続',
    credentialHelp: 'この端末の Git にすでに保存されている、GitHub の認証情報を使います。その GitHub アカウント名を入力してください。',
    credentialCaution: '「{action}」を押すと、この認証情報を使ってよいかを確認するダイアログが開きます。',
    login: 'GitHub アカウント名'
};

/** Names the button that starts a method, and the dialog that button opens. */
export function desktopAuthTitle(locale: string, method: DesktopAuthMethod) {
    return method === 'github-app' ? deviceCodeTitle(locale) : (locale.startsWith('ja') ? ja : en)[method];
}

/** What a method other than the device code needs from the user before it connects. */
export function DesktopAuthDialog({method, locale, disabled, error, reviewLabel, onConnect, onRestore, onClose}: {
    method: FormMethod; locale: string; disabled: boolean; error?: string;
    /** Set when connecting also grants sending reviews: the name of that consent. */
    reviewLabel?: string;
    onConnect(auth: DesktopAuthOptions): void; onRestore?(): void; onClose(): void;
}) {
    const words = locale.startsWith('ja') ? ja : en;
    const [login, setLogin] = useState('');
    const [remember, setRemember] = useState(false);
    const action = reviewLabel ?? words.connect;
    const token = method === 'fine-grained-pat';
    const ready = !disabled && (token || !!login.trim());
    const connect = () => {
        if (ready) onConnect(token ? {method: 'fine-grained-pat', remember} : {method: 'git-credential-helper', login: login.trim()});
    };
    return <PlusDialogFrame title={words[method]} closeLabel={dialogWords(locale).close} onRequestClose={onClose}
        actions={<PlusDialogActions>
            {/* Only a token can be saved: the device code flow and Git's credentials never are. */}
            {token && onRestore && <button type="button" disabled={disabled} onClick={onRestore}>{words.restore}</button>}
            <button type="button" data-dialog-action="confirm" disabled={!ready} onClick={connect}>{action}</button>
        </PlusDialogActions>}>
        <div className="twgit-panel twgit-panel-embedded twgit-auth-content">
            <p>{token ? words.tokenHelp.replace('{action}', action) : words.credentialHelp}</p>
            {token ? <>
                <p><a href="https://github.com/settings/personal-access-tokens/new" target="_blank"
                    rel="noopener noreferrer">{words.createToken}</a></p>
                <label><input type="checkbox" checked={remember} disabled={disabled}
                    onChange={event => setRemember(event.currentTarget.checked)}/> {words.remember}</label>
            </> : <label>{words.login} <input type="text" value={login} maxLength={100} autoComplete="off" data-initial-focus=""
                disabled={disabled} onChange={event => setLogin(event.currentTarget.value)}
                onKeyDown={event => {if (event.key === 'Enter' && !event.nativeEvent.isComposing) connect();}}/></label>}
            <p className="twgit-auth-caution">{!token ? words.credentialCaution.replace('{action}', action) :
                reviewLabel ? words.reviewTokenCaution : words.tokenCaution}</p>
            {error && <p className="twgit-error" role="alert">{error}</p>}
        </div>
    </PlusDialogFrame>;
}
