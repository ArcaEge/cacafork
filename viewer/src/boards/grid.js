import { decorate, el } from '../dom.js';
import { toggle } from './parts.js';

// The grid behind a board or a schematic, as KiCad's editors have it: dots, every
// tenth one bigger, and only every tenth, hundredth and so on where they would be too
// close together. It is only to look at, as nothing is placed here.

const mil = (count) => ({ size: (count * 254) / 10000, words: `${count} mil (${Number(((count * 254) / 10000).toFixed(4))} mm)` });
const mm = (size) => ({ size, words: `${size} mm` });

// The sizes KiCad's editors offer, in its order, and which they start on.
export const GRIDS = {
    board: { sizes: [...[1000, 500, 250, 200, 100, 50, 25, 20, 10, 5, 2, 1].map(mil), ...[5, 2.5, 1, 0.5, 0.25, 0.2, 0.1, 0.05, 0.025, 0.01].map(mm)], start: 15 },
    sheet: { sizes: [100, 50, 25, 10].map(mil), start: 1 },
};

const LEAST = 10;
const TICK = 10;

/** How far apart the dots are at so many pixels a millimetre. */
export function pitchAt(size, zoom) {
    let pitch = size;
    while (pitch * zoom <= LEAST) pitch *= TICK;
    return pitch;
}

/** Where the dots are along one side of the view, in pixels: [at, whether it is a tenth one]. `first` is where the
    design's 0 is, and the grid starts `origin` from that. */
export function dotsAlong(length, first, origin, pitch, zoom) {
    const [start, step] = [first + origin * zoom, pitch * zoom];
    const dots = [];
    for (let k = Math.ceil(-start / step); start + k * step <= length; k++) dots.push([start + k * step, k % TICK === 0]);
    return dots;
}

// Draws it on a canvas whose pixels are `dpr` to one of the page's. All rows are alike,
// so one is drawn first and then put everywhere: thousands of dots one by one are slow.
const strip = { canvas: null };
export function paintGrid(ctx, { size, origin = { x: 0, y: 0 } }, view, { width, height, dpr }, colour, alpha = 1) {
    const pitch = pitchAt(size, view.zoom);
    const across = dotsAlong(width, view.panX, origin.x, pitch, view.zoom);
    const down = dotsAlong(height, view.panY, origin.y, pitch, view.zoom);
    if (!across.length || !down.length) return;
    strip.canvas ??= document.createElement('canvas');
    const { canvas } = strip;
    const dot = Math.max(1, Math.round(dpr));
    canvas.width = Math.ceil(width * dpr);
    canvas.height = dot * 2;
    const row = canvas.getContext('2d');
    row.fillStyle = colour;
    // (On whole pixels, so that they are as sharp everywhere.)
    const place = (at, isTenth) => Math.round(at * dpr) - (isTenth ? dot : dot >> 1);
    for (const [at, isTenth] of across) row.fillRect(place(view.flipped ? width - at : at, isTenth), 0, isTenth ? dot * 2 : dot, dot * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'source-over';
    for (const [at, isTenth] of down) {
        const tall = isTenth ? dot * 2 : dot;
        ctx.drawImage(canvas, 0, 0, canvas.width, tall, 0, place(at, isTenth), canvas.width, tall);
    }
    ctx.globalAlpha = 1;
}

// What someone chose stays for the next board or schematic.
const KEY = 'caca-board-grid';
const kept = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

// The grid of a pane, `what` being board or sheet: { size (null where it is off), next(by), tool, look }, with its
// button for the toolbar and its line with the sizes for under the lists. `changed()` is told when it is to be drawn
// again.
export function gridOf(what, icons, changed) {
    const { sizes, start } = GRIDS[what];
    const had = kept()[what] ?? {};
    let on = had.on !== false;
    let at = Math.max(sizes.findIndex(({ size }) => size === had.size), -1);
    if (at < 0) at = start;
    const list = el('select', 'cad-section-list');
    sizes.forEach(({ words }, k) => list.append(Object.assign(el('option', '', words), { value: String(k) })));
    const look = el('label', 'cad-board-look');
    look.title = 'How far apart the dots of the grid are. N is the next size, Shift+N the one before';
    look.append(el('span', '', 'Grid'), list);
    const tool = toggle('Grid', 'Show or hide the grid', (to) => { on = to; show(); });
    function sync() {
        tool.set(on);
        list.value = String(at);
        list.disabled = !on;
    }
    function show() {
        sync();
        try { localStorage.setItem(KEY, JSON.stringify({ ...kept(), [what]: { on, size: sizes[at].size } })); } catch { /* it starts as KiCad's next time */ }
        changed();
    }
    list.addEventListener('change', () => { at = Number(list.value); show(); });
    sync();
    return {
        get size() { return on ? sizes[at].size : null; },
        next(by) { at = (at + by + sizes.length) % sizes.length; show(); },
        tool: decorate(tool.node, icons.tools.grid),
        look,
    };
}
