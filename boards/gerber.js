import { plot } from '@tracespace/plotter';
import {
    CIRCLE,
    CLEAR,
    COMMENT,
    COORDINATE_FORMAT,
    DRILL,
    GRAPHIC,
    LOAD_POLARITY,
    REGION_MODE,
    SEGMENT,
    SHAPE,
    STEP_REPEAT,
    TOOL_CHANGE,
    TOOL_DEFINITION,
} from '@tracespace/parser';
import {
    identifyLayers,
    SIDE_ALL,
    SIDE_BOTTOM,
    SIDE_INNER,
    SIDE_TOP,
    TYPE_COPPER,
    TYPE_DRAWING,
    TYPE_DRILL,
    TYPE_OUTLINE,
    TYPE_SILKSCREEN,
    TYPE_SOLDERMASK,
    TYPE_SOLDERPASTE,
} from '@tracespace/identify-layers';
import { emptyBounds, grow, hasArea, shapeBounds } from '../viewer/src/boards/model.js';
import { closedLoops } from '../viewer/src/boards/outline.js';
import { cutAway, cutOut, outlineOf } from './cutaway.js';
import { readGerberText } from './gerberText.js';

// Reads Gerber and Excellon files, a file for each layer of a board, into one
// board (model.ts). tracespace parses them and works out what they draw.

const DRAWING_LAYER = /\.(gdd|gdl)$/i;
const OUTLINE_LAYER = /\.gm$/i;
const NOT_DRILL = /fab|drl_map|drill_map/i;
const NON_PLATED = /npth|non[-_ ]?plated|unplated/i;
const EAGLE_CAM = /\.(cmp|sol|stc|sts|plc|pls|crc|crs)$/i;
const GERBER_HEAD = /^\s*(%|G\d|D\d|M\d|T\d|;|X-?\d|Y-?\d)/;
const EXCELLON_HEAD = /^\s*(;[^\n]*\n\s*)*M48/;
const FILE_FUNCTION = /TF\.FileFunction,([^*%\r\n]+)/;
const FILE_FORMAT = /FORMAT=\{?(\d):(\d)/;
const X2_SIDES = { Top: SIDE_TOP, Bot: SIDE_BOTTOM, Inr: SIDE_INNER };
const X2_TYPES = {
    Copper: TYPE_COPPER,
    Soldermask: TYPE_SOLDERMASK,
    Legend: TYPE_SILKSCREEN,
    Paste: TYPE_SOLDERPASTE,
    Profile: TYPE_OUTLINE,
    Plated: TYPE_DRILL,
    NonPlated: TYPE_DRILL,
};
const MM_PER_INCH = 25.4;
const ARC_STEP = Math.PI / 32;

// Tracespace's plotter ignores %LPC*% and %SR*%, so each change of polarity, and the start of each block that is
// repeated, gets a flash of a marker aperture, at the current point and with the tool put back after it. They tell
// addTree which plotted shapes clear rather than add, and which it draws again. (An empty block ends the one before.)
const MARK_DIAMETER = { dark: 0.000123457, clear: 0.000234567, repeat: 0.000345678 };

function addMarks(tree) {
    tree.repeats = tree.children.filter((n) => n.type === STEP_REPEAT).map((n) => n.stepRepeat);
    if (!tree.repeats.length && !tree.children.some((n) => n.type === LOAD_POLARITY && n.polarity === CLEAR)) return;
    const out = [];
    const defined = new Set();
    let tool;
    let region = false;
    let pending = null;
    let modal = null;
    const mark = (what) => {
        const code = `mark-${what}`;
        if (defined.has(code)) out.push({ type: TOOL_CHANGE, code });
        else {
            out.push({ type: TOOL_DEFINITION, code, shape: { type: CIRCLE, diameter: MARK_DIAMETER[what] }, hole: null });
            defined.add(code);
        }
        out.push({ type: GRAPHIC, graphic: SHAPE, coordinates: {} });
        if (tool !== undefined) out.push({ type: TOOL_CHANGE, code: tool });
    };
    for (let node of tree.children) {
        if (node.type === LOAD_POLARITY) {
            if (region) pending = node.polarity;
            else mark(node.polarity);
            continue;
        }
        if (node.type === STEP_REPEAT) {
            mark('repeat');
            continue;
        }
        if (node.type === TOOL_DEFINITION || node.type === TOOL_CHANGE) tool = node.code;
        // The marker's flash would end a run of coordinate-only lines, so they say they are segments.
        if (node.type === GRAPHIC) {
            if (node.graphic === SEGMENT) modal = SEGMENT;
            else if (node.graphic !== null) modal = null;
            else if (modal === SEGMENT) node = { ...node, graphic: SEGMENT };
        }
        out.push(node);
        if (node.type === REGION_MODE) {
            region = node.region;
            if (!region && pending) {
                mark(pending);
                pending = null;
            }
        }
    }
    tree.children = out;
}

function markOf(shape) {
    if (shape.type !== 'circle') return null;
    const d = shape.r * 2;
    return Object.keys(MARK_DIAMETER).find((what) => Math.abs(d - MARK_DIAMETER[what]) < 1e-12) ?? null;
}

function moved(shape, dx, dy) {
    const along = (pts) => pts.map((v, i) => v + (i % 2 ? dy : dx));
    if (shape.t === 'circle') return { ...shape, x: shape.x + dx, y: shape.y + dy };
    return shape.t === 'line' ? { ...shape, pts: along(shape.pts) } : { ...shape, rings: shape.rings.map(along) };
}

// Finds which of some boxes meet another, in their own order.
function boxFinder(boxes) {
    const all = emptyBounds();
    for (const box of boxes) {
        grow(all, box.minX, box.minY);
        grow(all, box.maxX, box.maxY);
    }
    const across = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(boxes.length))));
    const [stepX, stepY] = [(all.maxX - all.minX) / across || 1, (all.maxY - all.minY) / across || 1];
    const place = (v, step) => Math.max(0, Math.min(across - 1, Math.floor(v / step)));
    const span = (box) => [place(box.minX - all.minX, stepX), place(box.maxX - all.minX, stepX), place(box.minY - all.minY, stepY), place(box.maxY - all.minY, stepY)];
    const cells = new Map();
    const wide = [];
    boxes.forEach((box, k) => {
        const [x0, x1, y0, y1] = span(box);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 1024) wide.push(k);
        else for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
            const key = x * across + y;
            if (cells.has(key)) cells.get(key).push(k); else cells.set(key, [k]);
        }
    });
    return (wanted) => {
        if (!overlaps(wanted, all)) return [];
        const found = new Set(wide.filter((k) => overlaps(boxes[k], wanted)));
        const [x0, x1, y0, y1] = span(wanted);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const k of cells.get(x * across + y) ?? []) if (overlaps(boxes[k], wanted)) found.add(k);
        return [...found].sort((a, b) => a - b);
    };
}

// Clear shapes take away from what the file drew before them, so they are cut out of those shapes here and every
// later step sees plain copper. Each shape is cut once, by all that is cleared after it: a file can change between
// dark and clear thousands of times, and a big pour takes a while to cut.
function applyClear(items) {
    const cuts = items.flatMap((item, k) => (item.clear ? [{ shape: item.shape, k }] : []));
    const near = boxFinder(cuts.map(({ shape }) => shapeBounds(shape)));
    const outlines = [];
    return items.flatMap((item, k) => {
        if (item.clear) return [];
        const hits = near(shapeBounds(item.shape)).filter((c) => cuts[c].k > k);
        if (!hits.length) return [item];
        const rest = cutOut([item.shape], hits.map((c) => (outlines[c] ??= outlineOf(cuts[c].shape))));
        return rest ? [{ ...item, shape: rest }] : [];
    });
}

const overlaps = (a, b) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

function x2Identity(text) {
    const match = FILE_FUNCTION.exec(text.slice(0, 8192));
    if (!match) return null;
    const [kind, ...rest] = match[1].split(',');
    const type = X2_TYPES[kind] ?? TYPE_DRAWING;
    if (type === TYPE_DRILL) return { type, side: SIDE_ALL, plated: kind !== 'NonPlated' };
    if (type === TYPE_OUTLINE) return { type, side: SIDE_ALL };
    if (type === TYPE_DRAWING) return { type, side: null };
    const side = rest.map((part) => X2_SIDES[part]).find(Boolean) ?? null;
    const copperIndex = Number(/^L(\d+)$/.exec(rest[0] ?? '')?.[1] ?? 0) || undefined;
    return { type, side: type === TYPE_COPPER ? (side ?? SIDE_INNER) : side, copperIndex };
}

function isLayerText(name, text) {
    if (/\.txt$/i.test(name)) return EXCELLON_HEAD.test(text);
    if (EAGLE_CAM.test(name)) return GERBER_HEAD.test(text);
    return true;
}

function keepCommentFormat(tree) {
    let format = null;
    for (const node of tree.children) {
        if (node.type === COMMENT) {
            const match = FILE_FORMAT.exec(node.comment);
            if (match) format = [Number(match[1]), Number(match[2])];
        } else if (node.type === COORDINATE_FORMAT) {
            if (!node.format && format) node.format = format;
            return;
        }
    }
}

function guessIdentity(filename, identities) {
    const identity = identities[filename];
    if (DRAWING_LAYER.test(filename)) return { type: TYPE_DRAWING, side: null };
    if (!identity.type && OUTLINE_LAYER.test(filename)) return { type: TYPE_OUTLINE, side: SIDE_ALL };
    if (identity.type === TYPE_DRILL && NOT_DRILL.test(filename)) return { type: TYPE_DRAWING, side: null };
    return identity;
}

function readLayers(files) {
    const identities = new Map();
    const unread = [];
    const trees = files.flatMap(({ name, bytes }, i) => {
        try {
            const text = new TextDecoder().decode(bytes);
            if (!isLayerText(name, text)) return [];
            const tree = readGerberText(text);
            if (tree.filetype === DRILL) keepCommentFormat(tree);
            else addMarks(tree);
            return [{ id: `layer-${i}`, filename: name, tree, x2: x2Identity(text) }];
        } catch {
            unread.push(name);
            return [];
        }
    });
    const guessed = identifyLayers(trees.filter((t) => t.tree.filetype !== DRILL).map((t) => t.filename));
    const layers = trees.map(({ id, filename, tree, x2 }) => {
        const identity =
            tree.filetype === DRILL ? { type: TYPE_DRILL, side: SIDE_ALL, plated: x2?.plated ?? !NON_PLATED.test(filename) } : (x2 ?? guessIdentity(filename, guessed));
        identities.set(id, identity);
        return { id, filename, type: identity.type, side: identity.side };
    });
    return { read: { layers, parseTreesById: Object.fromEntries(trees.map(({ id, tree }) => [id, tree])) }, identities, unread };
}

// Of several outlines, the first that closes is the board's; the others are drawings.
function pickOutline(layers, trees) {
    const outlines = layers.filter((l) => l.type === TYPE_OUTLINE && trees.has(l.id));
    const closes = (layer) => {
        const items = [];
        addTree(trees.get(layer.id), 1, 0, items);
        return closedLoops({ layers: [{ kind: 'edge' }], items }).length > 0;
    };
    const working = outlines.length > 1 && outlines.find(closes);
    if (working) for (const layer of outlines) if (layer !== working) layer.type = TYPE_DRAWING;
}

function kicadLayer(identity, filename, innerCount) {
    const top = identity.side === SIDE_TOP;
    const bottom = identity.side === SIDE_BOTTOM;
    const sided = (front, back, kind) =>
        top ? { name: front, kind, side: 'top', label: filename } : bottom ? { name: back, kind, side: 'bottom', label: filename } : null;
    switch (identity.type) {
        case TYPE_COPPER: {
            if (top || bottom) return sided('F.Cu', 'B.Cu', 'copper');
            const n = innerCount.get(filename) ?? innerCount.size + 1;
            innerCount.set(filename, n);
            return { name: `In${n}.Cu`, kind: 'copper', side: 'inner', label: filename };
        }
        case TYPE_SOLDERMASK:
            return sided('F.Mask', 'B.Mask', 'mask');
        case TYPE_SILKSCREEN:
            return sided('F.SilkS', 'B.SilkS', 'silk');
        case TYPE_SOLDERPASTE:
            return sided('F.Paste', 'B.Paste', 'paste');
        case TYPE_OUTLINE:
            return { name: 'Edge.Cuts', kind: 'edge', side: 'none', label: filename };
        default:
            return null;
    }
}

function arcPoints(seg, scale, out) {
    const [cx, cy] = seg.center;
    const a0 = seg.start[2];
    const a1 = seg.end[2];
    const steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / ARC_STEP));
    for (let i = 1; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        out.push((cx + Math.cos(a) * seg.radius) * scale, -(cy + Math.sin(a) * seg.radius) * scale);
    }
}

// Segments joined end to start become one polyline; a gap starts a new one.
function polylines(segments, scale) {
    const lines = [];
    let current = null;
    let lastX = NaN;
    let lastY = NaN;
    for (const seg of segments) {
        const sx = seg.start[0];
        const sy = seg.start[1];
        if (!current || Math.abs(sx - lastX) > 1e-9 || Math.abs(sy - lastY) > 1e-9) {
            current = [sx * scale, -sy * scale];
            lines.push(current);
        }
        if (seg.type === 'arc') arcPoints(seg, scale, current);
        else current.push(seg.end[0] * scale, -seg.end[1] * scale);
        lastX = seg.end[0];
        lastY = seg.end[1];
    }
    return lines;
}

function roundedRect(x, y, w, h, r, scale) {
    r = Math.min(r, w / 2, h / 2);
    if (r <= 0) return new Float64Array([x, y, x + w, y, x + w, y + h, x, y + h].map((v, i) => (i % 2 ? -v * scale : v * scale)));
    const pts = [];
    const corners = [
        [x + w - r, y + r, -Math.PI / 2],
        [x + w - r, y + h - r, 0],
        [x + r, y + h - r, Math.PI / 2],
        [x + r, y + r, Math.PI],
    ];
    for (const [cx, cy, start] of corners)
        for (let i = 0; i <= 8; i++) {
            const a = start + (Math.PI / 2) * (i / 8);
            pts.push((cx + Math.cos(a) * r) * scale, -(cy + Math.sin(a) * r) * scale);
        }
    return new Float64Array(pts);
}

function plotShape(shape, scale, emit) {
    switch (shape.type) {
        case 'circle':
            emit({ t: 'circle', x: shape.cx * scale, y: -shape.cy * scale, r: shape.r * scale, w: 0 });
            break;
        case 'rectangle':
            emit({ t: 'poly', rings: [roundedRect(shape.x, shape.y, shape.xSize, shape.ySize, shape.r ?? 0, scale)] });
            break;
        case 'polygon':
            emit({ t: 'poly', rings: [new Float64Array(shape.points.flatMap(([x, y]) => [x * scale, -y * scale]))] });
            break;
        case 'outline': {
            const rings = polylines(shape.segments, scale)
                .filter((r) => r.length >= 6)
                .map((r) => new Float64Array(r));
            if (rings.length) emit({ t: 'poly', rings });
            break;
        }
        case 'layeredShape': {
            // A macro's exposure-off parts only take away from the flash itself.
            if (!shape.shapes.some((part) => part.erase)) {
                for (const part of shape.shapes) plotShape(part, scale, emit);
                break;
            }
            let kept = [];
            for (const part of shape.shapes) {
                const pieces = [];
                plotShape(part, scale, (s) => pieces.push(s));
                if (!part.erase) kept.push(...pieces);
                else if (kept.length) {
                    const rest = cutAway(kept, pieces);
                    kept = rest ? [rest] : [];
                }
            }
            kept.forEach(emit);
            break;
        }
    }
}

function addTree(tree, scale, layer, items) {
    const drawn = [];
    let clear = false;
    const repeats = [...(tree.repeats ?? [])];
    let block = null;
    const repeat = () => {
        const { x = 1, y = 1, i = 0, j = 0 } = block?.repeat ?? {};
        const items = drawn.slice(block?.from);
        // A copy too many is a damaged file's, not a panel's.
        if (x * y > 1 && x * y * items.length < 2e6) {
            for (let k = 1; k < x * y; k++) {
                const [dx, dy] = [Math.floor(k / y) * i * scale, -(k % y) * j * scale];
                for (const item of items) drawn.push({ ...item, shape: moved(item.shape, dx, dy) });
            }
        }
    };
    const add = (kind, shape) => drawn.push(clear ? { layer, kind, shape, clear } : { layer, kind, shape });
    for (const node of tree.children) {
        if (node.type === 'imageShape') {
            const mark = markOf(node.shape);
            if (mark === 'repeat') {
                repeat();
                block = { from: drawn.length, repeat: repeats.shift() };
            } else if (mark) clear = mark === 'clear';
            else plotShape(node.shape, scale, (shape) => add('pad', shape));
        } else if (node.type === 'imagePath') {
            for (const line of polylines(node.segments, scale)) add('track', { t: 'line', pts: new Float64Array(line), w: node.width * scale });
        } else if (node.type === 'imageRegion') {
            const rings = polylines(node.segments, scale)
                .filter((r) => r.length >= 6)
                .map((r) => new Float64Array(r));
            if (rings.length) add('zone', { t: 'poly', rings });
        }
    }
    repeat();
    // (One at a time: a big layer is more than a call takes.)
    for (const item of drawn.some((one) => one.clear) ? applyClear(drawn) : drawn) items.push(item);
}

function addDrill(tree, scale, plated, holes) {
    for (const node of tree.children) {
        if (node.type === 'imageShape' && node.shape.type === 'circle') {
            const s = node.shape;
            holes.push({ x: s.cx * scale, y: -s.cy * scale, r: s.r * scale, plated });
        } else if (node.type === 'imagePath') {
            for (const seg of node.segments)
                holes.push({
                    x: seg.start[0] * scale,
                    y: -seg.start[1] * scale,
                    x2: seg.end[0] * scale,
                    y2: -seg.end[1] * scale,
                    r: (node.width * scale) / 2,
                    plated,
                });
        }
    }
}

export function readGerbers(files, title) {
    const { read, identities, unread } = readLayers(files);
    const trees = new Map();
    for (const { id, filename } of read.layers) {
        try {
            trees.set(id, { ...plot(read.parseTreesById[id]), repeats: read.parseTreesById[id].repeats });
        } catch {
            unread.push(filename);
        }
    }
    if (!trees.size) throw new Error('No Gerber layers were found.');
    pickOutline(read.layers, trees);
    const layers = [];
    const byName = new Map();
    const items = [];
    const holes = [];
    const notes = unread.map((name) => `${name} couldn't be read, so it is left out.`);
    const inner = new Map();
    const innerFiles = read.layers
        .filter((l) => l.type === TYPE_COPPER && identities.get(l.id)?.side === SIDE_INNER)
        .sort((a, b) => (identities.get(a.id)?.copperIndex ?? 0) - (identities.get(b.id)?.copperIndex ?? 0) || a.filename.localeCompare(b.filename));
    innerFiles.forEach((l, i) => inner.set(l.filename, i + 1));
    let user = 0;

    for (const layer of read.layers) {
        const tree = trees.get(layer.id);
        if (!tree) continue;
        const scale = tree.units === 'mm' ? 1 : MM_PER_INCH;
        const identity = identities.get(layer.id) ?? { type: layer.type, side: layer.side };
        identity.type = layer.type;
        if (identity.type === TYPE_DRILL) {
            addDrill(tree, scale, identity.plated ?? true, holes);
            continue;
        }
        let target = kicadLayer(identity, layer.filename, inner);
        if (target && byName.has(target.name)) {
            if (target.kind === 'edge') target = { name: 'Dwgs.User', kind: 'user', side: 'none', label: layer.filename };
            else notes.push(`${layer.filename} and another file are both ${target.name}; both are drawn on it.`);
        }
        if (!target) {
            user++;
            target = { name: `User.${user}`, kind: 'user', side: 'none', label: layer.filename };
            if (!layer.type) notes.push(`${layer.filename} wasn't recognised as a board layer, so it is on ${target.name}.`);
        }
        let index = byName.get(target.name);
        if (index === undefined) {
            index = layers.length;
            layers.push(target);
            byName.set(target.name, index);
        }
        const first = items.length;
        addTree(tree, scale, index, items);
        // (A filled outline is a pour on copper, and only a drawing on any other layer.)
        if (target.kind !== 'copper') for (let k = first; k < items.length; k++) if (items[k].kind === 'zone') items[k].kind = 'graphic';
    }

    const bounds = emptyBounds();
    const edge = byName.get('Edge.Cuts');
    for (const item of items) if (edge === undefined || item.layer === edge) shapeBounds(item.shape, bounds);
    if (!hasArea(bounds)) for (const item of items) shapeBounds(item.shape, bounds);
    for (const h of holes) grow(bounds, h.x, h.y, h.r);
    const board = { title, layers, items, holes, parts: [], nets: [], bounds, notes };
    if (edge !== undefined && !closedLoops(board).length) notes.push('The board outline is not one closed shape.');
    // (A layer looked at by itself has no outline to miss.)
    else if (edge === undefined && trees.size > 1) notes.push('No board outline was found.');
    return board;
}
