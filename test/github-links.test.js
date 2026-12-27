import assert from 'node:assert/strict';
import {test} from 'node:test';
import {branchOnGitHub, gitHubLinks} from '../src/github-links.ts';

const byId = (source, locale) => Object.fromEntries(gitHubLinks(source, locale).flatMap(({links}) => links).map(link => [link.id, link]));

test('the links lead to the pages of the repository, and only settings are marked for administrators', () => {
    const links = byId({repository: 'fixture/neko', branch: 'main', licensed: true});
    assert.equal(links.code.url, 'https://github.com/fixture/neko');
    assert.equal(links.newIssue.url, 'https://github.com/fixture/neko/issues/new/choose');
    assert.equal(links.wiki.url, 'https://github.com/fixture/neko/wiki');
    assert.equal(links.license, undefined);
    assert.equal(links.newRepository, undefined);
    for (const link of Object.values(links)) assert.equal(!!link.admin, link.url.startsWith('https://github.com/fixture/neko/settings'), link.id);
});

test('branch names keep their slashes and escape the characters that would end the path', () => {
    const links = byId({repository: 'fixture/neko', branch: 'feat/歩く#12?', licensed: false});
    assert.equal(links.newPull.url, 'https://github.com/fixture/neko/compare/feat/%E6%AD%A9%E3%81%8F%2312%3F?expand=1');
    assert.equal(new URL(links.license.url).searchParams.get('filename'), 'LICENSE');
    assert.equal(branchOnGitHub('origin/feat/walk'), 'feat/walk');
    assert.equal(branchOnGitHub(undefined), undefined);
});

test('a branch that is not on GitHub and an unreadable folder offer neither a pull request nor a license', () => {
    assert.equal(byId({repository: 'fixture/neko', licensed: false}).newPull, undefined);
    assert.equal(byId({repository: 'fixture/neko', licensed: false}).license, undefined);
    assert.equal(byId({repository: 'fixture/neko', branch: 'main'}).newPull, undefined);
    assert.equal(byId({repository: 'fixture/neko', branch: 'main'}).license, undefined);
});

test('without a GitHub remote only the account and creating a repository are left', () => {
    assert.deepEqual(gitHubLinks({repository: null}).map(({group}) => group), ['account']);
    assert.deepEqual(Object.keys(byId({repository: null})), ['newRepository', 'sshKeys', 'education']);
});

test('explanations follow the language', () => {
    assert.match(byId({repository: 'fixture/neko'}, 'ja').sshKeys.help, /turbowarp-plus-guides-github\/talk-lessons\/#chapter-09$/u);
    assert.match(byId({repository: 'fixture/neko'}, 'ja').actionsSettings.help, /docs\.github\.com\/ja\//u);
    assert.match(byId({repository: 'fixture/neko'}, 'en').sshKeys.help, /docs\.github\.com\/en\//u);
    assert.match(byId({repository: 'fixture/neko'}, 'en').issues.help, /index\.en\.html#issue$/u);
});
