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
