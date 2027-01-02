import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {isProjectVersionPlayer, PROJECT_VERSION_PLAYER_PAGE} from '@kubohiroya/turbowarp-plus-editor-git/project-version-player';
import * as preview from '@kubohiroya/turbowarp-plus-editor-git/project-version-preview';

test('the preview and the startup check identify the same dedicated page under any base path', () => {
    assert.equal(preview.PROJECT_VERSION_PLAYER_PAGE, PROJECT_VERSION_PLAYER_PAGE);
    assert.equal(preview.isProjectVersionPlayer, isProjectVersionPlayer);
    assert.equal(PROJECT_VERSION_PLAYER_PAGE, 'git-project-preview.html');
    for (const path of ['/git-project-preview.html', '/app/git-project-preview.html?mode=merge#editor']) {
        assert.equal(isProjectVersionPlayer({location: new URL(path, 'https://editor.test')}), true);
    }
    for (const pathname of ['/xgit-project-preview.html', '/git-project-preview.html/', '/editor.html', '/']) {
        assert.equal(isProjectVersionPlayer({location: {pathname}}), false);
    }
    assert.equal(isProjectVersionPlayer(), false);
    assert.equal(isProjectVersionPlayer(null), false);
    assert.equal(isProjectVersionPlayer({}), false);
});

test('the player identifier entry loads without the preview UI', async () => {
    const source = await readFile(new URL('../dist/project-version-player.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bimport\b|\bfrom\s+['"]/);
});
