import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import ReactDOMServer from 'react-dom/server.js';
import {ProjectComparisonDialog} from '@kubohiroya/turbowarp-plus-editor-git/project-source-diff';

const source = blocks => `${JSON.stringify({targets: [
    {isStage: true, name: 'Stage', blocks: {}},
    {isStage: false, name: 'Cat', blocks}
]}, null, 2)}\n`;
const base = source({flag: {opcode: 'event_whenflagclicked', next: 'move', parent: null, topLevel: true, inputs: {}, fields: {}},
    move: {opcode: 'motion_movesteps', next: null, parent: 'flag', inputs: {STEPS: [1, [4, '10']]}, fields: {}}});
const edited = base.replace('"10"', '"25"');
const disk = base.replace('"10"', '"40"');

test('the comparison dialog shows each section and offers the actions in order', () => {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(ProjectComparisonDialog, {
        title: 'External changes and your unsaved edits',
        description: 'Loading from the folder discards your edits.',
        notes: ['Some of your edits cannot be shown here.'],
        sections: [{title: 'Your unsaved edits', before: base, after: edited}, {title: 'Changes in the folder', before: base, after: disk}],
        actions: [{id: 'keep', label: 'Keep My Edits'}, {id: 'discard', label: 'Discard Edits and Load from Folder'}],
        closeLabel: 'Close', renderBlock: async () => {}, onChoose() {}
    }));
    // The shared dialog frame names the dialog by the title in its header bar.
    assert.match(html, /<dialog class="tw-plus-dialog twgit-comparison" data-size="full" aria-labelledby="([^"]+)">/);
    const titleId = html.match(/aria-labelledby="([^"]+)"/)[1];
    assert.match(html, new RegExp(`<h2 class="tw-plus-dialog__title" id="${titleId}">External changes and your unsaved edits</h2>`));
    assert.match(html, /Loading from the folder discards your edits\./);
    assert.match(html, /role="note">Some of your edits cannot be shown here\./);
    const sections = [...html.matchAll(/<section aria-label="([^"]+)" data-twgit-comparison="">/g)].map(match => match[1]);
    assert.deepEqual(sections, ['Your unsaved edits', 'Changes in the folder']);
    const actions = [...html.matchAll(/data-twgit-action="([^"]+)">([^<]+)</g)].map(match => [match[1], match[2]]);
    assert.deepEqual(actions, [['keep', 'Keep My Edits'], ['discard', 'Discard Edits and Load from Folder']]);
    // Both comparisons reach the code view of the changed sprite.
    assert.equal(html.match(/Cat/g)?.length >= 2, true);
    // The first action takes the focus; the last is the main action at the right of the action row.
    assert.match(html, /<div class="tw-plus-dialog-actions"><button type="button" data-initial-focus="" data-twgit-action="keep">/);
    assert.match(html, /data-dialog-action="confirm" data-twgit-action="discard"/);
    // The dialog closes from the × in the header bar, named only in its tooltip and for screen readers.
    assert.match(html, /<button type="button" class="tw-plus-dialog__close" title="Close" aria-label="Close"><svg [^>]*aria-hidden="true"/);
    assert.doesNotMatch(html, />Close</);
});

test('the close button of the comparison dialog is named in the locale by default', () => {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(ProjectComparisonDialog, {
        title: '比較', sections: [], actions: [], locale: 'ja', renderBlock: async () => {}, onChoose() {}
    }));
    assert.match(html, /class="tw-plus-dialog__close" title="閉じる" aria-label="閉じる"/);
});
