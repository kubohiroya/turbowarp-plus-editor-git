import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {observePlaytestExecution} from '../src/playtest-execution.ts';

// The real sequencer: the observer follows its loop from outside, so a stand-in would prove nothing.
const VM = createRequire(import.meta.url)('scratch-vm/src/virtual-machine.js');

type Block = Record<string, unknown>;
const number = (value: number | string) => [1, [4, String(value)]];
const add = (next: string | null, parent: string, value: unknown = number(1)): Block =>
    ({opcode: 'data_changevariableby', next, parent, inputs: {VALUE: value}, fields: {VARIABLE: ['total', 'total']}});
const hat = (next: string): Block => ({opcode: 'event_whenflagclicked', next, topLevel: true, x: 0, y: 0});
const call = (warp: boolean, next: string | null, parent: string): Block => ({opcode: 'procedures_call', next, parent,
    mutation: {tagName: 'mutation', children: [], proccode: 'run', argumentids: '[]', warp: String(warp)}});
const define = (warp: boolean, next: string): Record<string, Block> => ({
    define: {opcode: 'procedures_definition', next, topLevel: true, x: 0, y: 0, inputs: {custom_block: [1, 'prototype']}},
    prototype: {opcode: 'procedures_prototype', parent: 'define', shadow: true, mutation: {tagName: 'mutation', children: [],
        proccode: 'run', argumentids: '[]', argumentnames: '[]', argumentdefaults: '[]', warp: String(warp)}}
});

async function playtest(blocks: Record<string, Block>, stopAt?: string) {
    const vm = new VM();
    const project = {targets: [{isStage: true, name: 'Stage', variables: {total: ['total', 0]}, lists: {}, broadcasts: {},
        comments: {}, currentCostume: 0, costumes: [], sounds: [], volume: 100,
        blocks: Object.fromEntries(Object.entries(blocks).map(([id, block]) =>
            [id, {next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false, ...block}]))}],
    monitors: [], extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: ''}};
    await vm.loadProject(JSON.stringify(project));
    const {runtime} = vm;
    runtime.currentStepTime = 1000 / 30;
    const log: string[] = [];
    let paused = false;
    let stop = stopAt;
    observePlaytestExecution(runtime, {
        get paused() {return paused;},
        before(_thread, block) {
            if (block === stop) {
                stop = undefined;
                paused = true;
                log.push('stop ' + block);
                return false;
            }
            log.push(block);
            return true;
        },
        after(_thread, block) {log.push(block + ' done');}
    });
    return {vm, runtime, log, step: () => runtime._step(), resume: () => {paused = false;},
        total: () => runtime.getTargetForStage().variables.total.value,
        statuses: () => runtime.threads.map((thread: {status: number}) => thread.status)};
}

test('each command is reported once before it runs and once after it has finished', async () => {
    const play = await playtest({flag: hat('loop'),
        loop: {opcode: 'control_repeat', next: 'last', parent: 'flag', inputs: {TIMES: number(2), SUBSTACK: [2, 'inside']}},
        inside: add(null, 'loop'), last: add(null, 'loop')});
    play.vm.greenFlag();
    for (let i = 0; i < 5; i++) play.step();
    // The VM itself steps past the hat when it starts the script.
    assert.deepEqual(play.log, ['loop', 'loop done', 'inside', 'inside done',
        'loop', 'loop done', 'inside', 'inside done', 'loop', 'loop done', 'last', 'last done']);
    assert.equal(play.total(), 3);
});

test('a waiting command is not reported as finished until it stops waiting', async () => {
    const play = await playtest({flag: hat('wait'),
        wait: {opcode: 'control_wait', next: 'last', parent: 'flag', inputs: {DURATION: number(30)}}, last: add(null, 'wait')});
    play.vm.greenFlag();
    play.step();
    assert.equal(play.log.includes('wait'), true);
    assert.equal(play.log.includes('wait done'), false);
    assert.equal(play.total(), 0);
});

for (const warp of [false, true]) {
    test(`commands inside a custom block are reported in order (${warp ? 'without' : 'with'} screen refresh)`, async () => {
        const play = await playtest({...define(warp, 'inside'), inside: add('second', 'define'), second: add(null, 'inside'),
            flag: hat('call'), call: call(warp, 'last', 'flag'), last: add(null, 'call')});
        play.vm.greenFlag();
        for (let i = 0; i < 4; i++) play.step();
        assert.deepEqual(play.log.slice(-6), ['inside', 'inside done', 'second', 'second done', 'last', 'last done']);
        assert.equal(play.total(), 3);
    });
}

test('stopping holds every script before the command and its inputs run, and resuming continues there', async () => {
    const play = await playtest({
        early: hat('earlyAdd'), earlyAdd: add(null, 'early', number(100)),
        flag: hat('first'), first: add('second', 'flag'),
        second: add('third', 'first', [3, 'sum', [4, '0']]),
        sum: {opcode: 'operator_add', parent: 'second', inputs: {NUM1: number(4), NUM2: number(6)}},
        third: add(null, 'second'),
        late: hat('lateAdd'), lateAdd: add(null, 'late', number(1000))
    }, 'second');
    play.vm.greenFlag();
    play.step();
    assert.equal(play.log.at(-1), 'stop second');
    assert.equal(play.total(), 101);
    // Nothing runs or starts while stopped, and the scripts keep the state they had.
    const statuses = play.statuses();
    for (let i = 0; i < 3; i++) play.step();
    assert.deepEqual(play.runtime.startHats('event_whenflagclicked'), []);
    assert.equal(play.log.at(-1), 'stop second');
    assert.deepEqual(play.statuses(), statuses);
    assert.equal(statuses.every((status: number) => status === 0 || status === 4), true);

    play.resume();
    for (let i = 0; i < 3; i++) play.step();
    assert.deepEqual(play.log.slice(play.log.indexOf('stop second') + 1).filter(line => !line.endsWith(' done')),
        ['second', 'third', 'lateAdd']);
    assert.equal(play.total(), 1112);
});

test('a script that already ran in the step that stopped is not taken for one still waiting', async () => {
    const wait = (next: string, parent: string): Block => ({opcode: 'control_wait', next, parent, inputs: {DURATION: number(0)}});
    const play = await playtest({
        other: hat('otherWait'), otherWait: wait('forever', 'other'),
        forever: {opcode: 'control_forever', parent: 'otherWait', inputs: {SUBSTACK: [2, 'again']}}, again: add(null, 'forever'),
        flag: hat('wait'), wait: wait('last', 'flag'), last: add(null, 'wait')}, 'last');
    // Waits for the next step, as a broadcast that waits for a waiting script does.
    play.runtime._primitives.control_wait = (_: unknown, util: {stackFrame: {waited?: boolean}; yieldTick(): void}) => {
        if (util.stackFrame.waited) return;
        util.stackFrame.waited = true;
        util.yieldTick();
    };
    play.vm.greenFlag();
    play.step();
    assert.deepEqual(play.statuses(), [3, 3]);
    play.step();
    assert.equal(play.log.at(-1), 'stop last');
    assert.equal(play.log.includes('again done'), true);
    assert.deepEqual(play.statuses(), [0, 0]);
});

test('scripts of the observed VM stay interpreted while the compiler setting is kept', async () => {
    const play = await playtest({flag: hat('first'), first: add(null, 'flag')});
    assert.equal(play.runtime.compilerOptions.enabled, true);
    play.vm.greenFlag();
    assert.equal(play.runtime.threads[0].isCompiled, false);
    play.vm.greenFlag();
    assert.equal(play.runtime.threads[0].isCompiled, false);
    assert.equal(play.runtime.compilerOptions.enabled, true);
});

test('a VM without the parts the observer needs is refused', () => {
    assert.throws(() => observePlaytestExecution({threads: []}, {paused: false, before: () => true, after() {}}),
        /cannot be observed/);
});
