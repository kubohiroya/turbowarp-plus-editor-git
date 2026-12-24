const inset = 8;

/**
 * Keeps an open modal dialog on the part of the page the reader sees. A page laid out wider than a
 * phone's screen centres its dialogs on that width, which can leave them partly off the screen.
 * A dialog that is already in view keeps the place its stylesheet gives it.
 * @returns A function that stops following the screen.
 */
export function keepDialogInView(dialog: HTMLElement): () => void {
    const window = dialog.ownerDocument.defaultView;
    const view = window?.visualViewport;
    if (!window || !view) return () => {};
    let scale = view.scale;
    let placed = false;
    const place = () => {
        if (!placed) {
            const box = dialog.getBoundingClientRect();
            const right = view.offsetLeft + view.width;
            const bottom = view.offsetTop + view.height;
            if (box.left >= view.offsetLeft - 1 && box.top >= view.offsetTop - 1 && box.right <= right + 1 && box.bottom <= bottom + 1) return;
            placed = true;
        }
        const pixels = (value: number) => `${Math.max(0, value)}px`;
        Object.assign(dialog.style, {
            margin: '0', inset: 'auto', left: pixels(view.offsetLeft + inset), top: pixels(view.offsetTop + inset),
            width: pixels(view.width - 2 * inset), height: pixels(view.height - 2 * inset), maxWidth: 'none', maxHeight: 'none'
        });
    };
    // Following a pinch would undo it: the dialog would shrink as the reader zooms in.
    const follow = () => {
        if (Math.abs(view.scale - scale) < 0.01) place();
    };
    const resize = () => {
        scale = view.scale;
        place();
    };
    place();
    view.addEventListener('scroll', follow);
    view.addEventListener('resize', follow);
    window.addEventListener('resize', resize);
    return () => {
        view.removeEventListener('scroll', follow);
        view.removeEventListener('resize', follow);
        window.removeEventListener('resize', resize);
    };
}

/**
 * Remembers the part of the page on the screen. Focusing a dialog's control can pan a phone's screen
 * over a wider page, and closing the dialog leaves it there, possibly on an empty part.
 * @returns A function that brings the remembered part back.
 */
export function rememberView(document: Document): () => void {
    const window = document.defaultView;
    const view = window?.visualViewport;
    if (!window || !view) return () => {};
    const {pageLeft, pageTop} = view;
    return () => {
        if (Math.abs(view.pageLeft - pageLeft) <= 1 && Math.abs(view.pageTop - pageTop) <= 1) return;
        // `scrollTo` moves the page but not the screen over it; bringing an element into view moves both.
        const corner = document.createElement('div');
        Object.assign(corner.style, {position: 'absolute', left: `${pageLeft}px`, top: `${pageTop}px`, width: '1px', height: '1px'});
        document.documentElement.append(corner);
        corner.scrollIntoView({block: 'start', inline: 'start', behavior: 'instant'});
        corner.remove();
    };
}
