import { el } from '../dom.js';

// The edge over an interactive BOM's table: dragged, or moved with the arrow keys,
// it sets how tall the table is, kept for next time. A double click puts it back.

const KEY = 'caca-bom-height';
const STEP = 24;
// What is always left of the table, and of the board over it.
const LEAST = 80;
const ABOVE = 120;

/** How tall the table can be, in a viewer this tall, for a pointer that asks for `to`. */
export const heightFor = (to, whole) => Math.round(Math.max(LEAST, Math.min(to, whole - ABOVE)));

export function bomEdge(frame, stage, table) {
    const edge = el('div', 'cad-bom-edge');
    edge.tabIndex = 0;
    edge.title = 'Drag to resize. Double-click to reset.';
    edge.setAttribute('role', 'separator');
    edge.setAttribute('aria-orientation', 'horizontal');
    edge.setAttribute('aria-label', 'Height of the parts list');
    table.prepend(edge);

    const height = () => Math.round(table.getBoundingClientRect().height);
    const set = (to) => {
        // (Nothing has a height yet where the page is still hidden.)
        const whole = frame.clientHeight || Infinity;
        table.classList.toggle('is-sized', Boolean(to));
        table.style.height = to ? `${heightFor(to, whole)}px` : '';
        stage.style.height = '';
        // In a page that lets the viewer be as tall as it likes, the board gives
        // up what the table takes, so that the edge stays under the pointer.
        const more = to ? frame.clientHeight - whole : 0;
        if (more && Number.isFinite(more)) stage.style.height = `${stage.offsetHeight - more}px`;
        edge.setAttribute('aria-valuenow', String(height()));
    };
    const keep = () => {
        try {
            if (table.style.height) localStorage.setItem(KEY, String(height()));
            else localStorage.removeItem(KEY);
        } catch { /* kept until the viewer closes */ }
    };
    let saved = 0;
    try { saved = Number(localStorage.getItem(KEY)); } catch { /* storage is off */ }
    set(saved > 0 && saved < 10_000 ? saved : 0);

    // Where on the edge it was picked up, so that it doesn't jump.
    let grip = null;
    edge.addEventListener('pointerdown', (event) => {
        if (event.button) return;
        event.preventDefault();
        edge.focus();
        edge.setPointerCapture(event.pointerId);
        grip = event.clientY - table.getBoundingClientRect().top;
        edge.classList.add('is-dragging');
    });
    edge.addEventListener('pointermove', (event) => {
        if (grip !== null) set(Math.max(1, table.getBoundingClientRect().bottom - event.clientY + grip));
    });
    const drop = () => {
        if (grip === null) return;
        grip = null;
        edge.classList.remove('is-dragging');
        keep();
    };
    edge.addEventListener('pointerup', drop);
    edge.addEventListener('pointercancel', drop);
    edge.addEventListener('dblclick', () => { set(0); keep(); });
    edge.addEventListener('keydown', (event) => {
        const by = { ArrowUp: STEP, ArrowDown: -STEP }[event.key];
        if (!by) return;
        event.preventDefault();
        set(Math.max(1, height() + by));
        keep();
    });
}
