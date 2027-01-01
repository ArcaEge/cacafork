import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parse } from '@tracespace/parser';
import { readGerberText } from '../boards/gerberText.js';
import { fromSide } from '../viewer/src/boards/board.js';
import { connect } from '../viewer/src/boards/connect.js';
import { heightFor } from '../viewer/src/boards/edge.js';
import { boardFiles, boardOf, BOARD_KINDS, isBoardFile } from '../viewer/src/boards/files.js';
import { readGerber, readIbom, readKiCad } from '../viewer/src/boards/reader.js';
import { gerbers, ibomPage, kicadProject, oldSchematic, oneSheet } from './boards.js';

const bytesOf = (text) => new TextEncoder().encode(text);
const entriesOf = (files) => Object.entries(files).map(([path, text]) => ({ path, name: path.split('/').pop(), size: text.length, encrypted: false, bytes: async () => bytesOf(text) }));
const given = (files) => Object.entries(files).map(([path, text]) => ({ name: path.split('/').pop(), bytes: bytesOf(text) }));
const together = async (files, name) => {
    const entries = entriesOf(files);
    const entry = entries.find((one) => one.name === name);
    return boardFiles(entry, entries, BOARD_KINDS[/\.[^.]+$/.exec(name)[0]], (one) => one.bytes());
};
const near = (a, b, by = 0.06) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
const names = (list) => list.map(({ name }) => name).sort();
const copper = ({ layers, items }) => items.filter((item) => layers[item.layer].kind === 'copper');

describe('a KiCad project', () => {
    it('gives its board: layers, parts, nets and size', async () => {
        const { board, schematic } = await readKiCad(await together(kicadProject(), 'blinky.kicad_pcb'));
        assert.deepEqual(board.layers.filter(({ kind }) => kind === 'copper').map(({ name }) => name), ['F.Cu', 'B.Cu']);
        assert.equal(board.parts.length, 20);
        assert.deepEqual([board.parts.find(({ ref }) => ref === 'U1').value, board.parts.find(({ ref }) => ref === 'C3').side], ['CH32V003J4M6', 'bottom']);
        assert.ok(board.nets.includes('VBUS') && board.nets.includes('GND'));
        near(board.bounds.maxX - board.bounds.minX, 50, 0.2);
        near(board.bounds.maxY - board.bounds.minY, 30, 0.2);
        assert.deepEqual(board.notes, []);
        assert.deepEqual(schematic.sheets.map(({ parent }) => parent), [-1, 0]);
    });

    it('is joined up by its copper as its nets say', async () => {
        const { board } = await readKiCad(await together(kicadProject(), 'blinky.kicad_pcb'));
        const { group } = connect(board);
        const nets = new Map();
        board.items.forEach((item, k) => {
            if (board.layers[item.layer].kind !== 'copper' || item.net === undefined || group[k] < 0) return;
            nets.set(group[k], new Set([...(nets.get(group[k]) ?? []), item.net]));
        });
        assert.ok(nets.size > 10);
        for (const found of nets.values()) assert.equal(found.size, 1);
    });

    it('follows a net from sheet to sheet', async () => {
        const { schematic: { sheets, nets } } = await readKiCad(await together(kicadProject(), 'blinky.kicad_sch'));
        const net = nets.indexOf('+3V3');
        assert.deepEqual(sheets.map((sheet) => sheet.pins.some((pin) => pin.net === net)), [true, true]);
    });

    it('opens from any of its files, with only the files it is made of', async () => {
        const files = { ...kicadProject(), 'blinky/notes.md': 'x', 'other/other.kicad_sch': oneSheet() };
        const all = ['blinky.kicad_pcb', 'blinky.kicad_pro', 'blinky.kicad_sch', 'power.kicad_sch'];
        for (const name of all.slice(0, 3)) assert.deepEqual(names(await together(files, name)), all);
        assert.deepEqual(names(await together(files, 'other.kicad_sch')), ['other.kicad_sch']);
    });

    it('can be from before KiCad 6', async () => {
        const files = await together(oldSchematic(), 'old.sch');
        assert.deepEqual(names(files), ['old-cache.lib', 'old.sch']);
        const { schematic } = await readKiCad(files);
        assert.deepEqual(schematic.sheets[0].symbols.map(({ ref }) => ref).filter((ref) => !ref.startsWith('#')).sort(), ['D1', 'R1']);
    });

    it('says so when it is damaged', async () => {
        await assert.rejects(readKiCad([{ name: 'a.kicad_pcb', bytes: bytesOf('(kicad_pcb') }]));
        await assert.rejects(readKiCad([{ name: 'a.kicad_pcb', bytes: bytesOf('nothing like it') }]));
    });
});

describe('Gerber files', () => {
    it('stack up as layers with their holes', async () => {
        const files = gerbers();
        const { board } = await readGerber(given(files));
        assert.deepEqual(board.layers.map(({ name }) => name).sort(), ['B.Cu', 'B.Mask', 'B.SilkS', 'Edge.Cuts', 'F.Cu', 'F.Mask', 'F.Paste', 'F.SilkS']);
        const made = (await readKiCad(await together(kicadProject(), 'blinky.kicad_pcb'))).board;
        assert.equal(board.holes.length, made.holes.length);
        near(board.bounds.maxX - board.bounds.minX, 50, 0.2);
        assert.deepEqual(board.notes, []);
    });

    it('open with the rest of their own set, and no other', async () => {
        const [first] = Object.entries(gerbers()).filter(([path]) => /F_Cu/.test(path));
        const own = Object.fromEntries(Object.entries(gerbers()).map(([path, text]) => [`a/${path}`, text]));
        const other = Object.fromEntries(Object.entries(gerbers()).map(([path, text]) => [`b/${path.replace('blinky', 'other')}`, text]));
        assert.equal((await together({ ...own, ...other }, first[0].split('/').pop())).length, Object.keys(own).length);
    });

    it('clear what they say is clear, and repeat what they say to repeat', async () => {
        const layer = (body) => `%FSLAX26Y26*%\n%MOMM*%\n%ADD10C,1.0*%\nD10*\n${body}\nM02*\n`;
        const read = async (body) => (await readGerber([{ name: 'a.gtl', bytes: bytesOf(layer(body)) }])).board;
        const [plain, repeated] = [await read('X0Y0D03*'), await read('%SRX3Y2I5.0J4.0*%\nX0Y0D03*\n%SR*%')];
        assert.equal(copper(plain).length, 1);
        assert.equal(copper(repeated).length, 6);
        near(repeated.bounds.maxX - repeated.bounds.minX, 11);
        // What is cleared off the right of it is gone from there.
        const cleared = await read('X0Y0D03*\n%LPC*%\nX600000Y0D03*');
        near(cleared.bounds.maxX - cleared.bounds.minX, 0.8, 0.05);
        // Cut in two, and then cut again in the half that isn't first.
        const twice = await read('X0Y0D02*\nX10000000Y0D01*\n%LPC*%\nX5000000Y0D03*\n%LPD*%\nX50000000Y0D03*\n%LPC*%\nX2000000Y0D03*\nX8000000Y0D03*');
        assert.equal(twice.items[0].shape.rings.length, 4);
    });

    it('are read as tracespace reads them, but for what draws nothing', async () => {
        const wanted = ({ filetype, children }) => ({ filetype, children: children.filter(({ type }) => type !== 'comment' && type !== 'unimplemented') });
        const plain = (value) => JSON.parse(JSON.stringify(value, (key, one) => (key === 'position' ? undefined : one)));
        const odd = '*\n%FSLAX24Y24*%\n%MOIN*%\n%AMBox*\n0 a box*\n$2=$1x2*\n21,1,$1,$2,0,0,0*\n4,1,3,0,0,1,0,1,$1,0,0,$2*%\n%ADD11Box,0.1*%\n%ADD012C,0.01X0.005*%\nG54D11*\nX0Y0D02*D03*\nG75*\nG12*\nG2X10Y10I5J5D1*\nX20Y-20*\nX+30\nD01*\n%LPC*%\nG36*\nG37*\nX5D2*\nT3*\nM02*\n';
        for (const text of [...Object.values(gerbers()), odd]) assert.deepEqual(plain(wanted(readGerberText(text))), plain(wanted(parse(text))));
    });

    it('open quickly when they change polarity often, or have a pad with thousands of corners', async () => {
        const around = (n, r) => Array.from({ length: n + 1 }, (_, k) => [r * Math.cos((k % n) / n * 2 * Math.PI), r * Math.sin((k % n) / n * 2 * Math.PI)]);
        const at = ([x, y]) => `X${Math.round(x * 1e6)}Y${Math.round(y * 1e6)}`;
        const head = '%FSLAX46Y46*%\n%MOMM*%\n%ADD10C,0.9*%\n%ADD11C,0.6*%\n';
        const pour = `G36*\n${around(2000, 40).map((point, k) => `${at(point)}D0${k ? 1 : 2}*\n`).join('')}G37*\n`;
        const spots = Array.from({ length: 1500 }, (_, k) => at([(k % 50) - 25, Math.floor(k / 50) - 15]));
        // (KiCad breaks the line after every 20 corners.)
        const shape = around(3000, 2).map((point, k) => `${point.map((v) => v.toFixed(6)).join(',')},${k % 20 === 19 ? '\n' : ''}`).join('');
        const before = performance.now();
        const { board } = await readGerber([{ name: 'a.gtl', bytes: bytesOf(`${head}${pour}${spots.map((spot) => `%LPC*%\nD10*\n${spot}D03*\n%LPD*%\nD11*\n${spot}D03*\n`).join('')}M02*\n`) }]);
        const { board: odd } = await readGerber([{ name: 'a.gtl', bytes: bytesOf(`${head}%AMFreePoly0*\n4,1,3000,${shape}$1*%\n%ADD12FreePoly0,0*%\nD12*\nX0Y0D03*\nM02*\n`) }]);
        // (Going back to the start at every change, and for every corner, takes about 20 seconds, and this a tenth of one.)
        assert.ok(performance.now() - before < 5000);
        assert.equal(board.items.length, 1501);
        assert.equal(board.items[0].shape.rings.length, 1501);
        near(odd.bounds.maxX - odd.bounds.minX, 4);
    });
});

describe('an interactive BOM', () => {
    const read = (text) => readIbom([{ name: 'ibom.html', bytes: bytesOf(text) }]);

    it('gives its board and its table, and never runs', async () => {
        const { board, bom } = await read(ibomPage());
        assert.equal(globalThis.ibomRan, undefined);
        assert.equal(board.parts.length, 20);
        assert.deepEqual(bom.columns, ['Value', 'Footprint']);
        const leds = bom.rows.find(({ values }) => values[0] === 'Green');
        assert.deepEqual(leds.ids.map((id) => board.parts[id].ref), ['D1', 'D2', 'D3', 'D4']);
        assert.deepEqual([bom.left, bom.leftLabel, bom.about.revision], [['H1', 'H2'], 'Not in BOM', 'A']);
    });

    it('is told from any other page', () => {
        const kind = BOARD_KINDS['.html'];
        assert.equal(isBoardFile(kind, bytesOf(ibomPage())), true);
        assert.equal(isBoardFile(kind, bytesOf('<!doctype html><title>ibom</title><p>Moved</p>')), false);
    });

    it('says so when it is cut short', async () => {
        await assert.rejects(read(ibomPage().slice(0, 9000)), /cut short|damaged/);
    });
});

describe('which files are boards', () => {
    it('looks inside where the ending is shared', () => {
        assert.equal(isBoardFile(BOARD_KINDS['.sch'], bytesOf('<?xml version="1.0"?><eagle/>')), false);
        assert.equal(isBoardFile(BOARD_KINDS['.sch'], bytesOf(oldSchematic()['old.sch'])), true);
        for (const text of Object.values(gerbers())) assert.equal(isBoardFile(BOARD_KINDS['.gbr'], bytesOf(text)), true);
        assert.equal(isBoardFile(BOARD_KINDS['.art'], bytesOf('A picture made of letters\n')), false);
    });

    it('picks out the one the files are for', () => {
        const of = (files) => boardOf(entriesOf(files))?.name ?? null;
        assert.equal(of(kicadProject()), 'blinky.kicad_pcb');
        assert.match(of(gerbers()), /F_Cu/);
        assert.equal(of({ ...kicadProject(), ...gerbers(), 'ibom.html': ibomPage() }), 'blinky.kicad_pcb');
        assert.equal(of({ 'docs/ibom.html': ibomPage(), 'index.html': '<p>' }), 'ibom.html');
        assert.equal(of({ 'a/a.kicad_pcb': '', 'b/b.kicad_pcb': '' }), null);
        assert.equal(of({ 'readme.md': '' }), null);
    });
});

describe('the page around a board', () => {
    const SETUP = '(setup (textsize 1.5 1.5) (linewidth 0.15) (textlinewidth 0.15) (left_margin 10) (right_margin 10) (top_margin 10) (bottom_margin 10))';
    const own = (...items) => `(kicad_wks (version 20210606) (generator pl_editor) ${SETUP} ${items.join(' ')})`;
    const read = async (settings, frames = {}) => readKiCad(await together({ ...kicadProject(), 'blinky/blinky.kicad_pro': JSON.stringify(settings), ...frames }, 'blinky.kicad_pcb'));
    const named = (path) => ({ pcbnew: { page_layout_descr_file: path } });
    const across = (shapes) => { const all = shapes.flatMap(({ pts }) => [...pts].filter((_, k) => k % 2 === 0)); return Math.max(...all) - Math.min(...all); };

    it("is KiCad's own where the project names none, with its title block", async () => {
        const { board, schematic } = await read({});
        assert.deepEqual([board.page.width, board.page.height], [297, 210]);
        assert.ok(board.page.shapes.length > 100);
        // It doesn't count as the board, which is what the view is fitted to.
        near(board.bounds.maxX - board.bounds.minX, 50, 0.2);
        assert.ok(schematic.sheets.every((sheet) => sheet.shapes.some(({ role }) => role === 'frame')));
    });

    it("is the project's own where it has one, and KiCad's if that can't be found or read", async () => {
        const plain = (await read({})).board.page.shapes.length;
        const line = own('(line (name "") (start 0 0 ltcorner) (end 0 0 rbcorner))');
        for (const path of ['${KIPRJMOD}/frames/mine.kicad_wks', 'frames/mine.kicad_wks', 'C:\\Users\\me\\mine.kicad_wks']) {
            const { board, schematic } = await read(named(path), { 'blinky/frames/mine.kicad_wks': line });
            assert.deepEqual(board.page.shapes.map(({ pts }) => [...pts]), [[10, 10, 287, 200]]);
            // (The schematic has its own setting.)
            assert.ok(schematic.sheets[0].shapes.filter(({ role }) => role === 'frame').length > 100);
        }
        assert.equal((await read(named('gone.kicad_wks'))).board.page.shapes.length, plain);
        assert.equal((await read(named('mine.kicad_wks'), { 'blinky/mine.kicad_wks': 'not one' })).board.page.shapes.length, plain);
    });

    it('draws what a frame can hold as KiCad does', async () => {
        const shapes = async (...items) => (await read({ ...named('mine.kicad_wks'), text_variables: { WHO: 'somebody' } }, { 'blinky/mine.kicad_wks': own(...items) })).board.page.shapes;
        // A quarter turn is anticlockwise, and each outline is a polygon.
        const [one, two] = await shapes('(polygon (name "") (pos 40 40 ltcorner) (rotate 90) (pts (xy 0 0) (xy 10 0) (xy 10 5)) (pts (xy 0 0) (xy -3 0) (xy -3 -3)))');
        assert.deepEqual([one, two].map(({ t, rings }) => [t, [...rings[0]].map(Math.round)]), [['poly', [50, 50, 50, 40, 55, 40]], ['poly', [50, 50, 50, 53, 47, 53]]]);
        // A board is the first page.
        assert.equal((await shapes('(line (name "") (start 9 9) (end 2 2) (option notonpage1))', '(line (name "") (start 8 8) (end 2 2) (option page1only))')).length, 1);
        // Text is squeezed into the room it has, and a project's own words go in it.
        const text = (words, more = '') => shapes(`(tbtext "${words}" (name "") (pos 100 20) ${more})`);
        const long = across(await text('${WHO} ${WHO} ${WHO}'));
        near(long, across(await text('somebody somebody somebody')), 1e-6);
        assert.ok(long > 25);
        assert.ok(across(await text('${WHO} ${WHO} ${WHO}', '(maxlen 20)')) <= 20);
    });
});

describe('one side of a board', () => {
    it("shows its own copper and not the other side's, whatever the board was read from", async () => {
        const boards = [
            (await readKiCad(await together(kicadProject(), 'blinky.kicad_pcb'))).board,
            (await readGerber(given(gerbers()))).board,
            (await readIbom([{ name: 'ibom.html', bytes: bytesOf(ibomPage()) }])).board,
        ];
        for (const board of boards) {
            const shown = (side) => { const on = fromSide(board, side); return board.layers.filter((layer, k) => on[k]).map(({ name }) => name); };
            assert.ok(shown('top').includes('F.Cu') && shown('top').includes('Edge.Cuts'));
            assert.ok(shown('bottom').includes('B.Cu') && shown('bottom').includes('Edge.Cuts'));
            assert.ok(!shown('top').some((name) => name.startsWith('B.')));
            assert.ok(!shown('bottom').some((name) => name.startsWith('F.')));
        }
    });
});

describe('the edge over a parts list', () => {
    it('leaves some of the list and some of the board', () => {
        assert.deepEqual([heightFor(300, 800), heightFor(5, 800), heightFor(2000, 800), heightFor(300, 150)], [300, 88, 680, 88]);
    });
});
