import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readProjectComparisonLink} from '@kubohiroya/turbowarp-plus-editor-git';

const query = entries => `?${new URLSearchParams(entries)}`;

test('a link names the version before the change beside the project it opens', () => {
    const after = 'https://example.test/work/after.sb3?signature=a%2Bb&part=1';
    const link = readProjectComparisonLink(query([['lang', 'ja'], ['project_url', after],
        ['compare_url', 'https://example.test/work/before.sb3']]));
    assert.equal(link.before.href, 'https://example.test/work/before.sb3');
    assert.equal(link.after.href, after);
    assert.equal(readProjectComparisonLink(query([['project_url', after]])), null);
});

test('a link that cannot name both versions safely is refused', () => {
    const good = 'https://example.test/a.sb3';
    for (const entries of [
        [['compare_url', good]],
        [['project_url', good], ['compare_url', good], ['compare_url', good]],
        [['project_url', good], ['compare_url', '']],
        ...['http://example.test/a.sb3', 'javascript:alert(1)', 'data:application/json,{}', 'https://user:pass@example.test/a.sb3']
            .flatMap(bad => [[['project_url', good], ['compare_url', bad]], [['project_url', bad], ['compare_url', good]]])
    ]) assert.throws(() => readProjectComparisonLink(query(entries)), TypeError, JSON.stringify(entries));
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
        assert.ok(readProjectComparisonLink(query([['project_url', good], ['compare_url', `http://${host}:8601/a.sb3`]])));
    }
});
