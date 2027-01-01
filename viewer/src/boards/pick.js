// From FART (see boards/NOTICES.md).

import { cellSize, distanceToShape, Grid, insideRings, pieces } from './geom.js';
import { holeDistance } from './connect.js';
import { drawOrder } from './layers.js';
import { emptyBounds, shapeBounds } from './model.js';

// Which of the selection filter's kinds each shape is. (A footprint's own drawings are picked as the footprint, and a
// teardrop is part of its track, which can't be picked by it.)
const KIND_OF = { pad: 'pads', via: 'vias', track: 'tracks', zone: 'zones', text: 'text', dimension: 'dimensions', graphic: 'graphics' };
export const kindOf = (item) => (item.part !== undefined && item.kind === 'graphic' ? null : KIND_OF[item.kind] ?? null);

// What KiCad's own picking goes by, in pixels on the screen: how near a click has to be, and how much nearer than the
// rest what it means is.
const REACH = 5;
const NEARER = 1;
// Something this many times bigger than the next smallest is behind it.
const BIGGER = 1.5;

const ringArea = (ring) => {
    let twice = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) twice += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
    return Math.abs(twice) / 2;
};
function areaOf(shape) {
    if (shape.t === 'poly') return shape.rings.reduce((area, ring, k) => area + (k ? -1 : 1) * ringArea(ring), 0);
    if (shape.t === 'circle') return shape.w > 0 ? 2 * Math.PI * shape.r * shape.w : Math.PI * shape.r ** 2;
    let length = 0;
    for (let i = 0; i + 3 < shape.pts.length; i += 2) length += Math.hypot(shape.pts[i + 2] - shape.pts[i], shape.pts[i + 3] - shape.pts[i + 1]);
    return length * shape.w + Math.PI * (shape.w / 2) ** 2;
}
const closed = (ring) => Float64Array.of(...ring, ring[0], ring[1]);
const boxArea = (box) => (box.maxX - box.minX) * (box.maxY - box.minY);
const inBox = (box, x, y, by = 0) => x >= box.minX - by && x <= box.maxX + by && y >= box.minY - by && y <= box.maxY + by;

// The places in a list of what is a piece of each thing.
function byThing(list) {
    const all = new Map();
    list.forEach(({ thing }, k) => {
        if (thing === undefined) return;
        const own = all.get(thing);
        if (own) own.push(k); else all.set(thing, [k]);
    });
    return all;
}

// The tightest outline around some points, given as x, y pairs in a row.
export function hullOf(points) {
    const sorted = [];
    for (let i = 0; i < points.length; i += 2) sorted.push([points[i], points[i + 1]]);
    sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => {
        const out = [];
        for (const p of list) {
            while (out.length > 1) {
                const [a, b] = [out[out.length - 2], out[out.length - 1]];
                if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
                out.pop();
            }
            out.push(p);
        }
        out.pop();
        return out;
    };
    return Float64Array.from([...half(sorted), ...half(sorted.reverse())].flat());
}

// Picks as KiCad does (the heuristics of its PCB_SELECTION_TOOL, worked out again here): of all that is within reach
// and not filtered out, what is nearest the click, then what is smallest, then what is on the active layer. KiCad asks
// when that leaves several, and this takes the one drawn on top.
export class BoardPicker {
    board;
    #grids = new Map();
    // Filled polygons by layer with their bounds: the grid holds their edges, so a point well inside a large zone has
    // no piece near it.
    #areas = new Map();
    #texts = null;
    #pieces = null;
    #sizes = new Map();
    #parts = null;
    #holes = null;
    constructor(board) {
        this.board = board;
    }

    #areasOf(layer) {
        let areas = this.#areas.get(layer);
        if (!areas) {
            areas = [];
            this.board.items.forEach((item, i) => {
                if (item.layer === layer && !item.clear && item.shape.t === 'poly' && kindOf(item)) areas.push({ item: i, box: shapeBounds(item.shape) });
            });
            this.#areas.set(layer, areas);
        }
        return areas;
    }

    #grid(layer) {
        let grid = this.#grids.get(layer);
        if (!grid) {
            const all = [];
            this.board.items.forEach((item, i) => {
                if (item.layer === layer && !item.clear && kindOf(item)) pieces(item.shape, i, all);
            });
            grid = new Grid(all, cellSize(all));
            this.#grids.set(layer, grid);
        }
        return grid;
    }

    // A thing's shapes, and its holes: a via's, or a pad's.
    shapesOf(thing) { return (this.#pieces ??= byThing(this.board.items)).get(thing) ?? []; }
    holesOf(thing) { return (this.#holes ??= byThing(this.board.holes)).get(thing) ?? []; }

    // How much room something takes up, on the layer it takes up most of.
    #size(k) {
        const { items, holes } = this.board;
        const key = items[k].thing ?? `item ${k}`;
        if (!this.#sizes.has(key)) {
            const [hole] = items[k].kind === 'via' ? this.holesOf(items[k].thing) : [];
            const whole = items[k].thing === undefined ? [k] : this.shapesOf(items[k].thing);
            if (hole !== undefined) this.#sizes.set(key, holes[hole].r ** 2);
            else if (items[k].kind === 'text') this.#sizes.set(key, boxArea(whole.reduce((box, i) => shapeBounds(items[i].shape, box), emptyBounds())));
            else {
                const layers = new Map();
                for (const i of whole) layers.set(items[i].layer, (layers.get(items[i].layer) ?? 0) + areaOf(items[i].shape));
                this.#sizes.set(key, Math.max(...layers.values()));
            }
        }
        return this.#sizes.get(key);
    }

    // Each text with the box it is in, since a click between its strokes means it too.
    #textBoxes() {
        if (!this.#texts) {
            const { items } = this.board;
            const texts = new Map();
            items.forEach((item, i) => {
                if (item.kind !== 'text' || item.thing === undefined) return;
                const key = `${item.thing}/${item.layer}`;
                let text = texts.get(key);
                if (!text) texts.set(key, (text = { item: i, layer: item.layer, box: emptyBounds() }));
                shapeBounds(item.shape, text.box);
            });
            this.#texts = [...texts.values()];
        }
        return this.#texts;
    }

    // Each footprint's outline, around all of it but its texts, and what it has on each layer.
    #footprints() {
        if (!this.#parts) {
            const { board } = this;
            const all = board.parts.map(() => ({ points: [], layers: new Map() }));
            const corner = (part, x, y, r) => all[part].points.push(x - r, y - r, x + r, y - r, x - r, y + r, x + r, y + r);
            for (const { part, kind, layer, shape } of board.items) {
                if (part === undefined || !all[part]) continue;
                const { layers } = all[part];
                if (!layers.has(layer)) layers.set(layer, emptyBounds());
                shapeBounds(shape, layers.get(layer));
                if (kind === 'text') continue;
                if (shape.t === 'poly') for (let i = 0; i < (shape.rings[0]?.length ?? 0); i++) all[part].points.push(shape.rings[0][i]);
                else if (shape.t === 'circle') corner(part, shape.x, shape.y, shape.r + shape.w / 2);
                else for (let i = 0; i < shape.pts.length; i += 2) corner(part, shape.pts[i], shape.pts[i + 1], shape.w / 2);
            }
            for (const { part, x, y, r } of board.holes) if (part !== undefined && all[part]) corner(part, x, y, r);
            this.#parts = all.map(({ points, layers }, part) => {
                // (As big a square as KiCad gives one with nothing but texts.)
                if (!points.length) corner(part, board.parts[part].x, board.parts[part].y, 1);
                const outline = hullOf(all[part].points);
                const shape = { t: 'poly', rings: [outline] };
                return { shape, layers, box: shapeBounds(shape), area: ringArea(outline) };
            });
        }
        return this.#parts;
    }

    // What a click picks: { item }, { hole }, { part }, { rule } or null. `pixel` is a pixel on the screen in
    // millimetres, and `room` how much of the board shows, as { width, height }. `top` is the active layer, the only one
    // to pick from when it is `alone`. `allows(kind, locked)` is the selection filter; `refused` are the kinds it kept a
    // click from, when nothing else is there.
    pick(x, y, { pixel, visible, top = -1, alone = false, pours = true, holes = true, room, allows = () => true }) {
        const { board } = this;
        const reach = REACH * pixel;
        const seen = (layer) => visible[layer] && (!alone || layer === top);
        const order = drawOrder(board.layers, top).reverse();
        const depth = new Map(order.map((layer, k) => [layer, k]));
        const found = new Map();
        const add = (key, far, make) => {
            const before = found.get(key);
            if (before) before.far = Math.min(before.far, far);
            else found.set(key, { far, ...make() });
        };
        const lockedPart = (part) => part !== undefined && Boolean(board.parts[part]?.locked);
        const isLocked = (one) => Boolean(board.things?.[one.thing]?.locked) || lockedPart(one.part);
        const keyOf = (i) => board.items[i].thing ?? `item ${i}`;

        for (const layer of order) {
            if (!seen(layer)) continue;
            const met = new Set();
            const test = (i) => {
                if (met.has(i)) return;
                met.add(i);
                const item = board.items[i];
                if (item.kind === 'zone' && !pours) return;
                let far = distanceToShape(item.shape, x, y);
                // (A dimension is thin and easily missed, and a filled area is only where it is filled.)
                if (far > (item.kind === 'zone' ? 0 : item.kind === 'dimension' ? reach * 1.5 : reach)) return;
                if (item.kind === 'text') far = Math.max(0, far - reach / 2);
                add(keyOf(i), far, () => ({ kind: kindOf(item), locked: isLocked(item), pick: { item: i }, depth: depth.get(layer), size: () => this.#size(i) }));
            };
            this.#grid(layer).near(x, y, reach * 1.5, (piece) => test(piece.owner));
            for (const { item, box } of this.#areasOf(layer)) if (inBox(box, x, y)) test(item);
        }
        for (const { item, layer, box } of this.#textBoxes()) {
            if (seen(layer) && inBox(box, x, y, reach)) add(keyOf(item), Infinity, () => ({ kind: 'text', locked: isLocked(board.items[item]), pick: { item }, depth: depth.get(layer), size: () => this.#size(item) }));
        }

        if (holes) {
            const onPad = [...found.values()].some(({ kind, far }) => kind === 'pads' && far === 0);
            board.holes.forEach((hole, i) => {
                const far = Math.max(0, holeDistance(hole, x, y) - (hole.via ? (hole.reach ?? hole.r) - hole.r : 0));
                if (far > reach) return;
                const key = hole.thing ?? `hole ${i}`;
                if (!found.has(key)) {
                    // (A pad's hole doesn't show a pad whose layers are hidden. One with no copper is only its hole.)
                    if (hole.thing !== undefined && this.shapesOf(hole.thing).length) return;
                    if (hole.thing === undefined && !hole.via && onPad) return;
                }
                add(key, far, () => ({ kind: hole.via ? 'vias' : 'pads', locked: isLocked(hole), pick: { hole: i }, depth: -1, size: () => (hole.via ? 1 : Math.PI) * hole.r ** 2 }));
                // A via is told of by its hole, which has both its sizes.
                if (hole.via) found.get(key).pick = { hole: i };
            });
        }

        this.#footprints().forEach(({ shape, layers, box, area }, part) => {
            if (!inBox(box, x, y, reach)) return;
            const shown = [...layers.keys()].filter((layer) => visible[layer]);
            if (!shown.length) return;
            const own = board.layers.findIndex(({ name }) => name === (board.parts[part].side === 'bottom' ? 'B.Cu' : 'F.Cu'));
            if (alone && own !== top) return;
            // One whose side is hidden is only as big as what still shows of it.
            if (!visible[own] && !shown.some((layer) => inBox(layers.get(layer), x, y))) return;
            const far = distanceToShape(shape, x, y);
            if (far > reach) return;
            const wide = room && (box.maxX - box.minX > room.width || box.maxY - box.minY > room.height);
            add(`part ${part}`, wide ? Infinity : far, () => ({ kind: 'footprints', locked: lockedPart(part), pick: { part }, depth: depth.get(own) ?? order.length, size: () => area }));
        });

        (board.rules ?? []).forEach((rule, k) => {
            const on = rule.layers.filter(seen);
            if (!on.length) return;
            const edge = Math.min(...rule.rings.map((ring) => distanceToShape({ t: 'line', pts: closed(ring), w: 0 }, x, y)));
            if (edge > reach && !insideRings(rule.rings, x, y)) return;
            // Its edge is a small thing to click, whatever its size.
            add(`rule ${k}`, 0, () => ({ kind: 'rules', locked: Boolean(rule.locked) || lockedPart(rule.part), pick: { rule: k }, depth: Math.min(...on.map((layer) => depth.get(layer))), size: () => (edge <= reach / 2 ? pixel ** 2 * REACH : areaOf({ t: 'poly', rings: rule.rings })) }));
        });

        const all = [...found.values()];
        const refused = new Set();
        let left = all.filter(({ kind, locked }) => {
            // (KiCad lets one pad be picked though it is locked.)
            const why = allows(kind, locked && kind !== 'pads');
            if (why !== true) refused.add(why || kind);
            return why === true;
        });
        if (!left.length) return { pick: null, refused };

        // With a silkscreen active, it is silkscreen that is meant.
        if (board.layers[top]?.kind === 'silk') {
            const silk = left.filter(({ kind, pick }) => (kind === 'text' || kind === 'graphics') && board.layers[board.items[pick.item].layer].kind === 'silk');
            if (silk.length) left = silk;
        }
        const nearest = Math.min(...left.map(({ far }) => far));
        left = left.filter(({ far }) => far <= nearest + NEARER * pixel).map((one) => ({ ...one, area: one.size() })).sort((a, b) => a.area - b.area);
        const jump = left.findIndex(({ area }, k) => k > 0 && area > left[k - 1].area * BIGGER);
        if (jump > 0) left = left.slice(0, jump);
        // (The active layer is the top one.)
        left.sort((a, b) => a.depth - b.depth || a.area - b.area);
        return { pick: left[0].pick, refused: new Set() };
    }
}

export function pickSheet(sheet, x, y, tolerance) {
    const link = sheet.links.find((l) => x >= l.bbox.minX && x <= l.bbox.maxX && y >= l.bbox.minY && y <= l.bbox.maxY);
    let symbol = -1;
    let area = Infinity;
    sheet.symbols.forEach((s, i) => {
        const b = s.bbox;
        if (x < b.minX - tolerance || x > b.maxX + tolerance || y < b.minY - tolerance || y > b.maxY + tolerance) return;
        const a = (b.maxX - b.minX) * (b.maxY - b.minY);
        if (a < area) {
            area = a;
            symbol = i;
        }
    });
    return { symbol: symbol >= 0 ? symbol : null, link: link ?? null };
}

// Where a measuring click lands: the nearest hole centre, pad centre or track end within reach, or the click itself.
export function snapPoint(board, visible, x, y, reach) {
    let best = { x, y };
    let near = reach;
    const consider = (px, py) => {
        const d = Math.hypot(px - x, py - y);
        if (d < near) {
            near = d;
            best = { x: px, y: py };
        }
    };
    for (const h of board.holes) consider(h.x, h.y);
    board.items.forEach((item) => {
        if (!visible[item.layer]) return;
        const s = item.shape;
        if (s.t === 'circle') consider(s.x, s.y);
        else if (s.t === 'line') {
            consider(s.pts[0], s.pts[1]);
            consider(s.pts[s.pts.length - 2], s.pts[s.pts.length - 1]);
        } else if (item.kind === 'pad') {
            const b = shapeBounds(s);
            consider((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
        }
    });
    return best;
}

const NET_ROLES = new Set(['wire', 'bus', 'junction', 'label', 'pin']);

// The net of the wire, junction, label or pin nearest a click, or of the pin end the click is on.
export function pickSheetNet(sheet, x, y, tolerance) {
    let best = null;
    let near = tolerance;
    for (const s of sheet.shapes) {
        if (s.net === undefined || !s.role || !NET_ROLES.has(s.role)) continue;
        const d = distanceToShape(s.shape, x, y);
        if (d < near || (d === near && s.role === 'wire')) {
            near = d;
            best = s.net;
        }
    }
    for (const pin of sheet.pins) {
        if (pin.net === undefined) continue;
        const d = Math.hypot(pin.x - x, pin.y - y);
        if (d < near) {
            near = d;
            best = pin.net;
        }
    }
    return best;
}
