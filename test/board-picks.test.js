import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { layerColour } from '../viewer/src/boards/colours.js';
import { hatchLines } from '../viewer/src/boards/compile.js';
import { kindsOn } from '../viewer/src/boards/filter.js';
import { drawOrder } from '../viewer/src/boards/layers.js';
import { BoardPicker, hullOf } from '../viewer/src/boards/pick.js';
import { readGerber, readKiCad } from '../viewer/src/boards/reader.js';

// What a click picks on a board, and how its layers stack, both as KiCad does it.

const bytesOf = (text) => new TextEncoder().encode(text);
const box = (x1, y1, x2, y2) => `(polygon (pts (xy ${x1} ${y1}) (xy ${x2} ${y1}) (xy ${x2} ${y2}) (xy ${x1} ${y2})))`;
const poured = (layer, ...corners) => box(...corners).replace('(polygon', `(filled_polygon (layer "${layer}")`);
const zone = (net, layer, rest) => `(zone (net ${net}) (net_name "${net ? 'GND' : ''}") (layers ${layer}) (hatch edge 0.5) ${rest})`;
const four = (more = '') => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6)) (paper "A4")
    (layers (0 "F.Cu" signal) (4 "In1.Cu" signal) (6 "In2.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (7 "B.SilkS" user) (1 "F.Mask" user)
        (25 "Edge.Cuts" user) (31 "F.CrtYd" user) (35 "F.Fab" user) (17 "Dwgs.User" user))
    (net 0 "") (net 1 "GND") (net 2 "SIG")
    (gr_rect (start 0 0) (end 40 30) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts"))
    (footprint "Lib:R" (layer "F.Cu") (at 10 10)
        (property "Reference" "R1" (at 0 -3) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))
        (fp_rect (start -3 -1.5) (end 3 1.5) (stroke (width 0.1) (type solid)) (fill no) (layer "F.CrtYd"))
        (pad "1" smd rect (at -2 0) (size 1 1) (layers "F.Cu" "F.Mask") (net 2 "SIG"))
        (pad "2" smd rect (at 2 0) (size 1 1) (layers "F.Cu" "F.Mask") (net 1 "GND")))
    (segment (start 8 10) (end 8 20) (width 0.3) (layer "F.Cu") (net 2))
    (segment (start 2 18) (end 14 18) (width 0.3) (layer "B.Cu") (net 2))
    (segment (start 2 25) (end 14 25) (width 0.3) (layer "In1.Cu") (net 2) (locked yes))
    (via (at 8 20) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 2))
    ${zone(1, '"F.Cu" "B.Cu"', `(fill yes) ${box(1, 1, 39, 29)} ${poured('F.Cu', 1, 1, 39, 29)} ${poured('B.Cu', 1, 1, 39, 29)}`)}
    ${zone(0, '"*.Cu"', `(keepout (tracks not_allowed) (vias allowed) (pads allowed) (copperpour not_allowed) (footprints allowed)) ${box(25, 5, 35, 15)}`)}
    (gr_text "Hello there" (at 25 22) (layer "F.SilkS") (effects (font (size 1 1) (thickness 0.15))))
    ${more})`;
const read = async (text) => (await readKiCad([{ name: 'a.kicad_pcb', bytes: bytesOf(text) }])).board;
const layerOf = (board, name) => board.layers.findIndex((layer) => layer.name === name);
// What a click picks, in a word or two.
function picking(board, options = {}) {
    const picker = new BoardPicker(board);
    const at = (x, y, more = {}) => {
        const { pick, refused } = picker.pick(x, y, { pixel: 0.05, visible: board.layers.map(() => true), top: layerOf(board, 'F.Cu'), ...options, ...more });
        if (!pick) return refused.size ? `refused: ${[...refused].sort()}` : null;
        if ('part' in pick) return board.parts[pick.part].ref;
        if ('rule' in pick) return 'rule';
        if ('hole' in pick) return board.holes[pick.hole].via ? 'via' : 'hole';
        const item = board.items[pick.item];
        return `${item.kind} ${item.pad ?? board.layers[item.layer].name}`;
    };
    return at;
}
const only = (...kinds) => ({ allows: (kind) => kinds.includes(kind) || kind });

describe('the layers of a board', () => {
    const names = ['F.Cu', 'In1.Cu', 'In2.Cu', 'B.Cu', 'F.SilkS', 'B.SilkS', 'F.Mask', 'B.Mask', 'Edge.Cuts', 'Dwgs.User'];
    const layers = names.map((name) => ({ name, kind: /Cu$/.test(name) ? 'copper' : 'other', side: 'none' }));
    const fromTop = (top) => drawOrder(layers, names.indexOf(top)).map((k) => names[k]).reverse();

    it('go from the front to the back with the drawings over them, as in KiCad', () => {
        assert.deepEqual(fromTop(null), ['Dwgs.User', 'Edge.Cuts', 'F.Cu', 'F.Mask', 'F.SilkS', 'In1.Cu', 'In2.Cu', 'B.Cu', 'B.Mask', 'B.SilkS']);
    });

    it('have the active one on top, and with it the rest of its side', () => {
        assert.deepEqual(fromTop('F.Cu').slice(0, 5), ['F.Cu', 'F.Mask', 'F.SilkS', 'Dwgs.User', 'Edge.Cuts']);
        assert.deepEqual(fromTop('B.Cu').slice(0, 6), ['B.Cu', 'B.Mask', 'B.SilkS', 'Dwgs.User', 'Edge.Cuts', 'F.Cu']);
        assert.deepEqual(fromTop('B.SilkS').slice(0, 3), ['B.SilkS', 'B.Cu', 'B.Mask']);
        assert.deepEqual(fromTop('In2.Cu').slice(0, 3), ['In2.Cu', 'Dwgs.User', 'Edge.Cuts']);
    });

    it('have solid copper, so that what is under an area shows through the area alone', () => {
        for (const layer of layers.filter(({ kind }) => kind === 'copper')) assert.equal(layerColour(layer, {}).alpha, 1);
    });
});

describe('what a KiCad board tells of its things', () => {
    it('is which shapes belong together, what a text says and what is locked', async () => {
        const board = await read(four());
        const text = board.items.filter(({ kind, part }) => kind === 'text' && part === undefined);
        assert.ok(text.length > 5);
        assert.equal(new Set(text.map(({ thing }) => thing)).size, 1);
        assert.equal(board.things[text[0].thing].text, 'Hello there');
        // A pad is one thing with its mask, a via with its hole, and a pour on all its layers.
        const layersOf = (test) => { const { thing } = board.items.find(test); return board.items.filter((item) => item.thing === thing).map(({ layer }) => board.layers[layer].name).sort(); };
        assert.deepEqual(layersOf(({ pad }) => pad === '1'), ['F.Cu', 'F.Mask']);
        assert.deepEqual(layersOf(({ kind }) => kind === 'zone'), ['B.Cu', 'F.Cu']);
        assert.equal(board.holes[0].thing, board.items.find(({ kind }) => kind === 'via').thing);
        assert.deepEqual(board.things.filter(({ locked }) => locked).length, 1);
    });

    it('is where its rule areas are, with no copper in them', async () => {
        const { rules, layers, items } = await read(four());
        assert.equal(rules.length, 1);
        assert.deepEqual([rules[0].layers.map((k) => layers[k].name).sort(), rules[0].bars, rules[0].hatch], [['B.Cu', 'F.Cu', 'In1.Cu', 'In2.Cu'], ['tracks', 'copper'], 'edge']);
        assert.equal(items.filter(({ kind }) => kind === 'zone').length, 2);
    });

    it('takes in what a locked group holds, and "(locked no)" as it is meant', async () => {
        const line = (name, more = '') => `(gr_line (start 1 ${name}) (end 9 ${name}) (stroke (width 0.2) (type solid)) (layer "Dwgs.User") (uuid "${name}") ${more})`;
        const board = await read(four(`${line(31)} ${line(32)} ${line(33, '(locked no)')}
            (group "inner" (uuid "i") (members "31")) (group "outer" (uuid "o") (locked yes) (members "i" "32"))`));
        const locked = (y) => Boolean(board.things[board.items.find(({ shape }) => shape.t === 'line' && shape.pts[1] === y).thing].locked);
        assert.deepEqual([31, 32, 33].map(locked), [true, true, false]);
    });

    it('keeps teardrops with the tracks, and dimensions whole', async () => {
        const board = await read(four(`${zone(1, '"F.Cu"', `(attr (teardrop (type padvia))) (fill yes) ${box(20, 20, 21, 21)} ${poured('F.Cu', 20, 20, 21, 21)}`)}
            (dimension (type aligned) (layer "Dwgs.User") (uuid "d") (pts (xy 0 0) (xy 40 0)) (height -5)
                (gr_text "40 mm" (at 20 -6) (layer "Dwgs.User") (effects (font (size 1 1) (thickness 0.15))))
                (format (units 2) (units_format 1) (precision 4)) (style (thickness 0.1) (arrow_length 1.27) (text_position_mode 0) (extension_height 0.5) (extension_offset 0.5)))`));
        assert.equal(board.items.filter(({ kind }) => kind === 'teardrop').length, 1);
        assert.equal(new Set(board.items.filter(({ kind }) => kind === 'dimension').map(({ thing }) => thing)).size, 1);
        assert.equal(picking(board)(20, -5), 'dimension Dwgs.User');
    });
});

describe('a click on a board', () => {
    it('picks the smallest thing there', async () => {
        const at = picking(await read(four()));
        assert.equal(at(8, 10), 'pad 1');
        assert.equal(at(8, 15), 'track F.Cu');
        assert.equal(at(8, 20), 'via');
        assert.equal(at(20, 27), 'zone F.Cu');
        // Between its pads it is the part, for all that it is over the pour.
        assert.equal(at(10, 10.5), 'R1');
        assert.equal(at(60, 60), null);
    });

    it('picks a text between its letters as on them, and by itself', async () => {
        const board = await read(four());
        const at = picking(board);
        const [x, y] = board.items.find(({ kind, part }) => kind === 'text' && part === undefined).shape.pts;
        assert.equal(at(x, y), 'text F.SilkS');
        // (Where nothing else is nearer, such as a pour it is on.)
        assert.equal(at(25, 21.2, { pours: false }), 'text F.SilkS');
        assert.equal(at(10, 7, { pours: false }), 'text F.SilkS');
    });

    it('reaches through to the other layers, and to inner ones', async () => {
        const at = picking(await read(four()));
        assert.equal(at(4, 18), 'track B.Cu');
        assert.equal(at(4, 25), 'track In1.Cu');
    });

    it('goes by the active layer between things of a size', async () => {
        const board = await read(four());
        assert.equal(picking(board)(8, 18), 'track F.Cu');
        assert.equal(picking(board, { top: layerOf(board, 'B.Cu') })(8, 18), 'track B.Cu');
    });

    it('picks a rule area by its edge, and inside it', async () => {
        const at = picking(await read(four()));
        assert.equal(at(25, 10), 'rule');
        assert.equal(at(30, 10), 'rule');
    });

    it('leaves out what the filter does, and says what that was when nothing is left', async () => {
        const board = await read(four());
        const at = picking(board);
        assert.equal(at(8, 10, only('tracks')), 'track F.Cu');
        assert.equal(at(8, 10, only('footprints')), 'R1');
        assert.equal(at(8, 10, only('zones')), 'zone F.Cu');
        assert.equal(at(8, 10, only('vias')), 'refused: footprints,pads,tracks,zones');
        assert.equal(at(60, 60, only('vias')), null);
        const unlocked = { allows: (kind, locked) => (locked ? 'locked' : kind === 'tracks' || kind) };
        assert.equal(at(4, 25, unlocked), 'refused: locked,zones');
    });

    it('lets one pad of a locked footprint be picked, as KiCad does', async () => {
        const board = await read(four().replace('(at 10 10)', '(locked yes) (at 10 10)'));
        const at = picking(board, { allows: (kind, locked) => (locked ? 'locked' : true) });
        assert.equal(at(8, 10), 'pad 1');
        assert.equal(at(10, 10.5), 'zone F.Cu');
    });

    it('picks nothing that is hidden, or dimmed', async () => {
        const board = await read(four());
        const without = (...names) => ({ visible: board.layers.map(({ name }) => !names.includes(name)) });
        assert.equal(picking(board, without('F.Cu'))(8, 15), 'zone B.Cu');
        assert.equal(picking(board, { pours: false })(20, 27), null);
        const inner = { top: layerOf(board, 'In1.Cu'), alone: true };
        assert.equal(picking(board, inner)(4, 25), 'track In1.Cu');
        assert.equal(picking(board, inner)(4, 18), null);
        // A via goes through them all.
        assert.equal(picking(board, inner)(8, 20), 'via');
    });

    it('means the silkscreen when that is the active layer', async () => {
        const board = await read(four('(gr_line (start 2 18) (end 14 18) (stroke (width 1) (type solid)) (layer "F.SilkS"))'));
        assert.equal(picking(board)(4, 18), 'track B.Cu');
        assert.equal(picking(board, { top: layerOf(board, 'F.SilkS') })(4, 18), 'graphic F.SilkS');
    });
});

describe('the selection filter', () => {
    it('has the kinds a board has, in KiCad\'s order', async () => {
        assert.deepEqual(kindsOn(await read(four())), { kinds: ['footprints', 'text', 'tracks', 'vias', 'pads', 'graphics', 'zones', 'rules'], locked: true });
    });

    it('takes a filled outline in a Gerber as a pour on copper alone', async () => {
        const region = '%FSLAX26Y26*%\n%MOMM*%\nG36*\nX0Y0D02*\nX9000000Y0D01*\nX9000000Y9000000D01*\nX0Y0D01*\nG37*\nM02*\n';
        const kinds = async (name) => kindsOn((await readGerber([{ name, bytes: bytesOf(region) }])).board).kinds;
        assert.deepEqual([await kinds('a.gtl'), await kinds('a.gto')], [['zones'], ['graphics']]);
    });
});

describe('the lines of a rule area', () => {
    const square = [Float64Array.of(0, 0, 10, 0, 10, 10, 0, 10)];
    it('go in from its edge, or right across', () => {
        const edge = hatchLines(square, 'edge', 0.5);
        const full = hatchLines(square, 'full', 0.5);
        const longest = (lines) => Math.max(...lines.map(([x1, , x2]) => Math.abs(x2 - x1)));
        assert.ok(Math.abs(longest(edge) - 1) < 0.5 && longest(full) > 9);
        assert.ok(edge.length > full.length);
        for (const line of [...edge, ...full]) assert.ok(line.every((v) => v > -1e-9 && v < 10 + 1e-9));
        assert.deepEqual(hatchLines(square, 'none', 0.5), []);
    });

    it('stay a sensible number on a huge area', () => {
        assert.ok(hatchLines([Float64Array.of(0, 0, 1000, 0, 1000, 1000, 0, 1000)], 'edge', 0.01).length <= 4100);
    });
});

describe('the outline of a part', () => {
    it('is the tightest around its corners', () => {
        assert.deepEqual([...hullOf([0, 0, 4, 0, 2, 1, 4, 4, 0, 4, 2, 2])], [0, 0, 4, 0, 4, 4, 0, 4]);
    });
});
