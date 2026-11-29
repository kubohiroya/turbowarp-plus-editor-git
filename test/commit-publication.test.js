import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyCommitPublication} from '../src/commit-publication.ts';

test('remote ancestry includes both merge parents and any fetched branch, independent of message or date order', async () => {
    const parents = {main: ['left', 'right'], left: ['base'], right: ['base'], side: ['base'], base: []};
    const result = await classifyCommitPublication(['main', 'left', 'right', 'side', 'base', 'local'], ['main', 'side'],
        async oid => parents[oid] ?? null);
    assert.deepEqual(result, {main: 'pushed', left: 'pushed', right: 'pushed', side: 'pushed', base: 'pushed', local: 'unpushed'});
});

test('missing history and the walk budget keep negative results unknown while retaining positive proof', async () => {
    const parents = {head: ['middle'], middle: ['old'], old: []};
    const read = async oid => parents[oid] ?? null;
    assert.deepEqual(await classifyCommitPublication(['head', 'local'], [], read), {head: 'unknown', local: 'unknown'});
    assert.deepEqual(await classifyCommitPublication(['head', 'old', 'local'], ['head'], read, 1),
        {head: 'pushed', old: 'unknown', local: 'unknown'});
    assert.deepEqual(await classifyCommitPublication(['head', 'local'], ['head'], async () => null),
        {head: 'pushed', local: 'unknown'});
    assert.deepEqual(await classifyCommitPublication(['head', 'local'], ['head'], read, 3),
        {head: 'pushed', local: 'unpushed'});
});
