import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkRepository, readRefresh, watchRepository} from '../src/repository-refresh.ts';

const snapshot = {probe: 'old', scope: 'project', changes: []};
const options = {
    openProjectPath: async () => 'project',
    repositoryName: async () => 'repo',
    isCurrent: () => true,
    changed: error => error.message === 'changed'
};

test('a repository switch drops late success and failure without clearing the current selection', async () => {
    for (const failed of [false, true]) {
        let selected = 'a';
        const read = async () => {
            selected = 'b';
            if (failed) throw Error('old repository');
            return snapshot;
        };
        const update = await readRefresh({read}, null, {...options, isCurrent: () => selected === 'a'});
        assert.deepEqual(update, {});
    }
});

test('refresh retries a transient write and leaves other failures visible', async () => {
    let reads = 0;
    const read = async project => {
        assert.equal(project, 'project');
        if (++reads === 1) throw Error('changed');
        return snapshot;
    };
    assert.deepEqual(await readRefresh({read}, null, options), {
        snapshot, project: 'project', repositoryName: 'repo', changes: [], selected: null, diff: null, commit: null
    });
    assert.equal(reads, 2);
    await assert.rejects(readRefresh({read: async () => {throw Error('failed');}}, '', options), /failed/);
});

test('late refs and probes do not notify a different repository', async () => {
    let active = true;
    const read = async () => {active = false; return 'different';};
    const repository = {refs: read, probe: read};
    assert.equal(await checkRepository(repository, snapshot, () => active, assert.fail), undefined);
    active = true;
    assert.equal(await checkRepository(repository, snapshot, () => active), undefined);
    assert.equal(await checkRepository(repository, snapshot, () => true), 'different');
});

test('stop, late observer event and remount leave one active watcher', async () => {
    const observers = [];
    let intervals = 0, disconnected = 0, calls = 0;
    const view = Object.assign(new EventTarget(), {
        setInterval: () => ++intervals, clearInterval: () => --intervals, setTimeout: assert.fail, clearTimeout() {},
        FileSystemObserver: class {
            constructor(notify) {observers.push(notify);}
            async observe() {}
            disconnect() {disconnected++;}
        }
    });
    const document = Object.assign(new EventTarget(), {defaultView: view});
    const check = async () => {calls++;};
    const stop = watchRepository(document, {}, check);
    stop();
    stop();
    observers[0]();
    const next = watchRepository(document, {}, check);
    await Promise.resolve();
    view.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    assert.equal(calls, 3);
    assert.equal(intervals, 1);
    next();
    assert.equal(intervals, 0);
    assert.equal(disconnected, 2);
});
