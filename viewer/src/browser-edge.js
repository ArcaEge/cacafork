import { el } from './dom.js';

// The right edge of the browser, or of a board's lists: dragged, or moved with the
// arrow keys, it sets how wide that is, kept for next time. A double click puts it
// back. viewer.css keeps the width within the view (.is-browser-sized), and the
// toolbar clear of it.

const STEP = 24;
// Under this it would be hard to find again.
const LEAST = 120;

// `stage` holds the browser, `pane`, or several that take turns and are as wide as
// each other. `key` is where the width is kept. Gives what stops it.
export function browserEdge(stage, pane, { key = 'caca-browser-width', label = 'Width of the browser', ResizeObserver = globalThis.ResizeObserver } = {}) {
    const edge = el('div', 'cad-browser-edge');
    edge.tabIndex = 0;
    edge.title = 'Drag to resize. Double-click to reset.';
    edge.setAttribute('role', 'separator');
    edge.setAttribute('aria-orientation', 'vertical');
    edge.setAttribute('aria-label', label);
    edge.setAttribute('aria-valuemin', String(LEAST));
    pane.after(edge);

    const width = () => Math.round(pane.getBoundingClientRect().width);
    let wanted = 0;
    const set = (to) => {
        wanted = to ? Math.max(LEAST, Math.round(to)) : 0;
        stage.classList.toggle('is-browser-sized', wanted > 0);
        if (wanted) stage.style.setProperty('--cad-browser-width', `${wanted}px`);
        else stage.style.removeProperty('--cad-browser-width');
    };
    const keep = () => {
        try {
            if (wanted) localStorage.setItem(key, String(wanted));
            else localStorage.removeItem(key);
        } catch { /* kept until the viewer closes */ }
    };
    // (Another in this stage may have set it already.)
    if (!stage.classList.contains('is-browser-sized')) {
        let saved = 0;
        try { saved = Number(localStorage.getItem(key)); } catch { /* storage is off */ }
        set(saved > 0 && saved < 10_000 ? saved : 0);
    }

    // It isn't in the browser, which would scroll it away, so it follows it.
    const observer = new ResizeObserver(() => {
        edge.style.left = `${pane.offsetLeft + pane.offsetWidth}px`;
        edge.style.top = `${pane.offsetTop}px`;
        edge.style.height = `${pane.offsetHeight}px`;
        edge.setAttribute('aria-valuenow', String(width()));
    });
    observer.observe(pane);

    // Where on the edge it was picked up, so that it doesn't jump.
    let grip = null;
    let [from, moved] = [0, false];
    edge.addEventListener('pointerdown', (event) => {
        if (event.button) return;
        event.preventDefault();
        edge.focus({ preventScroll: true });
        edge.setPointerCapture(event.pointerId);
        grip = event.clientX - pane.getBoundingClientRect().right;
        [from, moved] = [event.clientX, false];
        edge.classList.add('is-dragging');
    });
    edge.addEventListener('pointermove', (event) => {
        if (grip === null || (!moved && event.clientX === from)) return;
        moved = true;
        set(Math.max(1, event.clientX - grip - pane.getBoundingClientRect().left));
    });
    const drop = () => {
        if (grip === null) return;
        grip = null;
        edge.classList.remove('is-dragging');
        if (!moved) return;
        // What the view had room for, not where the pointer went.
        set(width());
        keep();
    };
    edge.addEventListener('pointerup', drop);
    edge.addEventListener('pointercancel', drop);
    edge.addEventListener('dblclick', () => { set(0); keep(); });
    edge.addEventListener('keydown', (event) => {
        const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
        if (!by) return;
        event.preventDefault();
        set(Math.max(1, width() + by));
        set(width());
        keep();
    });
    return () => observer.disconnect();
}
