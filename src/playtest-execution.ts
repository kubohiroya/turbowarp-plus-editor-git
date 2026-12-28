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

// scratch-vm's thread statuses.
const RUNNING = 0;
const YIELD = 2;
const YIELD_TICK = 3;

/** Where the sequencer is in the loop that runs a thread's commands. */
type Position =
    | 'outside'
    /** The first look at the thread, before the loop. */
    | 'entering'
    /** The next look picks the command to run. */
    | 'choosing'
    /** A command is running. */
    | 'running'
    /** A command has finished; the next look decides where to go from it. */
    | 'finished'
    /** Leaving finished branches until there is a command to run. */
    | 'advancing';

export function observePlaytestExecution<T extends PlaytestThread>(runtime: PlaytestRuntime<T>,
    observer: PlaytestExecutionObserver<T>) {
    const {sequencer} = runtime;
    if (!sequencer?.stepThread || !runtime._step || !runtime.startHats || !runtime._pushThread || !runtime._restartThread) {
        throw new Error('Playtest execution cannot be observed');
    }
    const entries = new WeakMap<T, () => void>();
    // Threads that must not run in this step, with the status to give back when it ends.
    const held = new Map<T, number | undefined>();
    // The sequencer clears a single-tick yield before it steps the thread, so remember who had one.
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

    /** The sequencer looks at the top of the stack at known points of its loop. Follow them on this thread. */
    const watch = (thread: T) => {
        const peek = thread.peekStack;
        const goToNextBlock = thread.goToNextBlock;
        const observed = () => !thread.updateMonitor && Boolean(thread.target);
        let position: Position = 'outside';
        let command = '';
        let depth = 0;
        let glow: unknown = (thread as {blockGlowInFrame?: unknown}).blockGlowInFrame;

        const choose = (block: string | null) => {
            if (!block) {
                position = 'outside';
                return block;
            }
            if (observed() && !observer.before(thread, block)) {
                position = 'outside';
                stoppedAt = thread;
                // An empty top ends the loop before the command or any of its inputs run.
                return null;
            }
            command = block;
            depth = thread.stack.length;
            position = 'running';
            return block;
        };
        const advance = (block: string | null) => {
            position = block ? 'choosing' : 'advancing';
            return block;
        };
        thread.peekStack = () => {
            const block = peek.call(thread);
            switch (position) {
            case 'entering':
                position = 'choosing';
                return block;
            case 'choosing':
                return choose(block);
            case 'finished':
                if (observed() && !thread.peekStackFrame?.()?.waitingReporter) observer.after(thread, command);
                // At the same depth, this look only asks whether the command moved the thread.
                if (thread.stack.length !== depth) return advance(block);
                position = 'advancing';
                return block;
            case 'advancing':
                return advance(block);
            default:
                return block;
            }
        };
        thread.goToNextBlock = () => {
            const resume = position;
            position = 'outside';
            goToNextBlock?.call(thread);
            position = resume;
        };
        // The sequencer records the command it has just run here.
        Object.defineProperty(thread, 'blockGlowInFrame', {
            configurable: true,
            enumerable: true,
            get: () => glow,
            set: (value: unknown) => {
                glow = value;
                if (position !== 'running') return;
                // A yielded thread either leaves the loop or, inside a warp, runs the same command again.
                position = thread.status === RUNNING ? 'finished' : thread.status === YIELD ? 'choosing' : 'outside';
            }
        });
        return () => {position = 'entering';};
    };

    const stepThread = sequencer.stepThread;
    sequencer.stepThread = thread => {
        if (observer.paused) return hold(thread);
        if (stoppedAt) {
            // Threads before the stopped one already ran in the step that stopped.
            if (runtime.threads.indexOf(thread) < runtime.threads.indexOf(stoppedAt)) return hold(thread);
            stoppedAt = undefined;
            release();
        }
        if (thread.isCompiled) return stepThread.call(sequencer, thread);
        let enter = entries.get(thread);
        if (!enter) entries.set(thread, enter = watch(thread));
        enter();
        stepThread.call(sequencer, thread);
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
