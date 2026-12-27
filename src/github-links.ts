/** The pages of GitHub the editor links to. Building the list reads nothing from GitHub and holds no credentials. */
export type GitHubLinkId = 'code' | 'issues' | 'newIssue' | 'pulls' | 'newPull' | 'actions' |
    'releases' | 'pages' | 'wiki' | 'settings' | 'access' | 'rules' | 'actionsSettings' | 'license' |
    'newRepository' | 'sshKeys' | 'education';
export type GitHubLinkGroup = 'develop' | 'publish' | 'settings' | 'account';
export interface GitHubLink {
    id: GitHubLinkId;
    url: string;
    /** Where the page's use is explained. */
    help: string;
    /** GitHub shows the page to the repository's administrators only, and answers others with "404". */
    admin?: true;
}
export interface GitHubLinkSource {
    /** `owner/name`, or `null` without a GitHub remote. */
    repository: string | null;
    /** The current branch's name on GitHub. Left out while the branch has not been sent there. */
    branch?: string;
    /** Whether the repository's folder has a license file. Adding one is offered only when it is known to be missing. */
    licensed?: boolean;
}

const site = 'https://github.com';
const encodePath = (value: string) => value.split('/').map(encodeURIComponent).join('/');

/** The page of a repository, such as `releases` or `settings/pages`. */
export const gitHubPage = (repository: string, page = '') =>
    `${site}/${encodePath(repository)}${page && `/${page}`}`;

/** The branch on GitHub that a tracking branch such as `origin/12-neko-walk` stands for. */
export const branchOnGitHub = (trackingBranch: string | undefined) => trackingBranch?.replace(/^[^/]+\//u, '') || undefined;

export function gitHubLinks({repository, branch, licensed}: GitHubLinkSource, locale = 'en') {
    const japanese = locale.startsWith('ja');
    const guide = (section: string) => 'https://kubohiroya.github.io/turbowarp-plus-guides-editor/features/github/' +
        `${japanese ? '' : 'index.en.html'}#${section}`;
    const docs = (page: string) => `https://docs.github.com/${japanese ? 'ja' : 'en'}/${page}`;
    // The course on GitHub is in Japanese only, so other languages get GitHub's own documentation or the editor's guide.
    const lesson = (chapter: string, otherwise: string) => japanese ?
        `https://kubohiroya.github.io/turbowarp-plus-guides-github/talk-lessons/#chapter-${chapter}` : otherwise;
    const settingsDocs = 'repositories/managing-your-repositorys-settings-and-features/';
    const groups: {group: GitHubLinkGroup; links: GitHubLink[]}[] = [];
    if (repository) {
        const page = (path?: string) => gitHubPage(repository, path);
        groups.push({group: 'develop', links: [
            {id: 'code', url: page(), help: lesson('02', guide('migrate'))},
            {id: 'issues', url: page('issues'), help: guide('issue')},
            {id: 'newIssue', url: page('issues/new/choose'), help: guide('issue')},
            {id: 'pulls', url: page('pulls'), help: guide('pull-request')},
            // A proposal into the default branch starts from another one.
            ...branch && !/^(?:main|master)$/u.test(branch) ? [{id: 'newPull' as const, url: page(`compare/${encodePath(branch)}?expand=1`), help: guide('pull-request')}] : [],
            {id: 'actions', url: page('actions'), help: guide('check-project')}
        ]}, {group: 'publish', links: [
            {id: 'releases', url: page('releases'), help: lesson('05', guide('release'))},
            {id: 'pages', url: page('settings/pages'), help: lesson('06', guide('release')), admin: true},
            {id: 'wiki', url: page('wiki'), help: lesson('07', docs('communities/documenting-your-project-with-wikis/about-wikis'))}
        ]}, {group: 'settings', links: [
            {id: 'settings', url: page('settings'), admin: true,
                help: lesson('01', docs(`${settingsDocs}managing-repository-settings/setting-repository-visibility`))},
            {id: 'access', url: page('settings/access'), admin: true,
                help: lesson('08', docs(`${settingsDocs}repository-access-and-collaboration/inviting-collaborators-to-a-personal-repository`))},
            {id: 'rules', url: page('settings/rules'), admin: true,
                help: lesson('08', docs('repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets'))},
            {id: 'actionsSettings', url: page('settings/actions'), admin: true,
                help: docs(`${settingsDocs}enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository`)},
            ...branch && licensed === false ? [{id: 'license' as const, url: page(`new/${encodePath(branch)}?filename=LICENSE`),
                help: lesson('03', docs(`${settingsDocs}customizing-your-repository/licensing-a-repository`))}] : []
        ]});
    }
    groups.push({group: 'account', links: [
        ...repository ? [] : [{id: 'newRepository' as const, url: `${site}/new`,
            help: lesson('01', docs('repositories/creating-and-managing-repositories/quickstart-for-repositories'))}],
        {id: 'sshKeys', url: `${site}/settings/keys`, help: lesson('09', docs('authentication/connecting-to-github-with-ssh'))},
        {id: 'education', url: `${site}/settings/education/benefits`,
            help: lesson('10', docs('education/about-github-education/github-education-for-students/apply-to-github-education-as-a-student'))}
    ]});
    return groups;
}
