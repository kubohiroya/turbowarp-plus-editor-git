import {createPlusDialog} from '@kubohiroya/turbowarp-plus-editor-windows';
import {PLAYTEST_COMPARE} from './merge-playtest.js';
import {PLAYTEST_EDITING, PLAYTEST_SOUND} from './playtest-pair.js';
import {createPlayerFrame, describeBlockingConflicts, fitPlayerFrame, PROJECT_VERSION_PREVIEW_PROJECT, PROJECT_VERSION_PREVIEW_READY,
    projectVersionPreviewMessages, type ProjectVersionPage, type ProjectVersionPlaytest} from './project-version-preview.js';

const words = {
    en: {
        title: 'Playtest side by side', sound: 'Sound from', left: 'Left', right: 'Right',
        help: 'Keys, mouse, the green flag and stop go to both players. They start together with the same random numbers, ' +
            'but can still drift apart. Edits tried here are not saved.'
    },
    ja: {
        title: '並べて試遊', sound: '音を出す画面', left: '左', right: '右',
        help: 'キー、マウス、旗、停止の操作は両方の画面に送られます。同じ乱数で同時に始まりますが、動きが少しずつずれることがあります。' +
            'ここで試した編集は保存されません。'
    }
};

export interface PlaytestPairSide {
    title: string;
    archive: ArrayBuffer;
    page: ProjectVersionPage;
    playtest: ProjectVersionPlaytest;
}

/** Runs two saved generations next to each other and passes each player's operations to the other. */
export function openPlaytestPair(document: Document, locale: string, sides: readonly [PlaytestPairSide, PlaytestPairSide]) {
    const text = locale.startsWith('ja') ? words.ja : words.en;
    const view = document.defaultView!;
    const {origin} = view.location;
    const plus = createPlusDialog(document, {title: text.title, closeLabel: projectVersionPreviewMessages(locale).close, size: 'full',
        className: 'twgit-version-preview', onRequestClose: () => plus.close()});
    const {dialog, body} = plus;
    const blocked = sides.filter(side => side.playtest.blocking.length);
    if (blocked.length) {
        for (const {title, playtest} of blocked) {
            const heading = document.createElement('h3');
            heading.textContent = title;
            body.append(heading, ...describeBlockingConflicts(document, locale, playtest.blocking));
        }
        dialog.addEventListener('close', () => dialog.remove(), {once: true});
        plus.showModal();
        return dialog;
    }

    const help = document.createElement('p');
    help.textContent = text.help;
    const players = document.createElement('div');
    players.className = 'twgit-playtest-pair';
    const {port1, port2} = new MessageChannel();
    const frames = sides.map(({title, page}) => {
        const figure = document.createElement('figure');
        const caption = document.createElement('figcaption');
        caption.textContent = title;
        const frame = createPlayerFrame(document, locale, title, page);
        fitPlayerFrame(frame);
        figure.append(caption, frame);
        players.append(figure);
        return frame;
    });

    const label = document.createElement('label');
    const sound = document.createElement('select');
    for (const [index, side] of [text.left, text.right].entries()) {
        sound.append(Object.assign(document.createElement('option'), {value: String(index), textContent: `${side} · ${sides[index].title}`}));
    }
    label.append(text.sound, ' ', sound);
    const applySound = () => frames.forEach((frame, index) =>
        frame.contentWindow?.postMessage({kind: PLAYTEST_SOUND, on: sound.value === String(index)}, origin));
    sound.onchange = applySound;
    body.append(help, label, players);

    const sent = new Set<number>();
    const receive = (event: MessageEvent) => {
        const index = frames.findIndex(frame => frame.contentWindow === event.source);
        if (index < 0 || event.origin !== origin) return;
        const {archive, playtest} = sides[index];
        if (event.data === PROJECT_VERSION_PREVIEW_READY && !sent.has(index)) {
            sent.add(index);
            const port = index ? port2 : port1;
            frames[index].contentWindow!.postMessage({kind: PROJECT_VERSION_PREVIEW_PROJECT, archive, playtest: {
                conflicts: playtest.conflicts, blocking: [], canCompare: Boolean(playtest.compare),
                pair: {port, muted: sound.value !== String(index)}
            }}, origin, [archive, port]);
        } else if (event.data?.kind === PLAYTEST_COMPARE) {
            const conflict = playtest.conflicts.find(({id}) => id === event.data.id);
            if (conflict) playtest.compare?.(conflict);
        } else if (event.data?.kind === PLAYTEST_EDITING) {
            frames[index].classList.toggle('twgit-playtest-editing', event.data.on === true);
        }
    };
    view.addEventListener('message', receive);
    dialog.addEventListener('close', () => {
        view.removeEventListener('message', receive);
        dialog.remove();
    }, {once: true});
    plus.showModal();
    return dialog;
}
