// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSaveCommitWorkflows} from '../dist/save-commit-workflows.js';

const storageKey = 'twgit-commit-author';
function saved(t, value) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
        getItem: key => key === storageKey && value !== undefined ? JSON.stringify(value) : null, setItem() {}}});
    t.after(() => {
        if (original) Object.defineProperty(globalThis, 'localStorage', original);
        else delete globalThis.localStorage;
    });
}
/** The author the save-and-commit queue receives when no account is chosen. */
async function queueAuthor(readAuthor) {
    const directory = {};
    let read;
    const workflows = createSaveCommitWorkflows({
        view: {indexedDB: {}}, folder: {directory, save: async () => {}}, getRepository: () => ({root: directory, current: () => true}),
        isCurrent: () => true, saveWithLock: operation => operation(), flushEdits: async () => {}, refresh() {},
        createCommitJournal: () => ({}), readAuthor,
        createCommitQueue(options) {
            read = options.author;
            return {list: async () => []};
        }
    });
    await workflows().commit.jobs();
    return read();
}
const typed = {name: 'Typed Author', email: 'typed@example.invalid'};

test('save and commit falls back to the author typed in the commit form', async t => {
    saved(t, {name: ' Typed Author ', email: 'typed@example.invalid'});
    assert.deepEqual(await queueAuthor(async () => undefined), typed);
    const host = {name: 'Host Author', email: 'host@example.invalid'};
    assert.deepEqual(await queueAuthor(async () => host), host, 'the host author comes first');
});
test('an unusable saved author is ignored', async t => {
    saved(t, {name: 'Typed Author', email: 'not an address'});
    assert.equal(await queueAuthor(async () => undefined), undefined);
});
test('without a saved author nothing is made up', async t => {
    saved(t, undefined);
    assert.equal(await queueAuthor(async () => undefined), undefined);
});
