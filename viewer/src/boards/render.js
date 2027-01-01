import { layerColour } from './colours.js';
import { paintGrid } from './grid.js';
import { drawOrder } from './layers.js';

// From FART (see boards/NOTICES.md): draws a compiled board or sheet on a canvas, in the
// page's colours. A view is { zoom, panX, panY, flipped }: zoom is CSS pixels per
// millimetre, and a point (x, y) lands at (panX + x * zoom, panY + y * zoom), mirrored
// across the canvas when the board is seen from below.

// The board's outline is drawn at least this wide, in millimetres.
const OUTLINE_WIDTH = 0.25;

export function fitView(bounds, width, height, flipped = false, margin = 0.06, left = 0) {
    const w = Math.max(bounds.maxX - bounds.minX, 1e-3);
    const h = Math.max(bounds.maxY - bounds.minY, 1e-3);
    const zoom = Math.min(((width - left) * (1 - margin * 2)) / w, (height * (1 - margin * 2)) / h);
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    // (Clear of what floats over the left side, which a flipped board has on its right.)
    return { zoom, panX: (width + (flipped ? -left : left)) / 2 - cx * zoom, panY: height / 2 - cy * zoom, flipped };
}

export function toScreen(view, width, x, y) {
    const sx = view.panX + x * view.zoom;
    return { x: view.flipped ? width - sx : sx, y: view.panY + y * view.zoom };
}

export function toWorld(view, width, sx, sy) {
    const x = view.flipped ? width - sx : sx;
    return { x: (x - view.panX) / view.zoom, y: (sy - view.panY) / view.zoom };
}

function intersects(a, b) {
    return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

class Surface {
    canvas;
    ctx;
    dpr = 1;
    width = 0;
    height = 0;
    #kept = document.createElement('canvas');
    #keptView = null;
    #overview = document.createElement('canvas');
    #overviewView = null;
    painted = null;

    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false });
    }

    resize(width, height) {
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.width = width;
        this.height = height;
        const w = Math.max(1, Math.round(width * this.dpr));
        const h = Math.max(1, Math.round(height * this.dpr));
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
            this.painted = null;
        }
    }

    place(ctx, view) {
        const d = this.dpr;
        const z = view.zoom * d;
        if (view.flipped) ctx.setTransform(-z, 0, 0, z, (this.width - view.panX) * d, view.panY * d);
        else ctx.setTransform(z, 0, 0, z, view.panX * d, view.panY * d);
    }

    visibleWorld(view) {
        const a = toWorld(view, this.width, 0, 0);
        const b = toWorld(view, this.width, this.width, this.height);
        return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
    }

    // The measuring line and its ends, drawn over the design in screen space.
    paintMeasure(points, view, color) {
        if (!points.length) return;
        const ctx = this.ctx;
        const d = this.dpr;
        ctx.setTransform(d, 0, 0, d, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        const screen = points.map((p) => toScreen(view, this.width, p.x, p.y));
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2;
        if (screen.length === 2) {
            ctx.beginPath();
            ctx.moveTo(screen[0].x, screen[0].y);
            ctx.lineTo(screen[1].x, screen[1].y);
            ctx.stroke();
        }
        for (const p of screen) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // While zooming or panning a heavy design, the last finished frame is moved and scaled instead of redrawn.
    keepFrame() {
        if (!this.painted) return;
        const k = this.#kept;
        if (k.width !== this.canvas.width || k.height !== this.canvas.height) {
            k.width = this.canvas.width;
            k.height = this.canvas.height;
        }
        k.getContext('2d').drawImage(this.canvas, 0, 0);
        this.#keptView = { ...this.painted };
    }

    // The whole design drawn once, for what a kept frame doesn't cover when zooming out or panning past its edge. Drawn
    // in one go so the canvas is back to its own frame before the browser shows it.
    keepOverview(view, draw) {
        const painted = this.painted;
        if (!painted) return;
        const same = painted.flipped === view.flipped && [painted.zoom - view.zoom, painted.panX - view.panX, painted.panY - view.panY].every((d) => Math.abs(d) < 1e-6);
        if (!same) {
            this.keepFrame();
            draw(view);
        }
        const o = this.#overview;
        if (o.width !== this.canvas.width || o.height !== this.canvas.height) {
            o.width = this.canvas.width;
            o.height = this.canvas.height;
        }
        o.getContext('2d').drawImage(this.canvas, 0, 0);
        this.#overviewView = { ...view };
        if (same) return;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.globalAlpha = 1;
        this.ctx.globalCompositeOperation = 'copy';
        this.ctx.drawImage(this.#kept, 0, 0);
        this.ctx.globalCompositeOperation = 'source-over';
        this.painted = this.#keptView && { ...this.#keptView };
    }

    #blit(image, from, view) {
        const s = view.zoom / from.zoom;
        const d = this.dpr;
        const tx = view.flipped ? this.width - view.panX - (this.width - from.panX) * s : view.panX - from.panX * s;
        this.ctx.setTransform(s, 0, 0, s, tx * d, (view.panY - from.panY * s) * d);
        this.ctx.drawImage(image, 0, 0);
    }

    keptScale(view) {
        const kept = this.#keptView;
        return kept && kept.flipped === view.flipped ? view.zoom / kept.zoom : null;
    }

    drawKept(view, background) {
        const kept = this.#keptView;
        if (!kept || kept.flipped !== view.flipped) return false;
        const ctx = this.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        const overview = this.#overviewView;
        if (overview && overview.flipped === view.flipped) this.#blit(this.#overview, overview, view);
        this.#blit(this.#kept, kept, view);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.painted = null;
        return true;
    }
}

// How much of what is behind shows: what isn't selected, and KiCad's inactive layers and, in them, the outline.
const UNPICKED = 0.35;
const INACTIVE = 0.2;
const INACTIVE_OUTLINE = 0.3;

export class BoardCanvas extends Surface {
    #scratch = document.createElement('canvas');

    constructor(canvas, board, compiled, colours) {
        super(canvas);
        this.colours = colours;
        this.board = board;
        this.compiled = compiled;
    }

    // `pours` is how solid filled areas are, from 0 to 1.
    #drawChunks(ctx, chunks, color, view, world, minWidth, pours) {
        const hairline = 1 / (view.zoom * this.dpr);
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const chunk of chunks) {
            if ((chunk.pour && !pours) || !intersects(chunk.bounds, world)) continue;
            ctx.globalCompositeOperation = chunk.clear ? 'destination-out' : 'source-over';
            ctx.globalAlpha = chunk.pour && !chunk.clear ? pours : 1;
            if (chunk.fill) ctx.fill(chunk.fill);
            for (const { w, path } of chunk.strokes) {
                ctx.lineWidth = Math.max(w, minWidth);
                ctx.stroke(path);
            }
            if (chunk.hairlines) {
                ctx.lineWidth = Math.max(hairline, minWidth);
                ctx.stroke(chunk.hairlines);
            }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
    }

    // Drawn on a canvas of its own first, so that what overlaps in it is no more solid there.
    #through(alpha, view, draw) {
        const { ctx } = this;
        const s = this.#scratch;
        if (s.width !== this.canvas.width || s.height !== this.canvas.height) {
            s.width = this.canvas.width;
            s.height = this.canvas.height;
        }
        const sc = s.getContext('2d');
        sc.setTransform(1, 0, 0, 1, 0, 0);
        sc.clearRect(0, 0, s.width, s.height);
        this.place(sc, view);
        draw(sc);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = alpha;
        ctx.drawImage(s, 0, 0);
        ctx.globalAlpha = 1;
    }

    #paintLayer(layer, color, alpha, pours, view, world, minWidth = 0) {
        const { ctx } = this;
        const draw = (to, chunks, solid) => this.#drawChunks(to, chunks, color, view, world, minWidth, solid);
        if (alpha < 1 || layer.hasClear) {
            this.#through(alpha, view, (to) => draw(to, layer.chunks, pours));
            return;
        }
        let { chunks } = layer;
        // (Areas whose edges are strokes, as an interactive BOM's can be.)
        if (pours > 0 && pours < 1 && chunks.some(({ pour, strokes }) => pour && strokes.length)) {
            this.#through(pours, view, (to) => draw(to, chunks.filter(({ pour }) => pour), 1));
            chunks = chunks.filter(({ pour }) => !pour);
        }
        this.place(ctx, view);
        draw(ctx, chunks, pours);
    }

    // Holes are drawn as plain dark openings; a via's or pad's ring is its copper.
    #paintHoles(holes, view) {
        if (holes.count === 0) return;
        const ctx = this.ctx;
        this.place(ctx, view);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.lineCap = 'round';
        ctx.fillStyle = this.colours.backdrop;
        ctx.strokeStyle = this.colours.backdrop;
        ctx.fill(holes.holes);
        for (const { w, path } of holes.slots) {
            ctx.lineWidth = w;
            ctx.stroke(path);
        }
    }

    #paintRule(path, color, view, width = 1) {
        const { ctx } = this;
        this.place(ctx, view);
        ctx.strokeStyle = color;
        ctx.lineWidth = width / view.zoom;
        ctx.stroke(path);
    }

    // What is behind every layer, as in KiCad: the grid, if there is one, and over it the page with its border and title
    // block. They read the same from below, on the same page.
    #paintBehind(grid, view, alpha = 1) {
        const { ctx, board: { page, grid: origin }, compiled, colours } = this;
        if (grid) paintGrid(ctx, { size: grid, origin }, view, this, colours.grid, alpha);
        if (!page) return;
        this.place(ctx, view);
        if (view.flipped) ctx.transform(-1, 0, 0, 1, page.width, 0);
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = colours.grid;
        ctx.lineWidth = 1 / view.zoom;
        ctx.strokeRect(0, 0, page.width, page.height);
        ctx.strokeStyle = colours.page;
        ctx.fillStyle = colours.page;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const { fill, strokes } of compiled.page.chunks) {
            if (fill) ctx.fill(fill);
            for (const { w, path } of strokes) {
                ctx.lineWidth = Math.max(w, 1 / (view.zoom * this.dpr));
                ctx.stroke(path);
            }
        }
        ctx.globalAlpha = 1;
    }

    // Lets so much of what is drawn so far show.
    #fade(left) {
        const { ctx } = this;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 - left;
        ctx.fillStyle = this.colours.backdrop;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.globalAlpha = 1;
    }

    // `top` is the active layer, and `inactive` what becomes of the others: normal, dim or hide.
    // `grid` is how far apart its dots are, or null for none.
    render({ view, visible, top = -1, inactive = 'normal', pours = 1, holes, selection, measure, grid = null }) {
        const { ctx, board, compiled, colours } = this;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = colours.backdrop;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.#paintBehind(grid, view);
        const world = this.visibleWorld(view);
        const order = drawOrder(board.layers, top).filter((index) => visible[index]);
        const isEdge = (index) => board.layers[index].kind === 'edge';
        const paint = (index, share = 1) => {
            const { colour, alpha } = layerColour(board.layers[index], colours);
            const layer = compiled.layers[index];
            if (layer?.count) this.#paintLayer(layer, colour, alpha * share, pours, view, world, isEdge(index) ? OUTLINE_WIDTH : 0);
            if (share === 1) for (const rule of compiled.rules ?? []) if (rule.layers.includes(index)) this.#paintRule(rule.path, colour, view);
        };
        if (inactive === 'normal') for (const index of order) paint(index);
        else {
            const others = order.filter((index) => index !== top);
            if (inactive === 'dim') {
                for (const index of others) if (!isEdge(index)) paint(index);
                this.#fade(INACTIVE);
                // (Dimmed are the layers, and not what is behind them.)
                this.#paintBehind(grid, view, 1 - INACTIVE);
            }
            for (const index of others) if (isEdge(index)) paint(index, INACTIVE_OUTLINE);
            if (visible[top]) paint(top);
        }
        if (holes) this.#paintHoles(compiled.holes, view);
        if (selection) {
            this.#fade(UNPICKED);
            for (const index of order) {
                const layer = selection.layers[index];
                if (layer) this.#paintLayer(layer, colours.picked, 1, pours, view, world, isEdge(index) ? OUTLINE_WIDTH : 0);
            }
            if (selection.holes && holes) this.#paintHoles(selection.holes, view);
            if (selection.rule) this.#paintRule(selection.rule, colours.picked, view, 2);
        }
        this.paintMeasure(measure ?? [], view, colours.measured);
        this.painted = { ...view };
    }
}

export class SheetCanvas extends Surface {
    // `paper` is the sheet of paper, drawn on a desk, when the format gives its size;
    // `tints` are where other sheets are placed on this one.
    constructor(canvas, chunks, paper, tints, colours) {
        super(canvas);
        this.chunks = chunks;
        this.paper = paper;
        this.tints = tints;
        this.colours = colours;
    }

    #draw(chunks, view, world, override) {
        const ctx = this.ctx;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        // (A colour with no name here is one the design gives.)
        const inked = (name) => override ?? this.colours[name] ?? name;
        const hairline = 1 / (view.zoom * this.dpr);
        for (const chunk of chunks) {
            if (!intersects(chunk.bounds, world)) continue;
            for (const { color, path } of chunk.fills) {
                ctx.fillStyle = inked(color);
                ctx.fill(path);
            }
            for (const { color, w, path } of chunk.strokes) {
                ctx.strokeStyle = inked(color);
                ctx.lineWidth = w;
                ctx.stroke(path);
            }
            for (const { color, path } of chunk.hairlines) {
                ctx.strokeStyle = inked(color);
                ctx.lineWidth = hairline;
                ctx.stroke(path);
            }
        }
    }

    render({ view, highlight, boxes, measure, grid = null }) {
        const ctx = this.ctx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = this.paper ? this.colours.desk : this.colours.paper;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        const world = this.visibleWorld(view);
        this.place(ctx, view);
        if (this.paper) {
            const p = this.paper;
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
            ctx.shadowBlur = 6 * this.dpr;
            ctx.shadowOffsetY = 1 * this.dpr;
            ctx.fillStyle = this.colours.paper;
            ctx.fillRect(p.minX, p.minY, p.maxX - p.minX, p.maxY - p.minY);
            ctx.restore();
        }
        if (grid) {
            paintGrid(ctx, { size: grid }, view, this, this.colours.sheetGrid);
            this.place(ctx, view);
        }
        ctx.fillStyle = this.colours.symbolFill;
        for (const b of this.tints) ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
        ctx.fillStyle = this.colours.sheetPicked;
        ctx.globalAlpha = 0.12;
        for (const b of boxes) ctx.fillRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
        // A selected net greys out the rest of the sheet.
        ctx.globalAlpha = highlight ? 0.45 : 1;
        this.#draw(this.chunks, view, world);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = this.colours.sheetPicked;
        ctx.lineWidth = 1.5 / (view.zoom * this.dpr);
        for (const b of boxes) ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
        if (highlight) this.#draw(highlight, view, world, this.colours.sheetPicked);
        this.paintMeasure(measure ?? [], view, this.colours.sheetPicked);
        this.painted = { ...view };
    }
}
