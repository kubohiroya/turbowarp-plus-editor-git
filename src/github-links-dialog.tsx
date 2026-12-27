import React, {useEffect, useState} from 'react';
import {PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {gitHubRepositoryFromOrigin} from './github-pull-requests.js';
import {branchOnGitHub, gitHubLinks} from './github-links.js';
import type {GitHubLinkGroup, GitHubLinkId, GitHubLinkSource} from './github-links.js';
import {PanelIcon} from './panel-navigation.js';
import type {Repository} from './repository.js';

type Words = {
    title: string; close: string; loading: string; noRepository: string; noRemote: string; notSent: string;
    admin: string; note: string; help: string; helpFor(label: string): string;
    groups: Record<GitHubLinkGroup, string>;
    links: Record<GitHubLinkId, readonly [label: string, description: string]>;
};
const ja: Words = {
    title: 'GitHub のページを開く', close: '閉じる', loading: 'リポジトリを確認中…',
    noRepository: 'Git のある作品フォルダを開くと、その作品のページも並びます。',
    noRemote: 'この作品のリポジトリには、GitHub のリモートがありません。',
    notSent: '今のブランチを GitHub に送ると、プルリクエストの作成ページも開けます。',
    admin: '管理者',
    note: 'GitHub の画面が新しいタブで開きます。「管理者」のページは、リポジトリの管理者でないと「404」と表示されます。',
    help: '使い方', helpFor: label => `「${label}」の使い方`,
    groups: {develop: '作品を開発する', publish: '公開して配る', settings: 'リポジトリの設定', account: 'アカウント'},
    links: {
        code: ['リポジトリ', '送ったファイルと README を見る'],
        issues: ['Issue', 'やることや不具合の一覧'],
        newIssue: ['Issue を書く', 'やることや不具合を新しく記録する'],
        pulls: ['プルリクエスト', '変更の提案とレビューの一覧'],
        newPull: ['今のブランチからプルリクエストを作る', '送ったコミットを確かめて提案する'],
        actions: ['Actions', '自動検査の結果とログ'],
        releases: ['リリース', '版ごとの配布ファイルと説明'],
        pages: ['Pages の設定', 'Web サイトの公開元と URL'],
        wiki: ['Wiki', '遊び方や設定資料をまとめる。無効のときはリポジトリが開く'],
        settings: ['基本設定', '名前、公開範囲、Wiki や Issue の有効・無効'],
        access: ['共同編集者', '一緒に作る人を招待する'],
        rules: ['ブランチのルール', 'main に入れる前のレビューや検査を必須にする'],
        actionsSettings: ['Actions の設定', '自動検査の実行と権限'],
        license: ['ライセンスを追加', 'GitHub 上でコミットするので、済んだら変更を取り込む（pull）'],
        newRepository: ['新しいリポジトリを作る', '名前と公開範囲を決める'],
        sshKeys: ['SSH 鍵', '外部の Git から接続するための公開鍵を登録する'],
        education: ['学生・教員向けの特典', 'GitHub Education の申請と確認']
    }
};
const en: Words = {
    title: 'Open GitHub pages', close: 'Close', loading: 'Reading the repository…',
    noRepository: 'Open a project folder with Git to list the pages of its repository too.',
    noRemote: 'This project’s repository has no GitHub remote.',
    notSent: 'Send the current branch to GitHub to open the page that creates its pull request.',
    admin: 'Admin',
    note: 'GitHub opens in a new tab. Pages marked “Admin” show “404” unless you administer the repository.',
    help: 'How to use', helpFor: label => `How to use “${label}”`,
    groups: {develop: 'Develop the project', publish: 'Publish and share', settings: 'Repository settings', account: 'Account'},
    links: {
        code: ['Repository', 'The files you sent, and the README'],
        issues: ['Issues', 'Tasks and bugs'],
        newIssue: ['Write an issue', 'Record a new task or bug'],
        pulls: ['Pull requests', 'Proposed changes and their reviews'],
        newPull: ['Create a pull request from the current branch', 'Check the commits you sent and propose them'],
        actions: ['Actions', 'Results and logs of automatic checks'],
        releases: ['Releases', 'Files and notes for each version'],
        pages: ['Pages settings', 'The website’s publishing source and URL'],
        wiki: ['Wiki', 'Collect instructions and design notes. Opens the repository while the wiki is off'],
        settings: ['General settings', 'Name, visibility, and turning Wiki or Issues on and off'],
        access: ['Collaborators', 'Invite people to work with you'],
        rules: ['Branch rules', 'Require reviews or checks before changes reach main'],
        actionsSettings: ['Actions settings', 'Which checks may run, and their permissions'],
        license: ['Add a license', 'This commits on GitHub, so pull the change afterwards'],
        newRepository: ['Create a repository', 'Choose its name and visibility'],
        sshKeys: ['SSH keys', 'Register a public key to connect from external Git'],
        education: ['Student and teacher benefits', 'Apply for GitHub Education and check its status']
    }
};
const wordsFor = (locale: string) => locale.startsWith('ja') ? ja : en;
export const gitHubLinksTitle = (locale: string) => wordsFor(locale).title;

/** A license file at the repository's root. `undefined` when the folder could not be read. */
async function hasLicense(root: FileSystemDirectoryHandle) {
    for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'COPYING']) {
        try {
            await root.getFileHandle(name);
            return true;
        } catch (error) {
            if ((error as DOMException)?.name !== 'NotFoundError') return undefined;
        }
    }
    return false;
}

async function readSource(repository: Repository): Promise<GitHubLinkSource> {
    // An unsent branch still names the branch it would track, with an unknown relation to it.
    const {origin, trackingBranch, upstream} = await repository.readSummary();
    return {repository: gitHubRepositoryFromOrigin(origin),
        branch: upstream.state === 'unknown' ? undefined : branchOnGitHub(trackingBranch),
        licensed: await hasLicense(repository.root)};
}

/** Links to the GitHub pages of the panel's repository, each with a line on what it is for and where to learn it. */
export function GitHubLinksDialog({locale, repository, onClose}: {
    locale: string; repository: Repository | null; onClose(): void;
}) {
    const words = wordsFor(locale);
    const [read, setRead] = useState<{of: Repository; source: GitHubLinkSource}>();
    useEffect(() => {
        if (!repository) return;
        let current = true;
        const show = (source: GitHubLinkSource) => {if (current) setRead({of: repository, source});};
        // A branch or license that cannot be read only hides its own link; the origin alone gives the others.
        readSource(repository).catch(async () => ({repository: gitHubRepositoryFromOrigin(await repository.readOrigin())}))
            .then(show, () => show({repository: null}));
        return () => {current = false;};
    }, [repository]);
    const source = !repository ? {repository: null} : read?.of === repository ? read.source : undefined;
    return <PlusDialogFrame title={words.title} closeLabel={words.close} onRequestClose={onClose}>
        <div className="twgit-panel twgit-panel-embedded twgit-github-links">
            {!source ? <p role="status">{words.loading}</p> : <>
                <p>{source.repository ? <strong>{source.repository}</strong> : repository ? words.noRemote : words.noRepository}</p>
                <p className="twgit-github-links-note">{words.note}</p>
                {source.repository && !source.branch && <p className="twgit-github-links-note">{words.notSent}</p>}
                {gitHubLinks(source, locale).map(({group, links}) => <section key={group}>
                    <h3>{words.groups[group]}</h3>
                    <ul>{links.map(({id, url, help, admin}) => {
                        const [label, description] = words.links[id];
                        return <li key={id} data-github-link={id}>
                            <div>
                                <a href={url} target="_blank" rel="noopener noreferrer">{label}<PanelIcon name="openWindow"/></a>
                                {admin && <span className="twgit-github-links-admin">{words.admin}</span>}
                                <span className="twgit-github-links-description">{description}</span>
                            </div>
                            <a className="twgit-github-links-help" href={help} target="_blank" rel="noopener noreferrer"
                                aria-label={words.helpFor(label)}>{words.help}</a>
                        </li>;
                    })}</ul>
                </section>)}
            </>}
        </div>
    </PlusDialogFrame>;
}
