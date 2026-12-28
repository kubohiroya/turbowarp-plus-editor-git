import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {GitPanelError} from './filesystem.js';
import {duplicateMergePlan, editMergePlan, mergePlanConflictResolved, mergePlanContentId, mergePlanPreviewFiles, reviseMergePlan,
    type MergePlan, type MergePlanBranch,
    type MergePlanBuild, type MergePlanChoices, type MergePlanCodeEdit, type MergePlanFiles} from './merge-plan.js';
import type {MergePlanJournal, MergePlanScope} from './merge-plan-journal.js';
import {mergeComparisonLabel, openMergeConflictComparison} from './merge-conflict-comparison.js';
import type {ProjectBlockRenderer} from './scratch-block-diff-renderer.js';
import type {ProjectVersionPlaytest} from './project-version-preview.js';
import {mergePlanImportLimit, prepareMergePlanImport, type MergePlanImport} from './merge-plan-import.js';
import {mergePlaytestRequest, saveMergePlaytest} from './merge-playtest.js';
import {createPlaytestRecordPort, playtestRecordPicker} from './merge-playtest-record.js';
import {createMergePlanPlaytest, createMergePlanReader, type MergePlanSharePort} from './merge-plan-sharing.js';
import type {PlaytestObserver} from './merge-playtest-observation.js';
import {openPlaytestPair, type PlaytestPairSide} from './playtest-pair-dialog.js';
import {MergePlanTestView} from './merge-plan-test-view.js';
import {mergePlanTestResult, type MergePlanTestResult, type RunMergePlanTests} from './merge-plan-tests.js';
import type {MergeSide} from './project-source-merge.js';
import {labelsFor} from './messages.js';
import {More} from './more.js';

const words = {
    en: {
        title: 'Merge plans', target: 'Merge into', from: 'Bring in from', choose: 'Choose a branch',
        create: 'Create candidate', candidateOptions: 'Generations, tests and other options', sharingOptions: 'Share with other tools', duplicate: 'Duplicate', play: 'Playtest',
        playWith: 'Compare with', playPair: 'Playtest side by side', candidate: 'Candidate',
        copiedFrom: 'Copied from', unconfirmed: 'Unconfirmed changes', problems: 'Project issues',
        loading: 'Reading branches…', empty: 'No other local or fetched branches.',
        help: 'Choose a side to save a new generation, or playtest a saved generation in a separate player.',
        temporary: 'This folder supports session storage only. Candidates are kept until you reload or close the Editor.',
        storageFailed: 'Could not load or save the merge plans. The previous generations are unchanged.',
        edit: 'Choose versions for conflicting changes', generation: 'Generation', save: 'Save as new generation',
        editCode: 'Edit blocks', edited: 'Edited in the block editor',
        importCandidate: 'Import a revised candidate', importFile: 'Candidate changes file', importBase: 'Base generation ID',
        importContent: 'Base content ID', importReview: 'Review the file changes before saving this generation.',
        importResolutions: 'Use the imported changes for these conflicts', imported: 'Includes imported changes',
        importSaved: 'The revised candidate was saved as a new generation.',
        add: 'Add', replace: 'Replace', delete: 'Delete', cancelImport: 'Cancel import',
        finalize: 'Finalize this generation…', committed: 'Merge commit created',
        mergePlanImportFormat: 'Choose a version 1 candidate changes JSON file within the size limit.',
        mergePlanImportBase: 'Select the generation named by the file, or ask for changes based on this generation.',
        mergePlanImportInvalid: 'The imported project has invalid references, files or conflict resolutions.',
        mergePlanImportUnchanged: 'The file makes no changes to this generation.',
        mergePlanEditConflict: 'The new choice overlaps a manual edit. Choose it in an earlier generation, or keep the manual edit.',
        provisional: 'Unconfirmed', playtestChoice: 'Resolved in playtest', base: 'Common base', current: 'Current', incoming: 'Incoming',
        mergePlanNoBase: 'No common commit was found. Fetch more of the history and try again.',
        mergePlanMultipleBases: 'These branches have more than one common starting point.',
        share: 'Share via MCP', stopShare: 'Stop MCP sharing', token: 'MCP bearer token',
        sharing: 'This connection can read saved generations, debugger state, requested variables and recent logs for this project.'
    },
    ja: {
        title: 'マージプラン', target: '取り込み先', from: '取り込み元', choose: 'ブランチを選ぶ',
        create: '候補を作成', candidateOptions: '世代・テスト・そのほかの操作', sharingOptions: 'ほかのツールとの共有', duplicate: '複製', play: '試遊',
        playWith: '比べる世代', playPair: '並べて試遊', candidate: '候補',
        copiedFrom: '複製元', unconfirmed: '未確認の変更', problems: '作品データの問題',
        loading: 'ブランチを読み込み中…', empty: 'ほかのローカルブランチや取得済みブランチがありません。',
        help: '競合箇所の採用元を選んで新しい世代を保存し、保存した世代を別のプレーヤーで試せます。',
        temporary: 'このフォルダの候補は、Plus Editorを再読み込みするか閉じるまで保持されます。',
        storageFailed: 'マージプランを読み込みまたは保存できませんでした。保存済みの世代は残っています。',
        edit: '競合箇所の採用元を選ぶ', generation: '世代', save: '新しい世代として保存',
        editCode: 'ブロックを編集', edited: 'ブロックを直接編集済み',
        importCandidate: '修正候補を取り込む', importFile: '修正候補のファイル', importBase: '元の世代ID',
        importContent: '元の内容ID', importReview: 'ファイルの変更を確認してから、新しい世代として保存してください。',
        importResolutions: '次の競合に取り込んだ変更を採用する', imported: '外部から取り込んだ変更を含む',
        importSaved: '修正候補を新しい世代として保存しました。',
        add: '追加', replace: '置換', delete: '削除', cancelImport: '取り込みをキャンセル',
        finalize: 'この世代をマージとして確定…', committed: 'マージコミットを作成しました',
        mergePlanImportFormat: '形式がバージョン1で、サイズ上限内の修正候補JSONを選んでください。',
        mergePlanImportBase: 'ファイルが指定する元の世代を選ぶか、この世代を元にした修正を用意してください。',
        mergePlanImportInvalid: '取り込んだ作品の参照・ファイル・競合の指定に問題があります。',
        mergePlanImportUnchanged: 'この世代に取り込める変更がありません。',
        mergePlanEditConflict: '採用元の変更と直接編集が重なっています。前の世代で採用元を選ぶか、直接編集の内容を残してください。',
        provisional: '未確認', playtestChoice: '試遊で編集済み', base: '共通の元', current: '取り込み先', incoming: '取り込み元',
        mergePlanNoBase: '共通のコミットが見つかりません。履歴を取得してからやり直してください。',
        mergePlanMultipleBases: 'このブランチには共通の起点が複数あります。',
        share: 'MCPで共有', stopShare: 'MCP共有を停止', token: 'MCPアクセストークン',
        sharing: 'この接続で、この作品の保存済み世代、試遊の停止位置、指定された変数・リスト、直近のログを読み取れます。'
    }
};

interface Props {
    document: Document;
    locale: string;
    context: object;
    journal: MergePlanJournal;
    persistent: boolean;
    branch?: string;
    head: string | null;
    suggestion?: {ref: string};
    branches(current: string): Promise<MergePlanBranch[]>;
    scope(): Promise<MergePlanScope & {guard(): void}>;
    create(expected: {branch: string; head: string}, from: string): Promise<MergePlanBuild>;
    play(plan: MergePlan, files: MergePlanFiles, title: string, playtest: ProjectVersionPlaytest, observe?: PlaytestObserver): Promise<void>;
    renderComparison?: ProjectBlockRenderer;
    share?: MergePlanSharePort;
    validate?(files: MergePlanFiles): void;
    runTests?: RunMergePlanTests;
    finalize?(plan: MergePlan, files: MergePlanFiles, title: string, result: MergePlanTestResult | null): Promise<string | undefined>;
    edit?(plan: MergePlan, files: MergePlanFiles, title: string, save: (edit: MergePlanCodeEdit) => Promise<string>):
        Promise<string | undefined>;
}

export function MergePlanPanel({document, locale, context, journal, persistent, branch, head, branches, scope, create, play, edit,
    share, validate, runTests, finalize, renderComparison, suggestion}: Props) {
    const text = locale.startsWith('ja') ? words.ja : words.en;
    const labels = labelsFor(locale);
    const [open, setOpen] = useState(false);
    const [available, setAvailable] = useState<MergePlanBranch[]>();
    const [selected, setSelected] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [plans, setPlans] = useState<MergePlan[]>();
    const [storageError, setStorageError] = useState(false);
    const [committed, setCommitted] = useState('');
    const [playtestImport, setPlaytestImport] = useState<{plan: MergePlan; context: object}>();
    const operation = useRef(false);
    const activeContext = useRef<object | null>(context);
    activeContext.current = context;
    useEffect(() => () => {activeContext.current = null;}, []);
    const branchReader = useRef(branches);
    branchReader.current = branches;
    const scopeReader = useRef(scope);
    scopeReader.current = scope;
    const playtest = useMemo(createMergePlanPlaytest, [context]);
    const [connection, setConnection] = useState<{url: string; token: string; context: object}>();
    const sharing = connection?.context === context ? connection : undefined;
    useEffect(() => {
        if (!sharing || !share) return;
        return () => {void share.stop(sharing.token).catch(() => {});};
    }, [share, sharing]);

    useEffect(() => {
        if (suggestion) {setSelected(suggestion.ref); setOpen(true);}
    }, [suggestion]);
    useEffect(() => {
        if (!open || !branch || !head) return;
        let active = true;
        setAvailable(undefined);
        void branchReader.current(branch).then(next => {
            if (active) setAvailable(next);
        }, () => {
            if (!active) return;
            setAvailable([]);
            setError(labels.failed);
        });
        return () => {active = false;};
    }, [open, branch, head, context, labels.failed]);
    useEffect(() => {
        if (!open) return;
        let active = true;
        setPlans(undefined);
        setStorageError(false);
        void scopeReader.current().then(async current => {
            const saved = await journal.list(current);
            current.guard();
            if (active) setPlans(saved);
        }).catch(() => {
            if (active) setStorageError(true);
        });
        return () => {active = false;};
    }, [open, context, journal]);

    const name = (index: number) => `${text.candidate} ${index + 1}`;
    const message = (failure: unknown) => {
        if (!(failure instanceof GitPanelError)) return labels.failed;
        const {code} = failure;
        if (Object.hasOwn(text, code)) return text[code as keyof typeof text];
        const localized = labels[code as keyof typeof labels];
        return typeof localized === 'string' ? localized : labels.failed;
    };
    const act = async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
        if (operation.current) return undefined;
        operation.current = true;
        setBusy(true);
        setError('');
        try {
            const result = await action();
            return activeContext.current === context ? result : undefined;
        } catch (failure) {
            if (activeContext.current === context) setError(failure instanceof DOMException ? text.storageFailed : message(failure));
        } finally {
            operation.current = false;
            if (activeContext.current) setBusy(false);
        }
    };
    const add = async (plan: MergePlan, files?: MergePlanFiles, seed?: MergePlanBuild['seed']) => {
        if (activeContext.current !== context) throw new GitPanelError('changed');
        const current = await scope();
        current.guard();
        if (current.folder !== plan.folder) throw new GitPanelError('changed');
        await journal.append({root: current.root, folder: current.folder}, plan, files, seed);
        current.guard();
        setPlans(previous => [...(previous ?? []), plan]);
        return plan.id;
    };
    const prepareImport = async (plan: MergePlan, file: File) => {
        if (file.size > mergePlanImportLimit) throw new GitPanelError('mergePlanImportFormat');
        const content = await file.text();
        return prepareMergePlanImport(plan, await journal.files(plan), content, validate!);
    };
    const saveImport = async (draft: MergePlanImport) => {
        const revision = await draft.save();
        return add(revision.plan, revision.files);
    };
    const testGeneration = async (plan: MergePlan, signal: AbortSignal) => {
        try {
            const current = await scope();
            if (current.folder !== plan.folder) throw new GitPanelError('changed');
            const files = await journal.files(plan);
            if (await mergePlanContentId(files) !== plan.contentId) throw new GitPanelError('mergeCommitInvalid');
            current.guard();
            let result: MergePlanTestResult;
            try {
                signal.throwIfAborted();
                const report = await runTests!(mergePlanPreviewFiles(files), signal);
                signal.throwIfAborted();
                result = mergePlanTestResult(plan, report);
            } catch (error) {
                result = signal.aborted ? mergePlanTestResult(plan, undefined, undefined, true) :
                    mergePlanTestResult(plan, undefined, error instanceof Error ? error.message : String(error));
            }
            await journal.saveTestResult(result);
            return result;
        } catch (failure) {
            if (activeContext.current === context) setError(failure instanceof DOMException ? text.storageFailed : message(failure));
        }
    };
    const branchRef = available?.some(item => item.ref === selected) ? selected : '';
    const groups = new Map<string, MergePlan[]>();
    for (const plan of plans ?? []) {
        const existing = groups.get(plan.planId);
        if (existing) existing.push(plan);
        else groups.set(plan.planId, [plan]);
    }
    const names = new Map([...groups.keys()].map((id, index) => [id, name(index)]));
    const others = [...groups].flatMap(([id, generations]) => generations.map((plan, index) =>
        ({plan, title: `${names.get(id)} · ${text.generation} ${index + 1}`})));
    const close = () => {
        setOpen(false);
        setPlaytestImport(undefined);
        setAvailable(undefined);
        setSelected('');
        setError('');
        setCommitted('');
    };
    return <>
        <button type="button" className="twgit-panel-action"
            onClick={() => setOpen(true)}>{text.title}</button>
        {open && createPortal(<PlusDialogFrame title={text.title} closeLabel={labels.close} size="large"
            className="twgit-merge-plan-dialog" dismissible={!busy} onRequestClose={close}>
            <p>{text.help}</p>
            {!persistent && <p>{text.temporary}</p>}
            {storageError && <p role="alert">{text.storageFailed}</p>}
            {branch && head && <form className="twgit-merge-plan-create" onSubmit={event => {
                event.preventDefault();
                if (branchRef) void act(async () => {
                    const {plan, files, seed} = await create({branch, head}, branchRef);
                    return add(plan, files, seed);
                });
            }}>
                <p>{text.target} <code>{branch}</code> <small>{head.slice(0, 12)}</small></p>
                <label>{text.from}{' '}
                    <select value={branchRef} disabled={busy || !available?.length}
                        onChange={event => setSelected(event.currentTarget.value)}>
                        <option value="">{text.choose}</option>
                        {available?.map(item => <option key={item.ref} value={item.ref}>{item.name}</option>)}
                    </select>
                </label>
                <button type="submit" disabled={busy || !branchRef || !plans}>{text.create}</button>
                {!available && <p role="status">{text.loading}</p>}
                {!!available && !available.length && !error && <p>{text.empty}</p>}
            </form>}
            {busy && <p role="status">{labels.loading}</p>}
            {error && <p role="alert">{error}</p>}
            {committed && <p role="status">{text.committed} <code>{committed}</code></p>}
            {[...groups].map(([id, generations]) => {
                const original = plans?.find(plan => plan.id === generations[0].copiedFrom);
                return <Candidate key={id} text={text} name={names.get(id)!} generations={generations} busy={busy}
                    compareLabel={mergeComparisonLabel(locale)}
                    compare={renderComparison && ((plan, id) => void act(async () => {
                        const seed = await journal.seed(plan);
                        if (activeContext.current === context) openMergeConflictComparison(document, locale, plan, seed, id, renderComparison);
                    }))}
                    renderTests={runTests && (plan => <MergePlanTestView document={document} locale={locale}
                        plan={plan} journal={journal} busy={busy} run={signal => testGeneration(plan, signal)}/>)}
                    copiedFrom={original && names.get(original.planId)}
                    duplicate={plan => void act(() => add(duplicateMergePlan(plan)))}
                    play={(plan, title) => void act(async () => {
                        const files = await journal.files(plan);
                        const seed = await journal.seed(plan);
                        const request: ProjectVersionPlaytest = mergePlaytestRequest(plan, files, seed);
                        request.saveGeneration = async edits => {
                            const revision = await saveMergePlaytest(plan, files, seed, request, edits);
                            await add(revision.plan, revision.files);
                        };
                        if (renderComparison) request.compare = point => {
                            if (point.conflictId && activeContext.current === context) {
                                openMergeConflictComparison(document, locale, plan, seed, point.conflictId, renderComparison, point);
                            }
                        };
                        if (validate) request.importRevision = () => setPlaytestImport({plan, context});
                        const pick = persistent && !request.blocking.length ? playtestRecordPicker(document) : undefined;
                        const session = sharing || pick ? playtest.bind(plan) : undefined;
                        if (pick && session) {
                            const current = await scope();
                            if (current.folder !== plan.folder) throw new GitPanelError('changed');
                            request.record = createPlaytestRecordPort(current, plan, files, journal, session.capture, pick);
                        }
                        return play(plan, files, title, request, session?.observe);
                    })}
                    others={others}
                    playPair={(left, right) => void act(async () => {
                        const sides: PlaytestPairSide[] = [];
                        for (const {plan, title} of [left, right]) {
                            const files = await journal.files(plan);
                            const seed = await journal.seed(plan);
                            const request: ProjectVersionPlaytest = mergePlaytestRequest(plan, files, seed);
                            if (renderComparison) request.compare = point => {
                                if (point.conflictId && activeContext.current === context) {
                                    openMergeConflictComparison(document, locale, plan, seed, point.conflictId, renderComparison, point);
                                }
                            };
                            request.collect = (archive, page) => sides.push({title, archive, page, playtest: request});
                            await play(plan, files, title, request);
                        }
                        // The host may have refused a side, or the panel may show another repository by now.
                        if (sides.length === 2 && activeContext.current === context) {
                            openPlaytestPair(document, locale, [sides[0], sides[1]]);
                        }
                    })}
                    edit={edit && ((plan, title) => act(async () => {
                        const files = await journal.files(plan);
                        return edit(plan, files, title, async changes => {
                            const revision = await editMergePlan(plan, files, changes);
                            return add(revision.plan, revision.files);
                        });
                    }))}
                    prepareImport={validate && ((plan, file) => act(() => prepareImport(plan, file)))}
                    saveImport={draft => act(() => saveImport(draft))}
                    finalize={finalize && (async (plan, title) => {
                        const oid = await act(async () => finalize(plan, await journal.files(plan), title, await journal.testResult(plan)));
                        if (oid) setCommitted(oid);
                    })}
                    revise={(plan, choices) => act(async () => {
                        const revision = await reviseMergePlan(plan, await journal.seed(plan), choices,
                            plan.edited ? await journal.files(plan) : undefined);
                        return add(revision.plan, revision.files);
                    })}/>;
            })}
            {share && <More label={text.sharingOptions} open={!!sharing}>
                {(sharing ? <div className="twgit-merge-plan-sharing">
                <p>{text.sharing}</p>
                <label>MCP URL <input readOnly value={sharing.url} onFocus={event => event.currentTarget.select()}/></label>
                <label>{text.token} <input readOnly value={sharing.token} onFocus={event => event.currentTarget.select()}/></label>
                <button type="button" disabled={busy} onClick={() => void act(async () => {
                    await share.stop(sharing.token);
                    setConnection(undefined);
                })}>{text.stopShare}</button>
            </div> : <button type="button" disabled={busy || !plans} onClick={() => void act(async () => {
                const current = await scope();
                const read = createMergePlanReader(journal, current, playtest);
                const result = await share.start({repository: current.root.name, folder: current.folder}, read);
                if (!result) return;
                if (activeContext.current === context) setConnection({...result, context});
                else await share.stop(result.token);
            })}>{text.share}</button>)}
            </More>}
        </PlusDialogFrame>, document.body)}
        {open && playtestImport?.context === context && createPortal(<PlaytestImportDialog text={text} plan={playtestImport.plan}
            prepare={file => prepareImport(playtestImport.plan, file)} save={saveImport} label={labels.close}
            errorText={message} close={() => setPlaytestImport(undefined)}/>, document.body)}
    </>;
}

interface TitledPlan {plan: MergePlan; title: string}

function Candidate({text, name, generations, busy, copiedFrom, duplicate, play, playPair, others, revise, edit, prepareImport, saveImport, finalize,
    renderTests, compare, compareLabel}: {
    text: typeof words.en;
    name: string;
    generations: MergePlan[];
    busy: boolean;
    copiedFrom?: string;
    duplicate(plan: MergePlan): void;
    play(plan: MergePlan, title: string): void;
    /** Every saved generation, in the order the panel lists them. */
    others: readonly TitledPlan[];
    playPair(left: TitledPlan, right: TitledPlan): void;
    edit?(plan: MergePlan, title: string): Promise<string | undefined>;
    revise(plan: MergePlan, choices: MergePlanChoices): Promise<string | undefined>;
    prepareImport?(plan: MergePlan, file: File): Promise<MergePlanImport | undefined>;
    saveImport(draft: MergePlanImport): Promise<string | undefined>;
    finalize?(plan: MergePlan, title: string): Promise<void>;
    renderTests?(plan: MergePlan): React.ReactNode;
    compareLabel: string;
    compare?(plan: MergePlan, id: string): void;
}) {
    const [selected, setSelected] = useState('');
    const [other, setOther] = useState('');
    const plan = generations.find(item => item.id === selected) ?? generations[generations.length - 1];
    const generation = (index: number) => `${text.generation} ${index + 1}`;
    const unconfirmed = plan.conflicts.filter(conflict => !mergePlanConflictResolved(plan, conflict.id)).length;
    const title = `${name} · ${generation(generations.indexOf(plan))}`;
    const choices = others.filter(item => item.plan.id !== plan.id);
    // The generation it was made from is the likely one to compare with.
    const partner = choices.find(item => item.plan.id === other) ??
        choices.find(item => item.plan === generations[generations.indexOf(plan) - 1]) ?? choices[0];
    return <section aria-label={name} className="twgit-merge-candidate">
        <h3>{name}{generations.length > 1 && <small> · {generation(generations.indexOf(plan))}</small>}</h3>
        <p><code>{plan.inputs.incoming.name} @{plan.inputs.incoming.oid.slice(0, 8)}</code> →{' '}
            <code>{plan.inputs.current.name} @{plan.inputs.current.oid.slice(0, 8)}</code>
            {copiedFrom && <small> · {text.copiedFrom} {copiedFrom}</small>}</p>
        {plan.edited && <p>{plan.imported ? text.imported : text.edited}</p>}
        {plan.conflicts.length > 0 && <details open={unconfirmed > 0}>
            <summary>{text.edit} · {text.unconfirmed} {unconfirmed}</summary>
            <ConflictChoices key={plan.id} text={text} plan={plan} busy={busy}
                compareLabel={compareLabel} compare={compare && (id => compare(plan, id))}
                save={async choices => {
                    const id = await revise(plan, choices);
                    if (id) setSelected(id);
                }}/>
        </details>}
        {plan.problems > 0 && <p>{text.problems} · {plan.problems}</p>}
        <div className="twgit-merge-plan-actions">
            <button type="button" disabled={busy} onClick={() => play(plan, `${text.play} · ${title}`)}>{text.play}</button>
            {finalize && <button type="button" className="twgit-primary" disabled={busy} onClick={() => void finalize(plan, title)}>{text.finalize}</button>}
        </div>
        <details className="twgit-more"><summary>{text.candidateOptions}</summary>
        <label>{text.generation}{' '}
            <select value={plan.id} disabled={busy} onChange={event => setSelected(event.currentTarget.value)}>
                {generations.map((item, index) => <option key={item.id} value={item.id}>{generation(index)}</option>)}
            </select>
        </label>
        <div className="twgit-merge-plan-actions">
            <button type="button" disabled={busy} onClick={() => duplicate(plan)}>{text.duplicate}</button>
            {edit && <button type="button" disabled={busy} onClick={async () => {
                const id = await edit(plan, `${text.editCode} · ${title}`);
                if (id) setSelected(id);
            }}>{text.editCode}</button>}
        </div>
        {partner && <div className="twgit-merge-plan-actions">
            <label>{text.playWith}{' '}
                <select value={partner.plan.id} disabled={busy} onChange={event => setOther(event.currentTarget.value)}>
                    {choices.map(item => <option key={item.plan.id} value={item.plan.id}>{item.title}</option>)}
                </select>
            </label>
            <button type="button" disabled={busy} onClick={() => playPair({plan, title}, partner)}>{text.playPair}</button>
        </div>}
        {renderTests?.(plan)}
        {prepareImport && <CandidateImport key={plan.id} text={text} plan={plan} busy={busy}
            prepare={file => prepareImport(plan, file)}
            save={async draft => {
                const id = await saveImport(draft);
                if (id) setSelected(id);
            }}/>}
        </details>
    </section>;
}

const conflictLabel = (conflict: MergePlan['conflicts'][number]) =>
    [conflict.path, conflict.target, conflict.detail].filter(Boolean).join(' · ');

function PlaytestImportDialog({text, plan, prepare, save, label, errorText, close}: {
    text: typeof words.en; plan: MergePlan;
    prepare(file: File): Promise<MergePlanImport>;
    save(draft: MergePlanImport): Promise<string>;
    label: string;
    errorText(error: unknown): string;
    close(): void;
}) {
    const pending = useRef(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const run = async <T,>(action: () => Promise<T>) => {
        if (pending.current) return undefined;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            return await action();
        } catch (error) {
            setError(error instanceof DOMException ? text.storageFailed : errorText(error));
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };
    return <PlusDialogFrame title={text.importCandidate} closeLabel={label} className="twgit-merge-plan-dialog"
        dismissible={!busy} onRequestClose={() => {if (!pending.current) close();}}>
        {saved ? <p role="status">{text.importSaved}</p> : <CandidateImport text={text} plan={plan} open busy={busy}
            prepare={file => run(() => prepare(file))} save={async draft => {
                if (await run(() => save(draft))) setSaved(true);
            }}/>}
        {error && <p role="alert">{error}</p>}
    </PlusDialogFrame>;
}

function CandidateImport({text, plan, busy, prepare, save, open}: {
    text: typeof words.en; plan: MergePlan; busy: boolean; open?: boolean;
    prepare(file: File): Promise<MergePlanImport | undefined>;
    save(draft: MergePlanImport): Promise<void>;
}) {
    const [draft, setDraft] = useState<MergePlanImport>();
    return <details className="twgit-merge-import" open={open}>
        <summary>{text.importCandidate}</summary>
        <p>{text.importBase} <code>{plan.id}</code><br/>{text.importContent} <code>{plan.contentId}</code></p>
        <label>{text.importFile}{' '}
            <input type="file" accept=".json,application/json" disabled={busy} onChange={async event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                setDraft(undefined);
                if (file) setDraft(await prepare(file));
            }}/>
        </label>
        {draft && <form onSubmit={event => {event.preventDefault(); if (!busy) void save(draft);}}>
            <p>{text.importReview}</p>
            <ul>{draft.changes.map(({path, kind}) => <li key={path}>{text[kind]} <code>{path}</code></li>)}</ul>
            {!!draft.resolutions.length && <>
                <p>{text.importResolutions}</p>
                <ul>{draft.resolutions.map(conflict => <li key={conflict.id}>{conflictLabel(conflict)}</li>)}</ul>
            </>}
            <button type="submit" disabled={busy}>{text.save}</button>{' '}
            <button type="button" disabled={busy} onClick={() => setDraft(undefined)}>{text.cancelImport}</button>
        </form>}
    </details>;
}

function ConflictChoices({text, plan, busy, save, compare, compareLabel}: {
    text: typeof words.en; plan: MergePlan; busy: boolean; save(choices: MergePlanChoices): Promise<void>;
    compareLabel: string; compare?(id: string): void;
}) {
    const [choices, setChoices] = useState<Record<string, MergeSide>>(() => ({...plan.choices}));
    const changed = plan.conflicts.some(({id}) => choices[id] !== plan.choices[id]);
    return <form onSubmit={event => {event.preventDefault(); if (changed && !busy) void save(choices);}}>
        <ol className="twgit-merge-choices">
            {plan.conflicts.map(conflict => <li key={conflict.id}>
                <label>{conflictLabel(conflict)}
                    <select value={choices[conflict.id] ?? ''} disabled={busy} onChange={event => {
                        const side = event.currentTarget.value as MergeSide | '';
                        setChoices(previous => {
                            const next = {...previous};
                            if (side) next[conflict.id] = side;
                            else delete next[conflict.id];
                            return next;
                        });
                    }}>
                        <option value="">{plan.importedResolutions?.includes(conflict.id) ? text.imported :
                            plan.playtestResolutions?.includes(conflict.id) ? text.playtestChoice : text.provisional}</option>
                        <option value="base">{text.base}</option>
                        <option value="current">{text.current} · {plan.inputs.current.name}</option>
                        <option value="incoming">{text.incoming} · {plan.inputs.incoming.name}</option>
                    </select>
                </label>
                {compare && <button type="button" disabled={busy} onClick={() => compare(conflict.id)}>{compareLabel}</button>}
            </li>)}
        </ol>
        <button type="submit" disabled={!changed || busy}>{text.save}</button>
    </form>;
}
