import type {ScriptSummaryItem, ScriptValueChange} from './project-source-review-model.js';

type Pair = readonly [string, string];
const pick = ([ja, en]: Pair, locale: string) => locale.startsWith('ja') ? ja : en;

// Hat blocks name a script, as people read it in the Editor.
const hats = new Map<string, Pair>([
    ['event_whenflagclicked', ['緑の旗が押されたとき', 'When green flag clicked']],
    ['event_whenthisspriteclicked', ['このスプライトが押されたとき', 'When this sprite clicked']],
    ['event_whenstageclicked', ['ステージが押されたとき', 'When stage clicked']],
    ['event_whenkeypressed', ['キーが押されたとき', 'When key pressed']],
    ['event_whenbackdropswitchesto', ['背景が切り替わったとき', 'When backdrop switches']],
    ['event_whengreaterthan', ['値が超えたとき', 'When value exceeds']],
    ['event_whenbroadcastreceived', ['メッセージを受け取ったとき', 'When message received']],
    ['control_start_as_clone', ['クローンされたとき', 'When I start as a clone']],
    ['procedures_definition', ['定義', 'Define']]
]);

// Only blocks that summaries name; anything else is called a block.
const blocks = new Map<string, Pair>([
    ['control_repeat', ['〜回繰り返す', 'repeat'], ], ['control_forever', ['ずっと', 'forever']],
    ['control_repeat_until', ['〜まで繰り返す', 'repeat until']], ['control_while', ['〜の間繰り返す', 'while']],
    ['control_if', ['もし〜なら', 'if']], ['control_if_else', ['もし〜なら、でなければ', 'if else']],
    ['control_wait', ['〜秒待つ', 'wait']], ['motion_movesteps', ['〜歩動かす', 'move steps']],
    ['motion_turnright', ['〜度回す', 'turn']], ['motion_turnleft', ['〜度回す', 'turn']], ['motion_gotoxy', ['x座標を〜、y座標を〜にする', 'go to x y']],
    ['motion_changeyby', ['y座標を〜ずつ変える', 'change y by']], ['motion_changexby', ['x座標を〜ずつ変える', 'change x by']],
    ['motion_glidesecstoxy', ['〜秒でx座標を〜に、y座標を〜に変える', 'glide']],
    ['looks_sayforsecs', ['〜と〜秒言う', 'say for secs']], ['looks_say', ['〜と言う', 'say']],
    ['looks_switchcostumeto', ['コスチュームを〜にする', 'switch costume']], ['looks_nextcostume', ['次のコスチュームにする', 'next costume']],
    ['data_setvariableto', ['〜を〜にする', 'set variable']], ['data_changevariableby', ['〜を〜ずつ変える', 'change variable']],
    ['event_broadcast', ['〜を送る', 'broadcast']], ['sound_play', ['〜の音を鳴らす', 'play sound']]
]);

export function hatName(opcode: string, locale: string): string | undefined {
    const pair = hats.get(opcode);
    return pair && pick(pair, locale);
}

const blockName = (opcode: string, locale: string) => {
    const pair = blocks.get(opcode) ?? hats.get(opcode);
    return pair ? pick(pair, locale) : locale.startsWith('ja') ? 'ブロック' : 'a block';
};

/**
 * The command of a TurboWarp Kamishibai block, such as `sayText`, whichever extension ID the project uses for it.
 * The extension is matched by its publisher's name, so another extension's block of the same name is not taken for it.
 */
export function kamishibaiCommand(opcode: string): string | undefined {
    return /^kubohiroyakamishibai(?:runtime)?4_(?:kubohiroyakamishibairuntime4__)?([a-zA-Z]+)$/.exec(opcode)?.[1];
}

// What the inputs of Kamishibai blocks mean in a story. An input named for one command comes before the shared names.
const storyInputs = new Map<string, Pair>([
    ['sayText.TEXT', ['セリフ', 'line']], ['say.SPEC', ['セリフの指定', 'line settings']],
    ['thinkText.TEXT', ['考えていること', 'thought']], ['think.SPEC', ['考えていることの指定', 'thought settings']],
    ['setText.TEXT', ['文字', 'text']], ['setTransparency.SPEC', ['透明度', 'transparency']],
    ['narration.SPEC', ['ナレーション', 'narration']], ['animate.SPEC', ['アニメーション', 'animation']],
    ['scene.SCENE', ['シーンの名前', 'scene name']], ['scene.PROPERTIES', ['シーンの追加の設定', 'extra scene settings']],
    ['goto.SCENE', ['移動先のシーン', 'next scene']], ['bgm.SOUND', ['BGM', 'BGM']],
    ['TARGET', ['登場人物', 'character']], ['SKIN', ['コスチューム', 'costume']], ['BACKDROP', ['背景', 'backdrop']],
    ['SOUND', ['音', 'sound']], ['X', ['横の位置', 'horizontal position']], ['Y', ['縦の位置', 'vertical position']],
    ['SCALE', ['大きさ', 'size']], ['SECONDS', ['秒数', 'seconds']], ['ROTATION', ['回転', 'rotation']],
    ['DIRECTION', ['向き', 'direction']], ['LAYER', ['重なり', 'layer']], ['VOLUME', ['音量', 'volume']]
]);

/** What a changed value is in the story, such as a character's line, or undefined when it has no name people know. */
function storyInput(opcode: string, name: string, subject: string | undefined, locale: string) {
    const command = kamishibaiCommand(opcode);
    const pair = command && (storyInputs.get(`${command}.${name}`) ?? storyInputs.get(name));
    if (!pair) return undefined;
    // A changed character is named by its values, not as belonging to itself.
    const owner = name === 'TARGET' ? undefined : subject;
    if (locale.startsWith('ja')) return owner ? `${owner} の${pair[0]}` : pair[0];
    return owner ? `${owner}’s ${pair[1]}` : pair[1];
}

/** Names one changed value for the list of changes. */
export function valueName({opcode, name, subject}: ScriptValueChange, locale: string): string {
    const story = storyInput(opcode, name, subject, locale);
    if (story) return story;
    // The input's own name is an internal word, so a known block's name stands alone.
    const known = blocks.has(opcode) || hats.has(opcode);
    return known ? (locale.startsWith('ja') ? `「${blockName(opcode, locale)}」` : `“${blockName(opcode, locale)}”`) :
        locale.startsWith('ja') ? `ブロックの ${name}` : `${name} of a block`;
}

/** One phrase per summary item, in the reader's language. */
export function summaryPhrase(item: ScriptSummaryItem, locale: string): string {
    const ja = locale.startsWith('ja');
    switch (item.kind) {
    case 'hatReplaced': return ja ? `「${blockName(item.before, locale)}」を「${blockName(item.after, locale)}」に替えた` :
        `replaced “${blockName(item.before, locale)}” with “${blockName(item.after, locale)}”`;
    case 'wrapped': return ja ? `「${blockName(item.opcode, locale)}」で包んだ` : `wrapped in “${blockName(item.opcode, locale)}”`;
    case 'branchAdded': return ja ? `分岐「${blockName(item.opcode, locale)}」を追加` : `added “${blockName(item.opcode, locale)}”`;
    case 'valueChanged': {
        if (item.values && item.opcode === 'motion_movesteps' && item.name === 'STEPS') {
            const {before, after} = item.values;
            return ja ? `移動する歩数を ${before} → ${after} に変更` : `Changed the number of steps from ${before} to ${after}`;
        }
        const story = storyInput(item.opcode, item.name, item.subject, locale);
        if (story) return ja ? `${story}を変更` : `changed ${story}`;
        return ja ? `「${blockName(item.opcode, locale)}」の ${item.name} を変更` :
            `changed ${item.name} of “${blockName(item.opcode, locale)}”`;
    }
    case 'blocksAdded': return ja ? `ブロックを ${item.count} 個追加` : `added ${item.count} ${item.count === 1 ? 'block' : 'blocks'}`;
    case 'blocksRemoved': return ja ? `ブロックを ${item.count} 個削除` : `removed ${item.count} ${item.count === 1 ? 'block' : 'blocks'}`;
    case 'reordered': return ja ? 'つなぎ方だけを変更' : 'only reconnected';
    case 'moved': return ja ? '位置だけを変更' : 'only moved';
    }
}

/** The colours of the previews, said once at the top of a review. */
export const legend = (locale: string) => locale.startsWith('ja') ?
    [['added', '緑の縁と帯: 追加したブロック'], ['removed', '赤の縁と帯: 削除したブロック'], ['updated', '紫の縁と黄色の帯: 中身を変えたブロック'],
        ['part', 'オレンジの枠: 値を変えた欄']] as const :
    [['added', 'Green outline and bands: added block'], ['removed', 'Red outline and bands: removed block'], ['updated', 'Purple outline, yellow bands: block with changed contents'],
        ['part', 'Orange frame: changed value']] as const;
