/**
 * Zooms with Ctrl and the wheel, which is also a trackpad's pinch, with Safari's gesture events and with two fingers.
 * `change` gets the amount to add to `current()` and the point of the gesture. Returns a function that stops listening.
 */
export function listenZoomGestures(element: HTMLElement, current: () => number,
    change: (amount: number, point?: {clientX: number; clientY: number}) => void): () => void {
    let gesture: {zoom: number; distance?: number} | null = null;
    const wheel = (event: WheelEvent) => {
        if (!event.ctrlKey) return;
        event.preventDefault();
        if (gesture) return;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
        change(current() * (Math.exp(-event.deltaY * unit * .01) - 1), event);
    };
    const gestureStart = (event: Event) => {event.preventDefault();gesture = {zoom: current()};};
    const gestureChange = (event: Event) => {
        event.preventDefault();
        const pinch = event as Event & {scale: number; clientX?: number; clientY?: number};
        if (gesture && Number.isFinite(pinch.scale)) change(gesture.zoom * pinch.scale - current(),
            pinch.clientX === undefined || pinch.clientY === undefined ? undefined : {clientX: pinch.clientX, clientY: pinch.clientY});
    };
    const end = () => {gesture = null;};
    const distance = ({touches}: TouchEvent) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const touchStart = (event: TouchEvent) => {
        if (event.touches.length !== 2) return;
        event.preventDefault();gesture = {zoom: current(), distance: distance(event)};
    };
    const touchMove = (event: TouchEvent) => {
        if (event.touches.length !== 2 || !gesture?.distance) return;
        event.preventDefault();
        const [first, second] = [event.touches[0], event.touches[1]];
        change(gesture.zoom * distance(event) / gesture.distance - current(),
            {clientX: (first.clientX + second.clientX) / 2, clientY: (first.clientY + second.clientY) / 2});
    };
    const listeners: [string, EventListener][] = [['wheel', wheel as EventListener], ['gesturestart', gestureStart],
        ['gesturechange', gestureChange], ['gestureend', end], ['touchstart', touchStart as EventListener],
        ['touchmove', touchMove as EventListener], ['touchend', end], ['touchcancel', end]];
    for (const [name, handler] of listeners) element.addEventListener(name, handler, {passive: false});
    return () => {for (const [name, handler] of listeners) element.removeEventListener(name, handler);};
}
