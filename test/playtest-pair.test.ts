// Side-by-side playtests: what the players tell each other, checked with two small VMs instead of two player pages.
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test, type TestContext} from 'node:test';
import {connectPlaytestPair, reportPlaytestPairFailure, seededRandom} from '../src/playtest-pair.ts';

function player(port: MessagePort, prefix: string, width: number) {
    const calls: unknown[][] = [];
    const clones = [0, 1].map(index => ({id: `${prefix}-${index}`, isOriginal: index === 0, getName: () => 'Cat',
        goToFront: () => {calls.push(['front', index]);}, sprite: undefined as unknown as {clones: Array<{id: string}>}}));
    for (const clone of clones) clone.sprite = {clones};
    const events = new EventEmitter();
    const record = (name: string) => (...args: unknown[]) => {calls.push([name, ...args]);};
    const runtime = Object.assign(events, {
        targets: clones,
        renderer: {canvas: {getBoundingClientRect: () => ({width, height: width * 3 / 4})} as HTMLCanvasElement},
        audioEngine: {inputNode: {gain: {value: 1}}}
    });
    const vm = {runtime, start: record('start'), greenFlag: record('flag'), stopAll: record('stop'), setTurboMode: record('turbo'),
        postIOData: record('input'), startDrag: record('drag'), stopDrag: record('drop'), postSpriteInfo: record('move')};
    const math = {random: () => 0};
    const view = {Math: math, crypto: globalThis.crypto, addEventListener() {}} as unknown as Window & typeof globalThis;
    const states: unknown[] = [];
    const pair = connectPlaytestPair(view, vm, {port, muted: prefix === 'right'},
        {onReady: () => states.push('ready'), onPeerPaused: on => states.push(on)});
    return {vm, calls, states, math, runtime, pair};
}

function players(t: TestContext) {
    const {port1, port2} = new MessageChannel();
    t.after(() => port1.close());
    return {left: player(port1, 'left', 480), right: player(port2, 'right', 240)};
}
/** Messages arrive in order, so an operation and its echo would both have arrived after two rounds. */
const settle = async () => {for (let i = 0; i < 4; i++) await new Promise(resolve => setTimeout(resolve, 5));};

test('the flag, stop and turbo mode run once in each player, with the same random numbers', async t => {
    const {left, right} = players(t);
    left.vm.greenFlag();
    left.vm.setTurboMode(true);
    left.vm.stopAll();
    await settle();
    const expected = [['start'], ['flag'], ['turbo', true], ['stop']];
    assert.deepEqual(left.calls, expected);
    assert.deepEqual(right.calls, expected);
    assert.deepEqual([left.states, right.states], [['ready'], ['ready']]);
    const draw = ({math}: typeof left) => Array.from({length: 5}, () => math.random());
    const numbers = draw(left);
    assert.deepEqual(draw(right), numbers);
    assert.equal(new Set(numbers).size, 5);
    right.vm.greenFlag();
    await settle();
    const next = draw(left);
    assert.deepEqual(draw(right), next);
    assert.notDeepEqual(next, numbers, 'each start draws other numbers');
});

test('the generator stays within the range of Math.random', () => {
    const random = seededRandom(1);
    const numbers = Array.from({length: 1000}, random);
    assert.ok(numbers.every(value => value >= 0 && value < 1));
    assert.ok(Math.abs(numbers.reduce((sum, value) => sum + value) / 1000 - .5) < .05);
});

test('the mouse keeps its place on a stage of another size, and other devices stay with their player', async t => {
    const {left, right} = players(t);
    left.vm.postIOData('mouse', {x: 120, y: 90, canvasWidth: 480, canvasHeight: 360, isDown: true});
    left.vm.postIOData('keyboard', {key: 'a', isDown: true});
    left.vm.postIOData('userData', {username: 'someone'});
    await settle();
    assert.deepEqual(right.calls, [
        ['input', 'mouse', {x: 60, y: 45, canvasWidth: 240, canvasHeight: 180, isDown: true}],
        ['input', 'keyboard', {key: 'a', isDown: true}]
    ]);
    assert.equal(left.calls.length, 3);
});

test('dragging moves the same clone, and nothing when the other player has no such clone', async t => {
    const {left, right} = players(t);
    left.vm.startDrag('left-1');
    left.vm.postSpriteInfo({x: 5, y: 6});
    left.vm.stopDrag('left-1');
    await settle();
    assert.deepEqual(right.calls, [['front', 1], ['drag', 'right-1'], ['move', {x: 5, y: 6}], ['drop', 'right-1']]);
    right.calls.length = 0;
    right.runtime.targets[0].sprite.clones.pop();
    left.vm.startDrag('left-1');
    left.vm.postSpriteInfo({x: 7, y: 8});
    left.vm.stopDrag('left-1');
    await settle();
    assert.deepEqual(right.calls, []);
});

test('an answer reaches the other player only while it is asking, and does not come back', async t => {
    const {left, right} = players(t);
    const answers: Record<string, unknown[]> = {left: [], right: []};
    left.runtime.on('ANSWER', value => answers.left.push(value));
    right.runtime.on('ANSWER', value => answers.right.push(value));
    left.runtime.emit('ANSWER', 'too early');
    await settle();
    assert.deepEqual(answers, {left: ['too early'], right: []});
    right.runtime.emit('QUESTION', 'Name?');
    left.runtime.emit('ANSWER', 'Mio');
    await settle();
    assert.deepEqual(answers, {left: ['too early', 'Mio'], right: ['Mio']});
});

test('a player whose project does not load lets the other one start', async t => {
    const {port1, port2} = new MessageChannel();
    t.after(() => port1.close());
    const left = player(port1, 'left', 480);
    await settle();
    assert.deepEqual(left.states, []);
    reportPlaytestPairFailure({port: port2, muted: true});
    await settle();
    assert.deepEqual(left.states, ['ready']);
});

test('sound starts in one player', t => {
    const {left, right} = players(t);
    assert.equal(left.runtime.audioEngine.inputNode.gain.value, 1);
    assert.equal(right.runtime.audioEngine.inputNode.gain.value, 0);
});
