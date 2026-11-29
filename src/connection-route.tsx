import React, {useState} from 'react';
import type {GitAuthState, GitConnectionMode} from '@kubohiroya/turbowarp-plus-editor-auth';
import {PanelIcon} from './panel-navigation.js';

const routeIcons = {
    account: 'M32 29a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM12 55v-5a20 20 0 0 1 40 0v5Z',
    browser: 'M8 15h37v30H8ZM3 49h47l4 6H1ZM23 7h38v29H23ZM23 15h38M28 11h.1m4 0h.1m4 0h.1',
    fortress: 'M9 55V10h7v7h8v-7h7v14h10V10h7v7h8v-7h7v45ZM9 30h54M27 55V43a9 9 0 0 1 18 0v12M17 35v5m38-5v5',
    cloud: 'M16 49a12 12 0 0 1-2-24 18 18 0 0 1 34-7 15 15 0 0 1 1 31Z'
} as const;

function RouteIcon({name}: {name: keyof typeof routeIcons}) {
    return <svg viewBox="0 0 72 64" width="80" height="72" aria-hidden="true" focusable="false">
        <path d={routeIcons[name]} fill="none" stroke="currentColor" strokeWidth="3"
            strokeLinecap="round" strokeLinejoin="round"/>
    </svg>;
}

function AccountAvatar({login}: {login: string}) {
    const [failed, setFailed] = useState(false);
    return failed ? <RouteIcon name="account"/> :
        <img data-git-account-avatar="" src={`https://github.com/${encodeURIComponent(login)}.png?size=128`}
            alt="" width="64" height="64" referrerPolicy="no-referrer" onError={() => setFailed(true)}/>;
}

/** The host exposes one end-to-end authentication state, not separate reachability results for each hop. */
export function ConnectionRoute({state, mode, repository, projectName, proxyOrigin, locale}: {
    state: GitAuthState; mode?: GitConnectionMode; repository?: string | null; projectName?: string;
    proxyOrigin?: string; locale: string;
}) {
    const ja = locale.startsWith('ja');
    const account = state.status === 'connected' ? state.account : null;
    return <div className="twgit-connection-route-viewport">
        <ol className="twgit-connection-route" data-auth-state={state.status}
            aria-label={ja ? 'GitHub の認証経路' : 'GitHub authentication route'}>
            <li className="twgit-connection-node">
                <span className="twgit-connection-node-caption">{ja ? 'GitHubアカウント' : 'GitHub account'}</span>
                <div className="twgit-connection-node-icon">
                    {account ? <AccountAvatar key={account.login} login={account.login}/> : <RouteIcon name="account"/>}
                </div>
                <strong>{account?.login ?? (ja ? '未認証' : 'Not signed in')}</strong>
            </li>
            <li className="twgit-connection-node">
                <span className="twgit-connection-node-caption">{ja ? 'Webブラウザー内の作品フォルダ' : 'Project folder in this browser'}</span>
                <div className="twgit-connection-node-icon"><RouteIcon name="browser"/></div>
                <strong className="twgit-connection-folder"><span aria-hidden="true">📁</span>
                    <span>{projectName || repository?.split('/')[1] || (ja ? '作品フォルダ' : 'Project folder')}</span>
                </strong>
            </li>
            <li className="twgit-connection-node" title={proxyOrigin}>
                <span className="twgit-connection-node-caption">{ja ? '認証の中継' : 'Authentication relay'}</span>
                <div className="twgit-connection-node-icon"><RouteIcon name="fortress"/></div>
                <strong>{mode === 'desktop' ? (ja ? 'Desktop ローカル' : 'Desktop local') : 'Cloudflare'}</strong>
            </li>
            <li className="twgit-connection-node">
                <span className="twgit-connection-node-caption">{ja ? 'GitHubリポジトリ' : 'GitHub repository'}</span>
                <div className="twgit-connection-node-icon"><RouteIcon name="cloud"/></div>
                {repository ? <a className="twgit-connection-repository" href={`https://github.com/${repository}`}
                    target="_blank" rel="noopener noreferrer">
                    <PanelIcon name="repository"/><span>{repository}</span>
                </a> : <strong>{ja ? '未設定' : 'Not configured'}</strong>}
            </li>
        </ol>
    </div>;
}
