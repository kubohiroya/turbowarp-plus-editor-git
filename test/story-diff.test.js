import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import server from 'react-dom/server.js';
import {compareProjectForReview, ProjectSourceComparison} from '@kubohiroya/turbowarp-plus-editor-git/project-source-diff';

const prefix = 'kubohiroyakamishibai4_kubohiroyakamishibairuntime4__';
const text = value => [1, [10, value]];
const story = ({ask = '開けないでね。', skin = 'open', end = 'しまった！', prefix: opcode = prefix} = {}) => ({targets: [{isStage: true, name: 'Stage', blocks: {
    // Keys are not in story order, so the list has to follow the blocks.
    end: {opcode: opcode + 'sayText', next: null, parent: 'show', topLevel: false,
        inputs: {TARGET: text('浦島'), TEXT: text(end), SECONDS: [1, [4, '3']]}},
    show: {opcode: opcode + 'show', next: 'end', parent: 'ask', topLevel: false,
        inputs: {TARGET: text('浦島'), SKIN: text(skin)}},
    ask: {opcode: opcode + 'sayText', next: 'show', parent: 'scene', topLevel: false,
        inputs: {TARGET: text('乙姫'), TEXT: text(ask), SECONDS: [1, [4, '3']]}},
    scene: {opcode: opcode + 'scene', next: null, parent: null, topLevel: true, x: 0, y: 0,
        inputs: {SCENE: text('浜辺'), SUBSTACK: [2, 'ask']}}
}}]});
const longLine = '太郎さん、この箱は決して開けずに、いつまでも大切に持っていてくださいね。';
const changed = {ask: longLine, skin: 'box', end: 'このまま持って帰ろう。'};
const scriptOf = (before, after) => compareProjectForReview(before, after).targets[0].scripts[0];
const render = (before, after, locale) => server.renderToStaticMarkup(React.createElement(ProjectSourceComparison, {
    before: JSON.stringify(before), after: JSON.stringify(after), locale, renderBlock: async () => undefined, target: {isStage: true, name: 'Stage'}
}));

test('a story change is named by its character and what changed', () => {
    const ja = render(story(), story(changed), 'ja');
    for (const phrase of ['乙姫 のセリフを変更', '浦島 のコスチュームを変更', '浦島 のセリフを変更']) assert.ok(ja.includes(phrase), phrase);
    assert.doesNotMatch(ja, /TEXT|SKIN|「ブロック」/);
    assert.match(render(story(), story(changed), 'en'), /changed 浦島’s costume/);
});

test('changed values are listed in full, in story order', () => {
    assert.deepEqual(scriptOf(story(), story(changed)).values.map(({blockId, before, after}) => [blockId, before, after]), [
        ['ask', '開けないでね。', longLine], ['show', 'open', 'box'], ['end', 'しまった！', 'このまま持って帰ろう。']]);
    assert.ok(render(story(), story(changed), 'ja').includes(`>${longLine}</ins>`));
});

test('an emptied line is said to be empty', () => {
    assert.match(render(story(), story({end: ''}), 'ja'), /（空）<\/ins>/);
});

test('blocks of another extension are not worded as a story', () => {
    const other = {prefix: 'someoneelse_'};
    assert.match(render(story(other), story({...changed, ...other}), 'ja'), /「ブロック」の TEXT を変更/);
});

test('a text in a separate shadow block is listed under the block that shows it', () => {
    const project = value => ({targets: [{isStage: false, name: 'Cat', blocks: {
        say: {opcode: 'looks_say', next: null, parent: null, topLevel: true, inputs: {MESSAGE: [1, 'words']}},
        words: {opcode: 'text', shadow: true, parent: 'say', topLevel: false, fields: {TEXT: [value, null]}}
    }}]});
    assert.deepEqual(scriptOf(project('a'), project('b')).values, [{blockId: 'say', opcode: 'looks_say', name: 'MESSAGE', before: 'a', after: 'b'}]);
});

test('a value supplied by a reporter is not listed as text', () => {
    const before = story(), after = story();
    after.targets[0].blocks.end.inputs.TEXT = [3, 'reporter', [10, 'しまった！']];
    after.targets[0].blocks.reporter = {opcode: 'sensing_answer', next: null, parent: 'end', topLevel: false, inputs: {}, fields: {}};
    assert.deepEqual(scriptOf(before, after).values, []);
});
