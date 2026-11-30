import {confirmDialog} from '@kubohiroya/turbowarp-plus-editor-windows';

/** The words every Local Git dialog shares: the name of the × in the header bar and the cancel button. */
export const dialogWords = (locale: string) => locale.startsWith('ja') ?
    {close: '閉じる', cancel: 'キャンセル'} : {close: 'Close', cancel: 'Cancel'};

/** Asks in the shared dialog frame, in place of `window.confirm`. Resolves `true` only for the confirm button. */
export function confirmGit(document: Document, locale: string,
    options: {title: string; message: string; confirmLabel: string; destructive?: boolean}) {
    const words = dialogWords(locale);
    return confirmDialog(document, {...options, cancelLabel: words.cancel, closeLabel: words.close});
}
