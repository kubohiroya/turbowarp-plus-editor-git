/**
 * One player of a side-by-side playtest: sends what a person does here to the other player, and does here what they do there.
 *
 * The two player pages talk over a port that the dialog gives them with their project. Received operations go straight to
 * the VM's own methods, not through the ones that send, so they never come back.
 */
export interface PlaytestPairRequest {
    port: MessagePort;
    muted: boolean;
}

export const PLAYTEST_SOUND = 'tw-plus/playtest-sound';
/** Tells the dialog that this player opened or closed the script editor, which needs the whole width. */
export const PLAYTEST_EDITING = 'tw-plus/playtest-editing';

interface PairTarget {
    id: string;
    isOriginal: boolean;
    getName(): string;
    goToFront?(): void;
    sprite?: {clones: Array<{id: string}>};
}
interface InputData {
    x?: number;
    y?: number;
    canvasWidth?: number;
    canvasHeight?: number;
}
export interface PairVM {
    runtime: {
        targets: PairTarget[];
        renderer?: {canvas?: HTMLCanvasElement};
        audioEngine?: {inputNode?: {gain: {value: number}}; audioContext?: {resume?(): unknown}};
        on?(event: string, listener: (value: unknown) => void): unknown;
        emit?(event: string, value: unknown): unknown;
    };
    start?(): void;
    greenFlag?(): void;
    stopAll?(): void;
    setTurboMode?(on: boolean): void;
    postIOData?(device: string, data: InputData): void;
    startDrag?(id: string): void;
    stopDrag?(id: string): void;
    postSpriteInfo?(data: object): void;
}

type PairMessage =
    | {kind: 'ready' | 'failed' | 'stop' | 'drop'}
    | {kind: 'paused' | 'turbo'; on: boolean}
    | {kind: 'flag'; seed: number}
    | {kind: 'input'; device: string; data: InputData}
    | {kind: 'drag'; sprite: string; clone: number}
    | {kind: 'move'; data: object}
    | {kind: 'answer'; value: unknown};

const sharedDevices = new Set(['mouse', 'mouseWheel', 'keyboard']);

/** Mulberry32: a small generator, so both players draw the same numbers as long as they ask for them in the same order. */
export function seededRandom(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

/** Lets the other player go on alone when this one could not load its project. */
export const reportPlaytestPairFailure = ({port}: PlaytestPairRequest) => port.postMessage({kind: 'failed'} satisfies PairMessage);

export function connectPlaytestPair(view: Window & typeof globalThis, vm: PairVM, {port, muted}: PlaytestPairRequest, {onReady, onPeerPaused}: {
    /** The other player has loaded its project, or will not. */
    onReady(): void;
    onPeerPaused(paused: boolean): void;
}) {
    const send = (message: PairMessage) => port.postMessage(message);
    const {runtime} = vm;
    const {start, greenFlag, stopAll, setTurboMode, postIOData, startDrag, stopDrag, postSpriteInfo} = vm;

    const run = (seed: number) => {
        view.Math.random = seededRandom(seed);
        // A player starts its VM with the first flag. Starting it again does nothing.
        start?.call(vm);
        greenFlag?.call(vm);
    };
    vm.greenFlag = () => {
        const [seed] = view.crypto.getRandomValues(new Uint32Array(1));
        send({kind: 'flag', seed});
        run(seed);
    };
    vm.stopAll = () => {
        send({kind: 'stop'});
        stopAll?.call(vm);
    };
    vm.setTurboMode = on => {
        send({kind: 'turbo', on});
        setTurboMode?.call(vm, on);
    };
    vm.postIOData = (device, data) => {
        if (sharedDevices.has(device)) send({kind: 'input', device, data});
        postIOData?.call(vm, device, data);
    };

    // The players' targets have different IDs, so a dragged sprite is named by its sprite and its place among the clones.
    vm.startDrag = id => {
        const original = runtime.targets.find(target => target.isOriginal && target.sprite?.clones.some(clone => clone.id === id));
        if (original) {
            send({kind: 'drag', sprite: original.getName(), clone: original.sprite!.clones.findIndex(clone => clone.id === id)});
        }
        startDrag?.call(vm, id);
    };
    vm.postSpriteInfo = data => {
        send({kind: 'move', data});
        postSpriteInfo?.call(vm, data);
    };
    vm.stopDrag = id => {
        send({kind: 'drop'});
        stopDrag?.call(vm, id);
    };
    let dragged: string | undefined;

    let asking = false;
    let answering = false;
    runtime.on?.('QUESTION', question => {asking = question !== null;});
    runtime.on?.('ANSWER', value => {if (!answering) send({kind: 'answer', value});});

    const sound = (on: boolean) => {
        const engine = runtime.audioEngine;
        if (engine?.inputNode) engine.inputNode.gain.value = on ? 1 : 0;
        if (on) void engine?.audioContext?.resume?.();
    };
    sound(!muted);
    view.addEventListener('message', event => {
        if (event.source === view.parent && event.origin === view.location.origin && event.data?.kind === PLAYTEST_SOUND) {
            sound(event.data.on === true);
        }
    });

    /** The same place on the stage, in this player's own pixels: the VM looks up the clicked sprite by them. */
    const placed = (data: InputData): InputData => {
        const box = runtime.renderer?.canvas?.getBoundingClientRect();
        const {x, y, canvasWidth, canvasHeight} = data;
        if (!box?.width || !box.height || !canvasWidth || !canvasHeight) return data;
        return {...data, canvasWidth: box.width, canvasHeight: box.height,
            ...(x !== undefined && {x: x * box.width / canvasWidth}),
            ...(y !== undefined && {y: y * box.height / canvasHeight})};
    };
    const receive = (message: PairMessage) => {
        switch (message.kind) {
        case 'ready':
        case 'failed':
            return onReady();
        case 'paused':
            return onPeerPaused(message.on);
        case 'flag':
            return run(message.seed);
        case 'stop':
            return stopAll?.call(vm);
        case 'turbo':
            return setTurboMode?.call(vm, message.on);
        case 'input':
            return postIOData?.call(vm, message.device, message.device === 'keyboard' ? message.data : placed(message.data));
        case 'drag': {
            const target = runtime.targets.find(target => target.isOriginal && target.getName() === message.sprite);
            dragged = target?.sprite?.clones[message.clone]?.id;
            if (dragged === undefined) return;
            runtime.targets.find(({id}) => id === dragged)?.goToFront?.();
            return startDrag?.call(vm, dragged);
        }
        case 'move':
            // Without a dragged sprite the VM would move the selected one.
            if (dragged !== undefined) postSpriteInfo?.call(vm, message.data);
            return;
        case 'drop':
            if (dragged !== undefined) stopDrag?.call(vm, dragged);
            dragged = undefined;
            return;
        case 'answer':
            // This player may not have reached the question, or has already passed it.
            if (!asking) return;
            answering = true;
            try {
                runtime.emit?.('ANSWER', message.value);
            } finally {
                answering = false;
            }
        }
    };
    port.onmessage = ({data}) => receive(data);
    send({kind: 'ready'});
    return {paused: (on: boolean) => send({kind: 'paused', on})};
}
