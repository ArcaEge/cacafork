import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { iconOf, keyGroups, notesOf } from '../viewer/src/key-files.js';

const entries = (files) => Object.entries(files).map(([path, size]) => ({ path, name: path.split('/').pop(), size }));
const listed = (files, suggested) => {
    const all = entries(files);
    return Object.fromEntries(keyGroups(all, all.find(({ path }) => path === suggested)).map(({ title, rows }) => [
        title, rows.map((row) => (row.hidden ? '- ' : '') + (row.folder ? `${row.folder} (${row.entries.length})` : row.entry.path)),
    ]));
};

describe('key files', () => {
    it('groups a project, in the order to look at it', () => {
        const groups = listed({
            'x/firmware/lib/util.h': 1, 'x/firmware/platformio.ini': 1, 'x/firmware/src/main.cpp': 1, 'x/docs/magazine.pdf': 1, 'x/bom_general.csv': 1,
            'x/production/ibom.html': 1, 'x/production/gerbers.zip': 1, 'x/production/gerber/b-F_Cu.gbr': 1, 'x/production/gerber/b-B_Cu.gbr': 1,
            'x/production/gerber/b.drl': 1, 'x/pcb/board.kicad_pcb': 1, 'x/pcb/board.kicad_pro': 1, 'x/pcb/board.kicad_sch': 1, 'x/pcb/power.kicad_sch': 1,
            'x/pcb/fp.pretty/README.md': 1, 'x/cad/case.step': 1, 'x/cad/README.md': 1, 'x/README.md': 1, 'x/JOURNAL.md': 1, 'x/LICENSE': 1, 'x/photo.png': 1,
        });
        assert.deepEqual(Object.keys(groups), ['Readme', 'Journal', '3D', 'PCB', 'Gerbers', 'Parts list', 'Drawings and documents', 'Firmware']);
        assert.deepEqual(groups.Readme, ['x/README.md', '- x/cad/README.md']);
        assert.deepEqual(groups.PCB, ['x/pcb/board.kicad_pro', 'x/pcb/board.kicad_sch', 'x/pcb/board.kicad_pcb', '- x/pcb/power.kicad_sch']);
        assert.deepEqual(groups.Gerbers, ['production/gerber (3)', 'x/production/gerbers.zip']);
        assert.deepEqual(groups['Parts list'], ['x/bom_general.csv', 'x/production/ibom.html']);
        assert.deepEqual(groups.Firmware, ['x/firmware/src/main.cpp', 'x/firmware/platformio.ini', '- x/firmware/lib/util.h']);
    });

    it('puts whole designs before their parts, old versions and meshes', () => {
        assert.deepEqual(listed({ 'arm v1.step': 900, 'arm v2.step': 1000, 'arm v2 (1).step': 1000, 'screw.step': 10, 'arm.stl': 5000, 'arm.f3d': 700 })['3D'],
            ['arm v2.step', 'arm.f3d', '- arm v2 (1).step', '- arm v1.step', '- screw.step', '- arm.stl']);
        assert.deepEqual(listed({ 'arm.x_t': 900, 'plate.X_B': 800, 'arm.stl': 5000 })['3D'], ['arm.x_t', 'plate.X_B', '- arm.stl']);
        assert.deepEqual(listed({ 'lamp.SLDASM': 5, 'arm.SLDPRT': 9 })['3D'], ['lamp.SLDASM', '- arm.SLDPRT']);
        assert.deepEqual(listed({ 'lamp.iam': 5, 'arm.ipt': 9, 'arm.stl': 5 })['3D'], ['lamp.iam', '- arm.ipt', '- arm.stl']);
        // Creo numbers each time a part is saved.
        assert.deepEqual(listed({ 'arm.prt.9': 5, 'arm.prt.10': 5, 'lid.prt.2': 4 })['3D'], ['arm.prt.10', 'lid.prt.2', '- arm.prt.9']);
        // What can't be drawn yet doesn't hide a mesh that can.
        assert.deepEqual(listed({ 'house.skp': 1, 'house.stl': 1 })['3D'], ['house.skp', 'house.stl']);
        // A board's own models give way to the case, unless there is no case.
        const board = { 'pcb/b.kicad_pcb': 1, 'pcb/3d/usb.step': 900 };
        assert.deepEqual(listed(board)['3D'], ['pcb/3d/usb.step']);
        assert.deepEqual(listed({ ...board, 'cad/case.step': 300 })['3D'], ['cad/case.step', '- pcb/3d/usb.step']);
    });

    it('puts the file they are for first, however small', () => {
        assert.deepEqual(listed({ 'big.step': 1000, 'small.step': 1 }, 'small.step')['3D'], ['small.step', 'big.step']);
    });

    it('shows meshes, and code that makes shapes, where that is all there is', () => {
        assert.deepEqual(listed({ 'a.stl': 1, 'a.scad': 1 })['3D'], ['a.stl', '- a.scad']);
        assert.deepEqual(listed({ 'a.scad': 1 })['3D'], ['a.scad']);
    });

    it('copes with sizes that are not known', () => {
        assert.deepEqual(listed({ 'b.step': null, 'a.step': null })['3D'], ['a.step', 'b.step']);
        assert.deepEqual(listed({ 'kept in lfs.step': null, 'a.step': 9 })['3D'], ['kept in lfs.step', 'a.step']);
    });

    it('shows twelve of a group, and never only hidden ones', () => {
        const { '3D': many } = listed(Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`${k}.stl`, 1])));
        assert.equal(many.filter((name) => !name.startsWith('- ')).length, 12);
        assert.equal(many.length, 30);
        assert.deepEqual(listed({ 'firmware/util.h': 1 }).Firmware, ['firmware/util.h']);
    });

    it('leaves out what other people made, and what is left over', () => {
        assert.deepEqual(listed({ 'node_modules/a/README.md': 1, 'OldVersions/a.step': 1, 'build/main.c.obj': 1, 'b-backups/b.kicad_pcb': 1, 'z.txt': 1 }), {});
    });

    it('takes drill files in a folder of their own with the layers beside them', () => {
        assert.deepEqual(listed({ 'README.md': 1, 'fab/copper/a.gtl': 1, 'fab/copper/a.gbl': 1, 'fab/drill/a.drl': 1 }).Gerbers, ['fab/copper (3)']);
        const [{ rows }] = keyGroups(entries({ 'a.gbl': 1, 'a.gtl': 1 }));
        assert.equal(rows[0].entry.path, 'a.gtl');
        assert.equal(rows[0].folder, 'Gerber files');
    });

    it('calls source code firmware only where there is a sketch', () => {
        assert.equal(listed({ 'README.md': 1, 'src/index.ts': 1 }).Firmware, undefined);
        assert.deepEqual(listed({ 'README.md': 1, 'src/util.h': 1, 'src/blink.ino': 1 }).Firmware, ['src/blink.ino', '- src/util.h']);
    });

    it('is quick with a great many files', () => {
        const many = entries(Object.fromEntries(Array.from({ length: 50_000 }, (_, k) => [`parts/${k % 300}/part ${k} v${k % 9}.step`, k])));
        const start = performance.now();
        keyGroups(many);
        assert.ok(performance.now() - start < 5000);
    });

    it('finds the notes to look through, the nearest first', () => {
        assert.deepEqual(notesOf(entries({ 'a/b/c.md': 1, 'a/z.markdown': 1, 'a/node_modules/x.md': 1, 'a/y.txt': 1 })).map(({ path }) => path), ['a/z.markdown', 'a/b/c.md']);
    });

    it('has an icon for each kind', () => {
        assert.deepEqual(['a.md', 'a.STEP', 'a.kicad_pcb', 'a.gtl', 'a.csv', 'ibom.html', 'a.pdf', 'a.zip', 'a.png', 'a.cpp', 'a.bin'].map(iconOf),
            ['notes', 'model', 'board', 'gerber', 'table', 'table', 'document', 'archive', 'picture', 'code', 'file']);
    });
});
