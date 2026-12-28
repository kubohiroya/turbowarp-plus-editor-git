/**
 * Watches the interpreted commands of one playtest VM, from outside the VM.
 *
 * `before` is asked before each command and stops the whole playtest there by returning false; `after` is told once a
 * command has finished. While `paused` is true no script runs, and the next step continues with the command that stopped.
 * Only a VM that is given an observer is changed, so ordinary projects run exactly as they did.
 */
export interface PlaytestExecutionObserver<T> {
    readonly paused: boolean;
    before(thread: T, block: string): boolean;
    after(thread: T, block: string): void;
}

export interface PlaytestThread {
    stack: Array<string | null>;
    status?: number;
    target: unknown;
    updateMonitor?: boolean;
    isCompiled?: boolean;
    blockGlowInFrame?: unknown;
    warpTimer?: {timeElapsed(): number} | null;
    peekStack(): string | null;
    peekStackFrame?(): {waitingReporter?: boolean} | null | undefined;
    goToNextBlock?(): void;
}

export interface PlaytestRuntime<T extends PlaytestThread> {
    threads: T[];
    compilerOptions?: {enabled?: boolean};
    sequencer?: {stepThread(thread: T): void};
    _step?(): void;
    startHats?(...args: unknown[]): unknown;
    _pushThread?(...args: unknown[]): unknown;
    _restartThread?(...args: unknown[]): unknown;
}

// scratch-vm's status of a thread that waits for the next step.
const YIELD_TICK = 3;

// Where the sequencer is in the loop that runs a thread's commands.
/** The first look at the thread, before the loop. */
const ENTERING = 0;
/** The next look picks the command to run. */
const CHOOSING = 1;
/** A command is running, or has just run. */
const EXECUTING = 2;
/** Leaving finished branches until there is a command to run. */
const ADVANCING = 3;
/** Looks that do not belong to the loop. */
const IGNORED = 4;

interface Stepping<T> {
    thread: T;
    at: number;
    watched: boolean;
    command: string;
    depth: number;
}

export function observePlaytestExecution<T extends PlaytestThread>(runtime: PlaytestRuntime<T>,
    observer: PlaytestExecutionObserver<T>) {
    const {sequencer} = runtime;
    if (!sequencer?.stepThread || !runtime._step || !runtime.startHats || !runtime._pushThread || !runtime._restartThread) {
        throw new Error('Playtest execution cannot be observed');
    }
    // The thread being stepped. A block can step another thread before its own command returns.
    let stepping: Stepping<T> | undefined;
    // Threads that must not run in this step, with the status to give back when it ends.
    const held = new Map<T, number | undefined>();
    // The sequencer clears a single-tick yield before it steps the thread, so remember who had one
    // and has not run since.
    let yielded = new Set<T>();
    let stoppedAt: T | undefined;

    const hold = (thread: T) => {
        if (held.has(thread)) return;
        held.set(thread, yielded.has(thread) ? YIELD_TICK : thread.status);
        // The sequencer neither counts nor steps such a thread again in this step.
        thread.status = YIELD_TICK;
    };
    const release = () => {
        for (const [thread, status] of held) if (thread.status === YIELD_TICK) thread.status = status;
        held.clear();
    };

    // The sequencer looks at the top of the stack at known points of its loop. These stand in for the thread's own
    // methods and follow it. The threads keep their shape, so scripts stay about as fast as without an observer.
    let methods: Pick<T, 'peekStack' | 'goToNextBlock'> | undefined;
    const timed = new WeakSet<object>();

    const choose = (state: Stepping<T>, thread: T, block: string | null) => {
        if (!block) return block;
        if (state.watched && !observer.before(thread, block)) {
            stoppedAt = thread;
            // An empty top ends the loop before the command or any of its inputs run.
            return null;
        }
        state.command = block;
        state.depth = thread.stack.length;
        state.at = EXECUTING;
        // The sequencer writes the command here as soon as it has run it, so an empty value means it is still running.
        thread.blockGlowInFrame = null;
        return block;
    };

    /** In a warp, a yielded command runs again at once. Only then is the time checked before the next look. */
    const followWarp = (thread: T) => {
        const timer = thread.warpTimer;
        if (!timer || timed.has(timer)) return;
        timed.add(timer);
        const timeElapsed = timer.timeElapsed;
        timer.timeElapsed = () => {
            if (stepping?.thread === thread && stepping.at === EXECUTING && thread.blockGlowInFrame !== null) {
                stepping.at = CHOOSING;
            }
            return timeElapsed.call(timer);
        };
    };

    function peekStack(this: T) {
        const block = methods!.peekStack.call(this);
        const state = stepping;
        if (state?.thread !== this) return block;
        switch (state.at) {
        case ENTERING:
            state.at = CHOOSING;
            return block;
        case CHOOSING:
            return choose(state, this, block);
        case EXECUTING:
            if (this.blockGlowInFrame === null) {
                followWarp(this);
                return block;
            }
            if (state.watched && this.target && !this.peekStackFrame?.()?.waitingReporter) observer.after(this, state.command);
            // At the same depth, this look only asks whether the command moved the thread.
            state.at = this.stack.length === state.depth || !block ? ADVANCING : CHOOSING;
            return block;
        case ADVANCING:
            if (block) state.at = CHOOSING;
            return block;
        default:
            return block;
        }
    }

    function goToNextBlock(this: T) {
        const state = stepping?.thread === this ? stepping : undefined;
        const at = state?.at;
        if (state) state.at = IGNORED;
        methods!.goToNextBlock?.call(this);
        if (state) state.at = at!;
    }

    const stepThread = sequencer.stepThread;
    sequencer.stepThread = thread => {
        if (observer.paused) return hold(thread);
        if (stoppedAt) {
            // Threads before the stopped one already ran in the step that stopped.
            if (runtime.threads.indexOf(thread) < runtime.threads.indexOf(stoppedAt)) return hold(thread);
            stoppedAt = undefined;
            release();
        }
        yielded.delete(thread);
        if (thread.isCompiled) return stepThread.call(sequencer, thread);
        if (thread.peekStack !== peekStack) {
            methods ??= {peekStack: thread.peekStack, goToNextBlock: thread.goToNextBlock};
            thread.peekStack = peekStack;
            thread.goToNextBlock = goToNextBlock;
        }
        const outer = stepping;
        stepping = {thread, at: ENTERING, watched: !thread.updateMonitor && Boolean(thread.target), command: '', depth: 0};
        try {
            stepThread.call(sequencer, thread);
        } finally {
            stepping = outer;
        }
        if (observer.paused) hold(thread);
    };

    const step = runtime._step;
    runtime._step = () => {
        if (observer.paused) return;
        yielded = new Set(runtime.threads.filter(thread => thread.status === YIELD_TICK));
        try {
            step.call(runtime);
        } finally {
            release();
        }
    };

    const startHats = runtime.startHats;
    runtime.startHats = (...args) => observer.paused ? [] : startHats.apply(runtime, args);

    // Compiled scripts do not go through the sequencer's loop, so new threads stay interpreted.
    for (const name of ['_pushThread', '_restartThread'] as const) {
        const create = runtime[name]!;
        runtime[name] = (...args) => {
            const options = runtime.compilerOptions;
            runtime.compilerOptions = {...options, enabled: false};
            try {
                return create.apply(runtime, args);
            } finally {
                runtime.compilerOptions = options;
            }
        };
    }
}
