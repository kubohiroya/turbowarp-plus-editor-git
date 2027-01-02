import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBranchActions} from '../src/panel-branches.ts';

test('a read-only panel cannot start a branch operation or its confirmation', async () => {
    const actions = createBranchActions({selection: () => ({repository: {}, project: 'game'}), writable: false,
        getSession: assert.fail, inspect: assert.fail, localOperation: assert.fail, connected: assert.fail});
    assert.deepEqual(await actions.changeBranch({kind: 'switchBranch', name: 'next'}), {done: false});
    for (const action of [actions.deleteBranch, actions.renameBranch, actions.deleteRemoteBranch])
        assert.deepEqual(await action('next'), {done: false});
});

test('a missing-folder prompt cannot switch the next repository', async () => {
    let repository = {hasFolder: async () => false};
    const actions = createBranchActions({selection: () => ({repository, project: 'game'}), writable: true,
        prompts: {missing: async () => {repository = {}; return true;}}, localOperation: assert.fail});
    assert.deepEqual(await actions.changeBranch({kind: 'switchBranch', name: 'next'}), {done: false});
});

test('a queued commit arriving during rename confirmation blocks the write', async () => {
    const repository = {branchRename: async () => ({name: 'start', oid: 'A'})};
    let queued = false;
    const actions = createBranchActions({
        selection: () => ({repository}), writable: true,
        prompts: {rename: async () => {queued = true; return 'next';}},
        assertNotQueued: async (target, name) => {
            assert.equal(target, repository);
            assert.equal(name, 'start');
            if (queued) throw Error('queued');
        },
        inspect: async read => {await read(); return {done: true};},
        localOperation: async request => {await request(); assert.fail('queued commit must prevent mutation');}
    });
    await assert.rejects(actions.renameBranch('start'), /queued/);
});
