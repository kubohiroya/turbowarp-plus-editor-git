import assert from 'node:assert/strict';
import {test} from 'node:test';
import {repositoryCreationRules} from '@kubohiroya/turbowarp-plus-editor-auth';
import {createRepositoryFormValidation} from '../dist/project-repository-creation.js';

const form = createRepositoryFormValidation(repositoryCreationRules);
const fields = {owner: 'Team', name: ' game ', description: ' example ', topics: ' one, two, ,one '};

test('forms return normalized values or a specific invalid field using auth rules', () => {
    assert.deepEqual(form.check(fields), {ok: true, value: {owner: 'Team', name: 'game',
        description: 'example', topics: ['one', 'two']}});
    for (const [field, value] of [['name', 'sample.GIT'], ['name', '..'], ['owner', '-a'], ['owner', 'a'.repeat(40)],
        ['description', 'line\nline'], ['topics', 'One'], ['topics', Array(21).fill('one').join(',')]]) {
        assert.deepEqual(form.check({...fields, [field]: value}), {ok: false, field});
    }
    assert.deepEqual(form.topics(' '), []);
    assert.equal(form.topics('bad_topic'), null);
});

test('URL suggestions accept the optional suffix and reject invalid raw path segments', () => {
    assert.deepEqual(form.parseUrl(' https://GitHub.com/Team/game.GIT/ '), {owner: 'Team', name: 'game'});
    for (const url of ['https://github.com/Team/game.git.git', 'https://github.com/Team/../game',
        'https://github.com/Team/game?x', 'https://github.com.evil/Team/game', 'https://github.com/-Team/game']) {
        assert.equal(form.parseUrl(url), null);
    }
});

test('local repository entry loads without the optional auth peer', async () => {
    const {registerHooks} = await import('node:module');
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            assert.notEqual(specifier, '@kubohiroya/turbowarp-plus-editor-auth');
            return next(specifier, context);
        }
    });
    try {
        await import('../dist/local-repository.js');
    } finally {
        hooks.deregister();
    }
});
