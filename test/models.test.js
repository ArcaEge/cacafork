import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gzipSync, zstdCompressSync } from 'node:zlib';
import * as THREE from 'three';
import { libraryModel, modelFinder } from '../viewer/src/boards/files.js';
import { modelMatrix, modelPlaces, modelReader, modelShapes } from '../viewer/src/boards/models.js';
import { readKiCad } from '../viewer/src/boards/reader.js';
import { addressOf, kicadModel } from '../site/src/kicad-library.js';
import { kicadProject, modelOf, vrmlBox, withModels } from './boards.js';

const bytesOf = (text) => new TextEncoder().encode(text);
const boardOf = async (models, after) => {
    const [[path, text]] = Object.entries(withModels(kicadProject(), models, after)).filter(([name]) => name.endsWith('.kicad_pcb'));
    return (await readKiCad([{ name: path.split('/').pop(), bytes: bytesOf(text) }])).board;
};
const entry = (path, bytes = bytesOf(path)) => ({ path, name: path.split('/').pop(), encrypted: false, bytes: async () => bytes });
const R = 'Resistor_SMD:R_0603_1608Metric';
const near = (a, b) => a.forEach((value, k) => assert.ok(Math.abs(value - b[k]) < 1e-3, `${a} is not ${b}`));

describe("a board's 3D models", () => {
    it('are read with where they go, and one switched off is left out', async () => {
        const board = await boardOf({
            [R]: `${modelOf('${KIPRJMOD}/3d/r.step', { offset: [1, 2, 3], scale: [1, 1, 2], rotate: [0, -90, 180] })} ${modelOf('off.step', { more: '(hide yes)' })}`,
            'LED_SMD:LED_0805_2012Metric': modelOf('off.step', { more: '(hide yes)' }),
        });
        const part = (ref) => board.parts.find((one) => one.ref === ref);
        assert.deepEqual(part('R1').models, [{ path: '${KIPRJMOD}/3d/r.step', offset: [1, 2, 3], scale: [1, 1, 2], rotate: [0, -90, 180], opacity: 1 }]);
        assert.deepEqual(part('D1').models, []);
        assert.equal(part('U1').models, undefined);
        const [all, ...others] = modelPlaces(board);
        assert.equal(others.length, 0);
        assert.equal(all.places.length, board.parts.filter(({ footprint }) => footprint === R).length);
    });

    it('come out of an old board, whose offsets are in inches and names have no quotes', async () => {
        const text = '(kicad_pcb (version 20171130) (host pcbnew 5.1.0) (general (thickness 1.6)) (page A4) (layers (0 F.Cu signal) (31 B.Cu signal) (44 Edge.Cuts user))'
            + ' (module lib:R (layer F.Cu) (at 10 10) (fp_text reference R1 (at 0 0) (layer F.SilkS)) (pad 1 smd rect (at 0 0) (size 1 1) (layers F.Cu))'
            + ' (model ${KISYS3DMOD}/Resistor_SMD.3dshapes/R_0603_1608Metric.wrl (at (xyz 0.1 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 90)))))';
        const { board } = await readKiCad([{ name: 'old.kicad_pcb', bytes: bytesOf(text) }]);
        const [model] = board.parts[0].models;
        assert.equal(model.path, '${KISYS3DMOD}/Resistor_SMD.3dshapes/R_0603_1608Metric.wrl');
        near(model.offset, [2.54, 0, 0]);
        near(model.rotate, [0, 0, 90]);
    });

    it('can be kept inside the board', async () => {
        const kept = bytesOf('a model '.repeat(400));
        const packed = zstdCompressSync(kept).toString('base64').replace(/.{76}/g, '$&\n\t\t\t');
        const board = await boardOf({ [R]: modelOf('kicad-embed://r.step') }, `(embedded_files (file (name "r.step") (type model) (data |${packed}|) (checksum "00")) (file (name "sheet.pdf") (type datasheet) (data |AAAA|) (checksum "00")))`);
        assert.deepEqual(board.embedded.map(({ name }) => name), ['r.step']);
        const found = await modelReader({ files: board.embedded })('kicad-embed://r.step');
        assert.deepEqual([...found.bytes], [...kept]);
        assert.equal(await modelReader({ files: board.embedded })('kicad-embed://other.step'), null);
    });
});

describe('finding a model', () => {
    const board = entry('repo/pcb/board.kicad_pcb');
    const files = [board, entry('repo/pcb/3d/A.step'), entry('repo/lib/one.3dshapes/B.step'), entry('repo/lib/two.3dshapes/B.step'), entry('repo/lib/C.step')];
    const find = modelFinder(board, files);
    const path = (named) => find(named)?.path ?? null;

    it("goes from the project's folder, then by its name", () => {
        assert.equal(path('${KIPRJMOD}/3d/A.step'), 'repo/pcb/3d/A.step');
        assert.equal(path('${KIPRJMOD}/../lib/C.step'), 'repo/lib/C.step');
        assert.equal(path('C:\\Users\\me\\models\\two.3dshapes\\B.step'), 'repo/lib/two.3dshapes/B.step');
        assert.equal(path('${MY_MODELS}/c.STEP'), 'repo/lib/C.step');
        // One named as VRML that is there as STEP.
        assert.equal(path('${KIPRJMOD}/3d/A.wrl'), 'repo/pcb/3d/A.step');
        assert.equal(path('${KIPRJMOD}/3d/none.step'), null);
    });

    it("knows KiCad's own, and asks for nothing else by name", () => {
        assert.deepEqual(libraryModel('${KICAD9_3DMODEL_DIR}/Resistor_SMD.3dshapes/R_0603_1608Metric.wrl'), { name: 'Resistor_SMD.3dshapes/R_0603_1608Metric.step', version: 9 });
        assert.deepEqual(libraryModel('${KISYS3DMOD}/A.3dshapes/B.step'), { name: 'A.3dshapes/B.step', version: null });
        assert.equal(libraryModel('C:\\Program Files\\KiCad\\8.0\\share\\kicad\\3dmodels\\A.3dshapes\\B.step').name, 'A.3dshapes/B.step');
        for (const other of ['${KIPRJMOD}/A.3dshapes/B.step', '/home/me/secret.3dshapes/B.step', '${KICAD9_3DMODEL_DIR}/../B.step', '${KICAD9_3DMODEL_DIR}/B.step']) assert.equal(libraryModel(other), null, other);
    });

    it("looks in the files first, then in KiCad's library", async () => {
        const asked = [];
        const read = modelReader({ find, library: async ({ name }) => { asked.push(name); return name.includes('none') ? null : bytesOf('library'); } });
        assert.equal((await read('${KICAD9_3DMODEL_DIR}/two.3dshapes/B.step')).library, undefined);
        assert.deepEqual(asked, []);
        assert.deepEqual(await read('${KICAD9_3DMODEL_DIR}/X.3dshapes/Y.step'), { name: 'Y.step', bytes: bytesOf('library'), library: true });
        assert.equal(await read('${KICAD9_3DMODEL_DIR}/X.3dshapes/none.step'), null);
        assert.equal(await read('${KIPRJMOD}/secret.step'), null);
        assert.deepEqual(asked, ['X.3dshapes/Y.step', 'X.3dshapes/none.step']);
    });

    it("unpacks a compressed one", async () => {
        const squeezed = entry('repo/pcb/3d/Z.stpz', new Uint8Array(gzipSync('ISO-10303-21;')));
        const found = await modelReader({ find: modelFinder(board, [board, squeezed]) })('${KIPRJMOD}/3d/Z.stpz');
        assert.deepEqual([found.name, new TextDecoder().decode(found.bytes)], ['Z.step', 'ISO-10303-21;']);
    });
});

describe("KiCad's library", () => {
    it('is asked for the release a board names, then the newest, and once', async () => {
        const [asked, real] = [[], globalThis.fetch];
        globalThis.fetch = async (url, options) => {
            asked.push(String(url));
            assert.equal(options.credentials, 'omit');
            assert.equal(options.referrerPolicy, 'no-referrer');
            return String(url).endsWith('=master') ? new Response('model') : new Response('', { status: 404 });
        };
        try {
            const model = { name: 'A b.3dshapes/C.step', version: 8 };
            assert.equal(new TextDecoder().decode(await kicadModel(model)), 'model');
            await kicadModel(model);
        } finally { globalThis.fetch = real; }
        assert.deepEqual(asked, [addressOf('A b.3dshapes/C.step', '8.0.9'), addressOf('A b.3dshapes/C.step', 'master')]);
        assert.match(asked[0], /^https:\/\/gitlab\.com\/.*\/files\/A%20b\.3dshapes%2FC\.step\/raw\?ref=8\.0\.9$/);
    });
});

describe('a model on its part', () => {
    const model = (more = {}) => ({ path: 'a', offset: [0, 0, 0], scale: [1, 1, 1], rotate: [0, 0, 0], opacity: 1, ...more });
    const put = (part, given, point) => new THREE.Vector3(...point).applyMatrix4(modelMatrix({ x: 12, y: 9, rotation: 0, side: 'top', ...part }, model(given), { x: 10, y: 10 }, 0.8)).toArray();

    it('stands on the top, turned as its part is', () => {
        near(put({}, {}, [1, 0, 2]), [3, 1, 2.8]);
        near(put({ rotation: 90 }, {}, [1, 0, 2]), [2, 2, 2.8]);
    });
    it('hangs from the bottom', () => {
        near(put({ side: 'bottom' }, {}, [1, 0.5, 2]), [3, 0.5, -2.8]);
    });
    it('is scaled, turned and moved in that order', () => {
        // (A turn goes clockwise.)
        near(put({}, { offset: [0, 0, 1], scale: [2, 1, 1], rotate: [0, 0, 90] }, [1, 0, 0]), [2, -1, 1.8]);
        near(put({}, { rotate: [-90, 0, 0] }, [0, 1, 0]), [2, 1, 1.8]);
    });
});

describe('the shapes of a model', () => {
    it('are one for all its solid bodies, in millimetres and their own colours', async () => {
        const body = (x, more) => ({ triangles: Float32Array.from([x, 0, 0, x + 0.1, 0, 0, x, 0.1, 0]), normals: null, ...more });
        const open = async (bytes, name) => {
            assert.equal(name, 'a.step');
            return { components: [{ bodies: [body(0, { color: [1, 0, 0] })] }, { bodies: [body(1, {}), body(2, { opacity: 0.4 }), body(3, { hidden: true })] }] };
        };
        const shapes = await modelShapes({ name: 'a.step', bytes: new Uint8Array(1) }, open);
        assert.deepEqual(shapes.map(({ opacity, geometry }) => [opacity, geometry.attributes.position.count]), [[1, 6], [0.4, 3]]);
        const { position, normal, color } = shapes[0].geometry.attributes;
        near([...position.array.slice(9, 15)], [10, 0, 0, 11, 0, 0]);
        near([...normal.array.slice(0, 3)], [0, 0, 1]);
        near([...color.array.slice(0, 3)], [1, 0, 0]);
    });

    it('come from VRML too, which is in tenths of an inch', async () => {
        const [{ geometry, opacity }] = await modelShapes({ name: 'a.wrl', bytes: bytesOf(vrmlBox([1, 2, 3], [1, 0, 0])) });
        geometry.computeBoundingBox();
        near(geometry.boundingBox.max.toArray(), [2.54, 5.08, 7.62]);
        assert.equal(opacity, 1);
        assert.deepEqual([...geometry.attributes.color.array.slice(0, 3)], [1, 0, 0]);
    });

    it('with nothing in it is an error, and so is a page with no way to open it', async () => {
        await assert.rejects(modelShapes({ name: 'a.step', bytes: new Uint8Array(1) }, async () => ({ components: [] })), /nothing drawn/);
        await assert.rejects(modelShapes({ name: 'a.step', bytes: new Uint8Array(1) }), /no way to open/);
    });
});
