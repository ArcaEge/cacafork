import { button, decorate, el } from '../dom.js';
import { layerColour } from './colours.js';
import { compileBoard, compileHoles, compileItems } from './compile.js';
import { layerTitle, listOrder } from './layers.js';
import { emptyBounds, hasArea, shapeBounds } from './model.js';
import { describe, inOrder, mm, plural, ruler, searchList, tabbed, toggle } from './parts.js';
import { BoardPicker, snapPoint } from './pick.js';
import { BoardCanvas } from './render.js';
import { space } from './space.js';

// A board, layer over layer: which show, and what is on them. Clicking copper
// lights up everything it is joined to.

const DRAWN = new Set(['copper', 'silk', 'edge']);

// The layers to look at from one side: its silkscreen and copper, and the outline.
export function fromSide(board, side) {
    return board.layers.map((layer) => layer.kind === 'edge' || (DRAWN.has(layer.kind) && layer.side === side));
}

// (A file by itself shows whatever it is.)
const everything = (board) => {
    const usual = board.layers.map((layer) => DRAWN.has(layer.kind));
    return usual.some((on, k) => on && board.items.some((item) => item.layer === k)) ? usual : board.layers.map(() => true);
};

function boundsOf(board) {
    if (hasArea(board.bounds)) return board.bounds;
    const all = emptyBounds();
    for (const item of board.items) shapeBounds(item.shape, all);
    return hasArea(all) ? all : { minX: 0, minY: 0, maxX: 10, maxY: 10 };
}

// How big the board is, along the middle of its outline as KiCad measures it.
function sizeOf(board) {
    const all = emptyBounds();
    for (const { layer, shape } of board.items) if (board.layers[layer].kind === 'edge') shapeBounds({ ...shape, w: 0 }, all);
    return hasArea(all) ? `${Number((all.maxX - all.minX).toFixed(1))} × ${Number((all.maxY - all.minY).toFixed(1))} mm` : null;
}

function partBounds(board, part) {
    const own = board.parts[part]?.bbox;
    if (own && hasArea(own)) return own;
    const all = emptyBounds();
    for (const item of board.items) if (item.part === part) shapeBounds(item.shape, all);
    return hasArea(all) ? all : null;
}

const group = (list) => {
    const at = new Map();
    list.forEach((value, k) => { if (value !== undefined) (at.get(value) ?? at.set(value, []).get(value)).push(k); });
    return at;
};

export function boardPane(host, { board, measures = true, colours, icons, connect, onPart = () => {}, signal }) {
    const canvas = el('canvas', 'cad-board-canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'The board');
    const side = el('aside', 'cad-browser cad-board-side');
    side.setAttribute('aria-label', 'Board');
    const panels = el('div', 'cad-panels');
    const [info, measuring] = ['Selected', 'Measure'].map((label) => {
        const panel = el('div', 'cad-dialog');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', label);
        panel.hidden = true;
        panels.append(panel);
        return panel;
    });
    host.append(canvas, side, panels);

    const whole = compileBoard(board);
    let bare = null;
    let fills = true;
    let flipped = false;
    let visible = everything(board);
    let selected = null;
    let selection = null;
    // What touches what, for a board whose files don't name its nets.
    let joined = null;
    const surface = new BoardCanvas(canvas, board, whole, colours);
    const picker = new BoardPicker(board);
    const bounds = boundsOf(board);
    const holesShown = () => board.layers.some((layer, k) => visible[k] && (layer.kind === 'copper' || layer.kind === 'edge')) || !board.layers.length;
    // (Worked out when first asked for: each is a walk over the whole board.)
    let kept = null;
    const byPart = () => {
        kept ??= { items: group(board.items.map((item) => item.part)), holes: group(board.holes.map((hole) => hole.part)) };
        return kept;
    };

    const ground = space(canvas, {
        signal,
        left: () => (side.offsetWidth && side.offsetWidth < host.clientWidth * 0.45 ? side.offsetWidth + 8 : 0),
        look: () => ({
            surface,
            bounds,
            flipped,
            background: colours.backdrop,
            draw(view) {
                surface.compiled = fills ? whole : bare;
                surface.render({ view, visible, holes: holesShown(), selection, measure: tape.points });
            },
        }),
        click(x, y, view) {
            if (tape.on) { tape.click(snapPoint(board, visible, x, y, 8 / view.zoom)); return; }
            const hit = picker.pick(x, y, 4 / view.zoom, visible, flipped, holesShown());
            const pour = hit && 'item' in hit && !fills && board.items[hit.item].kind === 'zone';
            choose(pour ? null : hit);
        },
    });
    const tape = ruler(measuring, () => { rule.set(tape.on); canvas.classList.toggle('is-measuring', tape.on); ground.request(); });

    // ---- what is selected ----

    const nameOf = (part) => board.parts[part]?.ref || `Part ${part + 1}`;

    // The pads some copper reaches, by part.
    function padsOf({ items, holes }) {
        const pads = new Map();
        const add = (part, pad) => {
            if (part === undefined) return;
            if (!pads.has(part)) pads.set(part, new Set());
            if (pad) pads.get(part).add(pad);
        };
        for (const k of items) if (board.items[k].kind === 'pad') add(board.items[k].part, board.items[k].pad);
        for (const k of holes) if (!board.holes[k].via) add(board.holes[k].part, board.holes[k].pad);
        return [...pads].sort(([a], [b]) => inOrder(nameOf(a), nameOf(b))).map(([part, numbers]) => ({
            name: nameOf(part),
            note: numbers.size ? `${numbers.size === 1 ? 'pad' : 'pads'} ${[...numbers].sort(inOrder).join(', ')}` : '',
            pick: () => { choose({ part }); look(part); },
        }));
    }

    const indices = (list, test) => list.flatMap((one, k) => (test(one, k) ? [k] : []));

    // What lights up for a pick, and what the panel says of it.
    function about(pick) {
        const hole = 'hole' in pick ? board.holes[pick.hole] : null;
        const item = 'item' in pick ? board.items[pick.item] : null;
        const layer = item && board.layers[item.layer];
        const copper = hole ? hole.plated : layer?.kind === 'copper';
        const part = pick.part ?? hole?.part ?? item?.part;
        const net = pick.net ?? (copper ? (hole ?? item).net : undefined);

        if (pick.parts || (part !== undefined && net === undefined && !copper)) {
            const parts = pick.parts ?? [part];
            const lit = { items: parts.flatMap((k) => byPart().items.get(k) ?? []), holes: parts.flatMap((k) => byPart().holes.get(k) ?? []) };
            if (pick.parts?.length > 1) return { lit, says: null };
            const { value, footprint, side: on, x, y, rotation, props = [] } = board.parts[parts[0]];
            return {
                lit,
                says: {
                    title: nameOf(parts[0]),
                    detail: value,
                    facts: [['Value', value], ['Footprint', footprint], ['Side', on === 'bottom' ? 'Bottom' : 'Top'],
                        ['Position', measures && `${mm(x)}, ${mm(y)}`], ['Turned', rotation ? `${Number(rotation.toFixed(2))}°` : null], ...props],
                },
            };
        }

        const width = item?.shape.t === 'line' && item.shape.w > 0 && measures ? mm(item.shape.w, 3) : null;
        const facts = [];
        let title;
        if (hole) {
            title = hole.via ? 'Via' : `${hole.plated ? 'Plated' : 'Unplated'} ${hole.x2 === undefined ? 'hole' : 'slot'}`;
            if (measures) facts.push([hole.x2 === undefined ? 'Hole' : 'Slot', mm(hole.r * 2, 3)], ['Across', hole.reach && mm(hole.reach * 2, 3)]);
        } else if (item) {
            title = { pad: 'Pad', track: 'Track', via: 'Via', zone: 'Filled area', text: 'Text' }[item.kind] ?? 'Drawing';
            facts.push(['Layer', layerTitle(layer)], ['Width', width], ['File', layer.label !== layer.name && layer.label]);
        }
        if (part !== undefined) facts.unshift(['Part', [nameOf(part), (hole ?? item)?.pad].filter(Boolean).join(' pad ')]);

        if (net !== undefined) {
            const lit = { items: indices(board.items, (one) => one.net === net), holes: indices(board.holes, (one) => one.net === net) };
            const vias = lit.holes.filter((k) => board.holes[k].via).length;
            const tracks = lit.items.filter((k) => board.items[k].kind === 'track').length;
            facts.push(['Net', title && board.nets[net]], ['Made of', [tracks && plural(tracks, 'track'), vias && plural(vias, 'via')].filter(Boolean).join(', ')]);
            return { lit, says: { title: title ?? board.nets[net], detail: title ? '' : 'Net', facts, lists: [{ title: 'Joins', rows: padsOf(lit) }] } };
        }
        if (copper && !joined) {
            connect().then((found) => { joined = found; if (selected === pick) choose(pick); }, () => {});
            return { lit: item ? { items: [pick.item], holes: [] } : { items: [], holes: [pick.hole] }, says: { title, facts, note: "Working out what it's joined to…" } };
        }
        const whichGroup = copper ? (hole ? joined.holeGroup[pick.hole] : joined.group[pick.item]) : -1;
        if (whichGroup < 0) return { lit: item ? { items: [pick.item], holes: [] } : { items: [], holes: [pick.hole] }, says: { title, facts } };
        const lit = { items: indices(board.items, (one, k) => joined.group[k] === whichGroup), holes: indices(board.holes, (one, k) => joined.holeGroup[k] === whichGroup) };
        const layers = new Set(lit.items.map((k) => board.items[k].layer)).size;
        facts.push(['Joined to', `${plural(lit.items.length + lit.holes.length - 1, 'other shape')} on ${plural(layers, 'layer')}`]);
        return { lit, says: { title, facts, lists: [{ title: 'Joins', rows: padsOf(lit) }] } };
    }

    function choose(pick, { tell = true } = {}) {
        selected = pick;
        info.hidden = true;
        selection = null;
        let part;
        if (pick) {
            const { lit, says } = about(pick);
            const perLayer = board.layers.map(() => []);
            for (const k of lit.items) if (fills || board.items[k].kind !== 'zone') perLayer[board.items[k].layer].push(k);
            selection = {
                layers: perLayer.map((list) => (list.length ? compileItems(board.items, list) : null)),
                holes: lit.holes.length ? compileHoles(lit.holes.map((k) => board.holes[k])) : null,
            };
            if (says) describe(info, says, () => choose(null));
            part = pick.part ?? ('item' in pick ? board.items[pick.item].part : 'hole' in pick ? board.holes[pick.hole].part : undefined);
        }
        lists.parts?.mark(pick?.part ?? null);
        lists.nets?.mark(pick?.net ?? null);
        if (tell) onPart(part ?? null);
        ground.request();
    }
    const look = (part) => { const box = partBounds(board, part); if (box) ground.zoomTo(box, 0.32); };

    // ---- the list ----

    const lists = {};
    const rows = [];
    // The layers as they were before one was shown by itself.
    let before = null;

    function sync() {
        rows.forEach(({ row, bulb, name, k }) => {
            row.classList.toggle('is-off', !visible[k]);
            bulb.setAttribute('aria-pressed', String(visible[k]));
            bulb.title = `${visible[k] ? 'Hide' : 'Show'} ${name}`;
            bulb.setAttribute('aria-label', bulb.title);
        });
        ground.request();
    }
    function show(next) {
        before = null;
        visible = next;
        sync();
    }

    function layerList(body) {
        const list = el('ul', 'cad-tree');
        for (const k of listOrder(board.layers)) {
            const layer = board.layers[k];
            if (!whole.layers[k].count) continue;
            const name = layerTitle(layer);
            const item = el('li', 'cad-node is-leaf');
            const row = el('div', 'cad-row cad-board-layer');
            const bulb = button('cad-bulb', icons.tree.bulb, '');
            bulb.addEventListener('click', () => show(visible.map((on, i) => (i === k ? !on : on))));
            const swatch = el('span', 'cad-swatch');
            const words = el('button', 'cad-name cad-board-only', name);
            words.type = 'button';
            words.title = [`Show only ${name}`, layer.label && layer.label !== layer.name ? layer.label : layer.name].join(' · ');
            words.addEventListener('click', () => {
                const alone = visible[k] && visible.every((on, i) => on === (i === k));
                if (alone && before) { show(before); return; }
                const last = before ?? visible;
                show(visible.map((on, i) => i === k));
                before = last;
            });
            row.append(bulb, swatch, words);
            item.append(row);
            list.append(item);
            rows.push({ row: item, bulb, name, k, swatch });
        }
        body.append(list);
        for (const note of board.notes) body.append(el('p', 'cad-note', note));
        paintSwatches();
        sync();
    }
    const paintSwatches = () => {
        for (const { swatch, k } of rows) swatch.style.background = layerColour(board.layers[k], colours).colour;
    };

    const partRows = board.parts.map((part, id) => ({ id, name: part.ref, note: part.value ?? '' })).filter(({ name }) => name).sort((a, b) => inOrder(a.name, b.name));
    const pinned = group(board.items.map((item) => (item.kind === 'pad' ? item.net : undefined)));
    const netRows = board.nets.map((name, id) => ({ id, name, note: '' })).filter(({ id, name }) => name && pinned.has(id)).sort((a, b) => inOrder(a.name, b.name));
    const listTab = (key, what, all, pick) => [`${what[0].toUpperCase()}${what.slice(1)}`, (body) => {
        lists[key] = searchList({ rows: all, what, pick });
        body.append(lists[key].box);
    }];
    const title = el('div', 'cad-pane-title cad-board-title', 'Board');
    side.append(title, tabbed([
        ['Layers', layerList],
        ...(partRows.length ? [listTab('parts', 'parts', partRows, ({ id }) => { choose({ part: id }); look(id); })] : []),
        ...(netRows.length ? [listTab('nets', 'nets', netRows, ({ id }) => choose({ net: id }))] : []),
    ]));

    // ---- the toolbar ----

    const sides = { top: null, bottom: null };
    function see(from) {
        flipped = from === 'bottom';
        sides.top?.set(!flipped);
        sides.bottom?.set(flipped);
        canvas.setAttribute('aria-label', flipped ? 'The board from below' : 'The board from above');
        show(fromSide(board, from));
        ground.turn();
    }
    const has = (from) => board.layers.some((layer, k) => layer.side === from && DRAWN.has(layer.kind) && whole.layers[k].count);
    const tools = [];
    if (has('top') && has('bottom')) {
        sides.top = toggle('Top', 'From above', () => see('top'));
        sides.bottom = toggle('Bottom', 'From below, mirrored as it would be in your hand', () => see('bottom'));
        const pair = el('span', 'cad-board-pair');
        pair.append(sides.top.node, sides.bottom.node);
        tools.push(pair);
    }
    if (board.items.some((item) => item.kind === 'zone')) {
        const pours = toggle('Fills', 'Show or hide the filled areas of copper', (on) => {
            fills = on;
            if (!on) {
                const perLayer = board.layers.map(() => []);
                board.items.forEach((item, k) => { if (item.kind !== 'zone') perLayer[item.layer].push(k); });
                bare ??= { layers: perLayer.map((list) => compileItems(board.items, list)), holes: whole.holes };
            }
            pours.set(on);
            choose(selected, { tell: false });
        });
        pours.set(true);
        tools.push(decorate(pours.node, icons.tools.fills));
    }
    const rule = toggle('Measure', 'Measure between two points (M)', (on) => tape.turn(on));
    if (measures) tools.push(decorate(rule.node, icons.tools.measure, 'M'));
    const fit = el('button', 'cad-tool', 'Fit');
    fit.type = 'button';
    fit.title = 'Fit the board to the view';
    fit.addEventListener('click', () => ground.fit(true));
    tools.push(decorate(fit, icons.tools.fit));

    if (sides.top) see('top');

    return {
        tools,
        summary: [
            plural(board.layers.filter((layer, k) => layer.kind === 'copper' && whole.layers[k].count).length, 'copper layer'),
            partRows.length && plural(partRows.length, 'part'),
            measures && sizeOf(board),
        ].filter((words) => words && !words.startsWith('0 ')).join(' · '),
        repaint() { paintSwatches(); ground.request(); },
        // Lights up parts picked somewhere else, such as in a parts list.
        light(parts) { choose(parts.length ? { parts } : null, { tell: false }); if (parts.length === 1) look(parts[0]); },
        measure: () => measures && tape.turn(!tape.on),
        escape() {
            if (tape.on) tape.turn(false);
            else if (selected) choose(null);
            else return false;
            return true;
        },
    };
}
