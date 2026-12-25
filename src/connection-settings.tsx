import React, {useEffect, useRef, useState} from 'react';
import type {GitAuthState, GitConnectionMode as Mode} from '@kubohiroya/turbowarp-plus-editor-auth';
import type {GetRemoteSession, RemoteOperation} from './remote-operations.js';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {PanelIcon} from './panel-navigation.js';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {dialogWords} from './dialog-words.js';
import {reviewLabelsFor} from './messages.js';
import {ConnectionRoute} from './connection-route.js';

type DesktopAuthOptions =
    | {method: 'github-app'}
    | {method: 'fine-grained-pat'; remember: boolean}
    | {method: 'git-credential-helper'; login: string};
type DesktopAuthMethod = DesktopAuthOptions['method'];

export interface GitConnectionSettings {
    openAccountSettings?(locale: string): void;
    modes: readonly Mode[];
    getView(): {
        mode: Mode | null;
        state: GitAuthState;
        proxyOrigin?: string;
        write?: boolean;
        /** Whether the connection was made with the grant to send pull request reviews. */
        review?: boolean;
        authorization?: {url: string; userCode?: string};
    };
    select(mode: Mode): Promise<void>;
    connect(remote: string, write?: boolean, review?: boolean, auth?: DesktopAuthOptions): Promise<void>;
    getDesktopAuthMethods?(remote?: string): Promise<readonly DesktopAuthMethod[]>;
    canRestoreDesktop?: boolean;
    restoreDesktop?(remote: string, write?: boolean, review?: boolean): Promise<void>;
    refresh(): Promise<void>;
    disconnect(): Promise<void>;
    getSession?: GetRemoteSession;
}

const en = {
    title: 'GitHub connection settings', repositoryTitle: 'Repository GitHub connection', mode: 'Default connection mode',
    repositoryMode: 'Connection mode', repository: 'Repository', nextConnection: 'Applies the next time you connect.',
    desktop: 'Desktop local', cloudflare: 'Cloudflare', proxy: 'Proxy', account: 'Account',
    'disconnected': 'Disconnected', 'connecting': 'Waiting for GitHub', 'connected': 'Connected',
    'reauth-required': 'Sign in again', connect: 'Connect to GitHub', connectAction: 'Connect', open: 'Open GitHub authorization',
    check: 'Check connection', disconnect: 'Disconnect', noRemote: 'Choose a repository with a GitHub HTTPS origin.',
    unavailable: 'No GitHub connection is configured.',
    error: 'GitHub connection failed. Retry using the selected connection.',
    invalid: 'The selected repository needs a GitHub HTTPS origin.',
    authMethod: 'Authentication method', 'github-app': 'GitHub App (device code)',
    'fine-grained-pat': 'Fine-grained personal access token', 'git-credential-helper': 'Saved Git credentials',
    noDesktopMethod: 'No Desktop authentication method is available for this repository.',
    login: 'GitHub account name', remember: 'Save the token on this device',
    tokenHelp: 'Create a fine-grained token', nativeToken: 'Enter the token in the Desktop dialog.',
    restore: 'Restore saved Desktop connection', noSaved: 'There is no saved Desktop connection.',
    deviceCodeHelp: 'Only enter the code shown here. Never enter a code someone sent you.',
    revokeApp: 'Manage GitHub App authorizations',
    pullHint: 'Apply GitHub changes to the current local branch and working files.',
    allowPush: 'Allow sending to GitHub (push)', sync: 'Sync with GitHub', localBranch: 'Current local branch', detached: 'Detached HEAD', fetch: 'Update remote refs (fetch)', pull: 'Update local branch and files (pull)', push: 'Send current branch (push)'
};
const ja: typeof en = {
    title: 'GitHub 接続設定', repositoryTitle: 'リポジトリの GitHub 接続', mode: '既定の接続方式',
    repositoryMode: '接続方式', repository: 'リポジトリ', nextConnection: '次回の接続から適用します。',
    desktop: 'Desktop ローカル', cloudflare: 'Cloudflare', proxy: 'プロキシ', account: 'アカウント',
    'disconnected': '未接続', 'connecting': 'GitHub の認証待ち', 'connected': '接続済み',
    'reauth-required': '再認証が必要', connect: 'GitHub に接続', connectAction: '接続', open: 'GitHub の認証を開く',
    check: '接続を確認', disconnect: '切断', noRemote: 'GitHub の HTTPS リモート origin があるリポジトリを選択してください。',
    unavailable: 'GitHub 接続先が設定されていません。',
    error: 'GitHub 接続に失敗しました。選択中の方式で再試行してください。',
    invalid: '選択したリポジトリには GitHub の HTTPS リモート origin が必要です。',
    authMethod: '認証方式', 'github-app': 'GitHub App（デバイスコード）',
    'fine-grained-pat': 'Fine-grained 個人アクセストークン', 'git-credential-helper': '手元の Git の認証情報',
    noDesktopMethod: 'このリポジトリで利用できる Desktop の認証方式がありません。',
    login: 'GitHub アカウント名', remember: 'この端末にトークンを保存する',
    tokenHelp: 'Fine-grained トークンを作成する', nativeToken: 'トークンは Desktop のダイアログに入力します。',
    restore: '保存済みの Desktop 接続を復元', noSaved: '保存済みの Desktop 接続がありません。',
    deviceCodeHelp: 'この画面に表示されたコードだけを入力してください。他人から届いたコードは入力しないでください。',
    revokeApp: 'GitHub App の承認を管理',
    pullHint: 'GitHub の変更を、現在のローカルブランチと作業ファイルに反映します。',
    allowPush: 'GitHub に送ることを許可する（push）', sync: 'GitHub と同期', localBranch: '現在のローカルブランチ', detached: 'ブランチ未選択', fetch: 'リモートの情報を更新（fetch）', pull: '手元のブランチとファイルを更新（pull）', push: '現在のブランチを送る（push）'
};

const connectionStatusIcons: Record<GitAuthState['status'], string> = {
    disconnected: '🔴', connecting: '🟡', connected: '🟢', 'reauth-required': '🟠'
};

export function connectionStateLabel(locale: string, status: GitAuthState['status']) {
    return (locale.startsWith('ja') ? ja : en)[status];
}

export function GitHubConnectionIcon({status}: {status: GitAuthState['status']}) {
    return <span className="twgit-connection-icon" aria-hidden="true">
        <PanelIcon name="github"/><span className="twgit-connection-badge" data-git-connection-state={status}/>
    </span>;
}

// The host opts into the public relay at build time. Never derive it from repository content.
declare const __TW_PLUS_PUBLIC_GIT_PROXY_ORIGIN__: string | null;
export function publicReadOrigin(settings?: GitConnectionSettings) {
    if (!settings?.getSession || !settings.modes.includes('cloudflare') ||
        typeof __TW_PLUS_PUBLIC_GIT_PROXY_ORIGIN__ === 'undefined') return undefined;
    const {mode, state} = settings.getView();
    if (mode === 'desktop' || state.status === 'connecting' || state.status === 'connected') return undefined;
    return __TW_PLUS_PUBLIC_GIT_PROXY_ORIGIN__ || undefined;
}

const preferenceKey = 'tw-plus-github-connection-mode';
const temporaryModes = new WeakMap<Window, Mode>();

export function preferredMode(view: Window, modes: readonly Mode[]): Mode | undefined {
    let saved = temporaryModes.get(view);
    if (saved === undefined) {
        try {
            const value = view.localStorage.getItem(preferenceKey);
            if (value === 'desktop' || value === 'cloudflare') saved = value;
        } catch {
            // Storage can be unavailable on the host origin.
        }
    }
    return saved && modes.includes(saved) ? saved : modes[0];
}

export function GitConnectionPreferences({view, modes, locale, onClose}: {
    view: Window; modes: readonly Mode[]; locale: string; onClose(): void;
}) {
    const labels = locale.startsWith('ja') ? ja : en;
    const [mode, setMode] = useState(() => preferredMode(view, modes));
    return <PlusDialogFrame title={labels.title} closeLabel={dialogWords(locale).close} onRequestClose={onClose}>
        <div className="twgit-panel twgit-panel-embedded twgit-connection-content">
            {mode ? <>
                <label>{labels.mode} <select value={mode} onChange={event => {
                    const choice = event.currentTarget.value as Mode;
                    setMode(choice);
                    try {
                        view.localStorage.setItem(preferenceKey, choice);
                        temporaryModes.delete(view);
                    } catch {
                        temporaryModes.set(view, choice);
                    }
                }}>
                    {modes.map(choice => <option key={choice} value={choice}>{labels[choice]}</option>)}
                </select></label>
                <p>{labels.nextConnection}</p>
            </> : <p>{labels.unavailable}</p>}
        </div>
    </PlusDialogFrame>;
}

export function ConnectionSettings({view, settings, locale, readOrigin, projectName, reviewRequest, busy, setBusy, onChange, onClose}: {
    view: Window; settings: GitConnectionSettings; locale: string; readOrigin?: () => Promise<string | undefined>;
    projectName?: string;
    reviewRequest?: {remote: string; write: boolean};
    busy: boolean; setBusy(busy: boolean): void; onChange(): void; onClose(): void;
}) {
    const labels = locale.startsWith('ja') ? ja : en;
    const [error, setError] = useState<'error' | 'invalid' | 'noSaved' | null>(null);
    const [methods, setMethods] = useState<readonly DesktopAuthMethod[] | null>(null);
    const [method, setMethod] = useState<DesktopAuthMethod>('github-app');
    const [origin, setOrigin] = useState<string | null | undefined>(undefined);
    const [login, setLogin] = useState('');
    const [remember, setRemember] = useState(false);
    const [openedAuthorization, setOpenedAuthorization] = useState<string | null>(null);
    const closeWhenConnected = useRef(settings.getView().state.status === 'connecting');
    const pendingPopup = useRef<Window | null>(null);
    const authorizationPopup = useRef<Window | null>(null);
    const active = useRef(true);
    useEffect(() => {active.current = true; return () => {
        active.current = false;
        pendingPopup.current?.close();
    };}, []);
    const run = async (action: () => Promise<void>) => {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {await action();} catch (failure) {
            const code = (failure as Error).message;
            if (active.current) setError(code === 'INVALID_REMOTE' ? 'invalid' : code === 'NO_SAVED_CONNECTION' ? 'noSaved' : 'error');
        } finally {
            setBusy(false);
            onChange();
        }
    };
    const {mode: sessionMode, state, proxyOrigin, authorization} = settings.getView();
    const mode = state.status === 'connected' || state.status === 'connecting' ? sessionMode : preferredMode(view, settings.modes);
    useEffect(() => {
        if (state.status === 'connected' && closeWhenConnected.current && !busy && !error) onClose();
    }, [state.status, busy, error]);
    useEffect(() => {
        if (!mode || state.status !== 'connecting' || busy || error) return;
        const timer = view.setTimeout(() => {
            if (authorizationPopup.current?.closed) {
                authorizationPopup.current = null;
                setOpenedAuthorization(null);
            }
            void run(settings.refresh);
        }, 1500);
        return () => view.clearTimeout(timer);
    }, [mode, state.status, busy, error, settings, view]);
    const repository = origin && gitHubRepositoryFromOrigin(origin);
    useEffect(() => {
        let current = true;
        setOrigin(undefined);
        void Promise.resolve(readOrigin?.()).then(remote => {
            if (current) setOrigin(remote?.startsWith('https://github.com/') ? remote : null);
        }, () => {if (current) setOrigin(null);});
        return () => {current = false;};
    }, [readOrigin]);
    useEffect(() => {
        if (mode !== 'desktop' || !origin) return;
        let current = true;
        setMethods(null);
        async function load(remote: string) {
            const available: readonly DesktopAuthMethod[] = settings.getDesktopAuthMethods ?
                await settings.getDesktopAuthMethods(remote) : ['github-app'];
            if (!current) return;
            setMethods(available);
            setMethod(choice => available.includes(choice) ? choice : available[0] ?? 'github-app');
        }
        void load(origin).catch(() => {
            if (current) {
                setMethods([]);
                setError('error');
            }
        });
        return () => {current = false;};
    }, [mode, origin, settings]);

    const auth: DesktopAuthOptions = method === 'fine-grained-pat' ? {method, remember} :
        method === 'git-credential-helper' ? {method, login: login.trim()} : {method};
    const review = !!reviewRequest;
    const write = reviewRequest?.write ?? true;
    const consent = reviewLabelsFor(locale);
    const locked = busy || state.status === 'connecting' ||
        (state.status === 'connected' && (!review || settings.getView().review === true));
    const desktopReady = mode !== 'desktop' || !!methods?.includes(method);
    const withRemote = (action: (remote: string) => Promise<void>) => run(async () => {
        const remote = await readOrigin?.();
        if (!remote || remote !== origin || (reviewRequest && reviewRequest.remote !== remote)) throw new Error('INVALID_REMOTE');
        if (mode && sessionMode !== mode) await settings.select(mode);
        await action(remote);
    });
    const connect = () => {
        if (locked) return;
        closeWhenConnected.current = true;
        setOpenedAuthorization(null);
        // Reserve the tab before any await, while the button's user activation is available.
        let popup: Window | null = null;
        if (mode === 'cloudflare') {
            try {
                popup = view.open('about:blank', '_blank');
                if (popup) popup.opener = null;
            } catch { /* Keep the manual link available when the host blocks popups. */ }
        }
        pendingPopup.current = popup;
        let navigated = false;
        return withRemote(async remote => {
            if (mode === 'desktop') await settings.connect(remote, write, review, auth);
            else await settings.connect(remote, write, review);
            const link = settings.getView().authorization;
            if (active.current && popup && !popup.closed && link) {
                popup.location.replace(link.url);
                authorizationPopup.current = popup;
                navigated = true;
                setOpenedAuthorization(link.url);
            }
        }).finally(() => {
            if (!navigated) popup?.close();
            if (pendingPopup.current === popup) pendingPopup.current = null;
        });
    };
    const restore = () => withRemote(async remote => {
        closeWhenConnected.current = true;
        await settings.restoreDesktop?.(remote, write, review);
    });
    const connected = !!mode && state.status === 'connected' && !review;
    // The action row holds only the step this dialog is for. Disconnecting changes the connection shown in the body,
    // so its button sits beside that status instead.
    const actions = mode && settings.modes.length > 0 && <PlusDialogActions>
        <button type="button" data-dialog-action="confirm" aria-label={review ? consent.allowReview : labels.connect}
            disabled={locked || !repository || !desktopReady ||
                (mode === 'desktop' && auth.method === 'git-credential-helper' && !auth.login)} onClick={connect}>
            {review ? consent.allowReview : labels.connectAction}</button>
    </PlusDialogActions>;
    return <PlusDialogFrame title={labels.repositoryTitle} closeLabel={dialogWords(locale).close} size="large"
        onRequestClose={onClose} actions={actions || undefined}>
        <div className="twgit-panel twgit-panel-embedded twgit-connection-content twgit-connection-visual">
            {review && <p>{consent.needsGrant}</p>}
            {settings.modes.length > 0 && <p className="twgit-connection-status" data-git-connection-state="" role="status">
                <span aria-hidden="true">{connectionStatusIcons[state.status]}</span> {labels[state.status]}
            </p>}
            {mode && settings.modes.length > 0 && <button type="button" className="twgit-connection-disconnect"
                disabled={busy || state.status === 'disconnected'} onClick={() => void run(settings.disconnect)}>{labels.disconnect}</button>}
            {!settings.modes.length ? <p>{labels.unavailable}</p> : <>
                <ConnectionRoute state={state} mode={mode ?? undefined} repository={repository} locale={locale}
                    projectName={projectName} proxyOrigin={sessionMode === mode ? proxyOrigin : undefined}/>
                {origin === null && <p>{labels.noRemote}</p>}
                {mode === 'desktop' && methods && <>
                    {methods.length === 0 && <p>{labels.noDesktopMethod}</p>}
                    {methods.length > 0 && (methods.length > 1 || methods[0] !== 'github-app') &&
                        <label>{labels.authMethod} <select value={method} disabled={locked}
                            onChange={event => setMethod(event.currentTarget.value as DesktopAuthMethod)}>
                            {methods.map(choice => <option key={choice} value={choice}>{labels[choice]}</option>)}
                        </select></label>}
                    {methods.includes(method) && method === 'fine-grained-pat' && !connected && <>
                        <p>{labels.nativeToken} <a href="https://github.com/settings/personal-access-tokens/new" target="_blank"
                            rel="noopener noreferrer">{labels.tokenHelp}</a></p>
                        <label><input type="checkbox" checked={remember} disabled={locked}
                            onChange={event => setRemember(event.currentTarget.checked)}/> {labels.remember}</label>
                    </>}
                    {methods.includes(method) && method === 'git-credential-helper' && !connected &&
                        <label>{labels.login} <input type="text" value={login} maxLength={100} autoComplete="off"
                            disabled={locked} onChange={event => setLogin(event.currentTarget.value)}/></label>}
                </>}
                {mode && <>
                    {mode === 'desktop' && settings.canRestoreDesktop && !connected &&
                        <button disabled={locked || !repository} onClick={restore}>{labels.restore}</button>}
                    {authorization && <>
                        {(authorization.userCode || authorization.url !== openedAuthorization) &&
                            <p>{authorization.userCode && <code>{authorization.userCode} </code>}
                                <a href={authorization.url} target="_blank" rel="noopener noreferrer">{labels.open}</a></p>}
                        {authorization.userCode && <p>{labels.deviceCodeHelp} <a href="https://github.com/settings/apps/authorizations"
                            target="_blank" rel="noopener noreferrer">{labels.revokeApp}</a></p>}
                    </>}
                </>}
            </>}
            {error && <p className="twgit-error" role="alert">{labels[error]}</p>}
        </div>
    </PlusDialogFrame>;
}

export function GitHubSync({settings, locale, branch, busy, runOperation, syncStatus}: {
    settings: GitConnectionSettings; locale: string; branch: string | null | undefined; busy: boolean;
    runOperation(operation: RemoteOperation): Promise<void>;
    syncStatus?: {state: string; text: string; title: string};
}) {
    const {mode, state, write} = settings.getView();
    if (!settings.getSession || !mode || state.status !== 'connected') return null;
    const labels = locale.startsWith('ja') ? ja : en;
    return <div className="twgit-sync" role="group" aria-label={labels.sync}><strong>{labels.sync}</strong>
        <span className="twgit-sync-branch">{labels.localBranch}: {branch ? <code>{branch}</code> : labels.detached}</span>
        {(['fetch', 'pull', 'push'] as const).map(operation =>
        <button key={operation} type="button" title={operation === 'pull' ? labels.pullHint : undefined} disabled={busy || (operation === 'push' && !write)}
            onClick={() => void runOperation(operation)}>{labels[operation]}</button>)}
        {syncStatus && <span data-git-upstream={syncStatus.state} title={syncStatus.title}>{syncStatus.text}</span>}
    </div>;
}
