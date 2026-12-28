import React, {useEffect, useRef, useState} from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {dialogWords} from './dialog-words.js';

const en = {
    title: 'Authenticate with a GitHub device code',
    instruction: 'Open the GitHub authorization page and enter this code.',
    approving: 'Waiting for GitHub…', retry: 'Page didn’t open?', reopen: 'Open GitHub again',
    code: 'Device code', loading: 'Getting a code from GitHub…',
    copy: 'Copy device code', copied: 'Copied the device code.', copyFailed: 'Could not copy. Select the code and copy it manually.',
    waiting: 'Waiting for your approval on GitHub. This closes automatically once you approve.',
    caution: 'Only enter the code shown here. Never enter a code someone sent you.',
    revokeApp: 'Manage GitHub App authorizations', open: 'Open the GitHub authorization page'
};
const ja: typeof en = {
    title: 'GitHubのデバイスコードで認証する',
    instruction: 'GitHubの認証画面を開き、次のコードを入力してください。',
    approving: 'GitHub での承認待ち…', retry: '認証画面が開かない場合', reopen: 'GitHub をもう一度開く',
    code: 'デバイスコード', loading: 'GitHub からコードを取得しています…',
    copy: 'デバイスコードをコピー', copied: 'デバイスコードをコピーしました。', copyFailed: 'コピーできませんでした。コードを選択してコピーしてください。',
    waiting: 'GitHub での承認を待っています。承認が終わると、この画面は自動で閉じます。',
    caution: 'この画面に表示されたコードだけを入力してください。他人から届いたコードは入力しないでください。',
    revokeApp: 'GitHub App の承認を管理', open: 'GitHubの認証画面を開く'
};

const wordsFor = (locale: string) => locale.startsWith('ja') ? ja : en;

/** The button that opens the dialog carries the dialog's title. */
export const deviceCodeTitle = (locale: string) => wordsFor(locale).title;

/** Shows the device code in boxes like the ones on GitHub's page. Without `authorization` the boxes are empty. */
export function DeviceCodeDialog({view, locale, authorization, onClose}: {
    view: Window; locale: string; authorization?: {url: string; userCode?: string}; onClose(): void;
}) {
    const words = wordsFor(locale);
    const openButton = useRef<HTMLButtonElement>(null);
    const userCode = authorization?.userCode;
    const [waiting, setWaiting] = useState(false);
    const openPage = () => {
        if (!authorization || !openButton.current || openButton.current.disabled) return;
        // Guard even a second activation before React commits. A noopener window can return null on success.
        openButton.current.disabled = true;
        setWaiting(true);
        try {
            view.open(authorization.url, '_blank', 'noopener,noreferrer');
        } catch {
            openButton.current.disabled = false;
            setWaiting(false);
        }
    };
    const [copyResult, setCopyResult] = useState<{code: string; status: 'copied' | 'copyFailed'}>();
    const copyCode = async (code: string) => {
        try {
            await view.navigator.clipboard.writeText(code);
            setCopyResult({code, status: 'copied'});
        } catch {setCopyResult({code, status: 'copyFailed'});}
    };
    const copied = !!userCode && copyResult?.code === userCode && copyResult.status === 'copied';
    // The button is disabled until the code arrives, so the frame cannot focus it when it opens.
    useEffect(() => {if (userCode) openButton.current?.focus();}, [userCode]);
    return <PlusDialogFrame title={words.title} closeLabel={dialogWords(locale).close} onRequestClose={onClose}
        actions={<PlusDialogActions>
            <button type="button" ref={openButton} data-dialog-action="confirm" disabled={!authorization || waiting}
                aria-busy={!authorization || waiting} onClick={openPage}>
                {(!authorization || waiting) && <span className="twgit-auth-spinner" aria-hidden="true"/>}
                {waiting ? words.approving : words.open}
            </button>
        </PlusDialogActions>}>
        <div className="twgit-panel twgit-panel-embedded twgit-auth-content">
            <p>{words.instruction}</p>
            <div className="twgit-device-code-row">
                <p className="twgit-device-code" role="img" aria-label={userCode ? `${words.code} ${userCode}` : words.loading}>
                    {/* Inline boxes, not flex items: selecting them copies the code on one line. */}
                    {[...(userCode ?? '\u00a0\u00a0\u00a0\u00a0-\u00a0\u00a0\u00a0\u00a0')].map((character, index) =>
                        <span key={index} className={character === '-' ? undefined : 'twgit-device-code-box'}>{character}</span>)}
                </p>
                {/* The label keeps its space under the check mark, so the row does not move. The button still copies again. */}
                <button type="button" className="twgit-device-code-copy" data-copied={copied || undefined} aria-label={words.copy}
                    title={copied ? words.copied : undefined} disabled={!userCode}
                    onClick={() => {if (userCode) void copyCode(userCode);}}>
                    <span>{words.copy}</span>
                    {copied && <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false">
                        <path d="m3 8.5 3.5 3.5L13 4.5" fill="none" stroke="currentColor" strokeWidth="2"
                            strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>}
                </button>
            </div>
            <p className="twgit-device-code-copy-status" role="status">
                {copyResult && copyResult.code === userCode ? words[copyResult.status] : null}</p>
            <p role="status">{userCode ? words.waiting : words.loading}</p>
            {waiting && <details>
                <summary>{words.retry}</summary>
                <a href={authorization?.url} target="_blank" rel="noopener noreferrer">{words.reopen}</a>
            </details>}
            <p className="twgit-auth-caution">{words.caution}</p>
            <p><a href="https://github.com/settings/apps/authorizations" target="_blank"
                rel="noopener noreferrer">{words.revokeApp}</a></p>
        </div>
    </PlusDialogFrame>;
}
