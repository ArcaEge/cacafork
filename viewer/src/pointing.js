// Where the pointer is in a view: a click there, and what lights up before it.
// Both ask the same `aim`, so what is lit is always what a click would take.

// A press that moves further than this, in pixels, is a drag.
const CLICK = 4;
// How long the view has to be still before anything lights up again, in
// milliseconds: what passes under the pointer meanwhile isn't pointed at.
const SETTLE = 150;
// Looking that takes longer than this is followed by a rest as long as it
// took, so that the page keeps up in a design of thousands of parts.
const QUICK = 8;

// Listens on `element`. `aim({ clientX, clientY, timeStamp })` gives what a
// click there would do, { lit, act(event) }, or null for nothing: `lit` stands
// for what it is done to, and is the same object for as long as nothing about
// that changes, or null where there is nothing to show. `light(lit, drawing)` is
// told when that is another one, or null, and draws it, unless the view is
// about to be drawn anyway. `taken()` is whether something else had the press,
// and `busy()` whether something else would take one now.
export function pointing({ element, aim, light, taken = () => false, busy = () => false, signal, frame = (look) => requestAnimationFrame(look), now = () => performance.now() }) {
    let down = null;
    // Where the pointer last was, unless it is gone. A finger is never there.
    let at = null;
    // Gives what to light for a place outside the view, like a row in a list.
    let elsewhere = null;
    let shown = null;
    let asked = false;
    let rest = 0;
    let moving = 0;
    let timer = 0;

    function show(lit, drawing = false) {
        if (lit === shown) return;
        shown = lit;
        light(lit, drawing);
    }
    const isDrag = ({ clientX, clientY }) => Math.hypot(clientX - down.clientX, clientY - down.clientY) > CLICK;

    function look() {
        if (signal?.aborted) return;
        if (elsewhere) { show(elsewhere()); return; }
        if (!at || moving || (down && isDrag(at)) || busy()) { show(null); return; }
        const began = now();
        show(aim(at)?.lit || null);
        const took = now() - began;
        rest = took > QUICK ? now() + took : 0;
    }
    // Once a frame at most, however often the pointer moves.
    function soon() {
        if (asked) return;
        asked = true;
        const next = () => frame(() => { asked = false; look(); });
        const wait = rest - now();
        if (wait > 0) timer = setTimeout(next, wait);
        else next();
    }

    const place = ({ clientX, clientY, timeStamp }) => ({ clientX, clientY, timeStamp });
    element.addEventListener('pointerdown', (event) => {
        down = place(event);
        at = event.pointerType === 'touch' ? null : down;
        // Without waiting for the next frame, so that a quick press never
        // leaves the last thing lit that the pointer went over.
        if (at) look();
        else show(null);
    }, { signal });
    element.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        at = place(event);
        // A drag puts it out at once.
        if (down && isDrag(at)) show(null);
        else soon();
    }, { signal });
    element.addEventListener('pointerup', (event) => {
        const click = !taken() && down && !isDrag(event);
        down = null;
        at = event.pointerType === 'touch' ? null : place(event);
        if (click) {
            const target = aim(event);
            // What it takes is drawn as taken, and no longer as lit.
            show(null, true);
            target?.act(event);
        }
        soon();
    }, { signal });
    for (const type of ['pointerleave', 'pointercancel']) {
        element.addEventListener(type, () => {
            at = null;
            if (type === 'pointercancel') down = null;
            if (!elsewhere) show(null);
        }, { signal });
    }
    signal?.addEventListener('abort', () => { clearTimeout(timer); clearTimeout(moving); });

    return {
        // The view is about to be drawn for some other reason, and was `turned`
        // (moved, zoomed) since the last time or not: something else may be
        // under the pointer now.
        drawing(turned) {
            if (!at && !elsewhere) return;
            if (turned && !elsewhere) {
                show(null, true);
                clearTimeout(moving);
                moving = setTimeout(() => { moving = 0; soon(); }, SETTLE);
            } else soon();
        },
        // The pointer is outside the view, on what `lit()` gives, or on nothing.
        over(lit) {
            if (!lit && !elsewhere) return;
            elsewhere = lit;
            soon();
        },
    };
}

// Gives what was made for the same `parts` the last time, or `make()`.
export function remembered() {
    let last = null;
    return (parts, make) => {
        if (!last || last.parts.length !== parts.length || parts.some((part, k) => part !== last.parts[k])) last = { parts, made: make() };
        return last.made;
    };
}
