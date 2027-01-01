// Which faces are one surface: the sides of a round face in a mesh, and the
// halves of a cylinder.

import assert from 'node:assert/strict';
import test from 'node:test';
import { createUnc } from '@arcaege/unc';
import { partAt, wholeSurfaces } from '../viewer/src/surfaces.js';

// The outline [x, y][] pulled up by 2, as unc reads it from an STL.
async function pulledUp(outline) {
    const triangles = [];
    const middle = [0, 1].map((axis) => outline.reduce((sum, point) => sum + point[axis], 0) / outline.length);
    outline.forEach((a, k) => {
        const b = outline[(k + 1) % outline.length];
        triangles.push([[...a, 0], [...b, 0], [...b, 2]], [[...a, 0], [...b, 2], [...a, 2]], [[...middle, 2], [...a, 2], [...b, 2]], [[...middle, 0], [...b, 0], [...a, 0]]);
    });
    const stl = new DataView(new ArrayBuffer(84 + triangles.length * 50));
    stl.setUint32(80, triangles.length, true);
    triangles.forEach((three, t) => three.flat().forEach((value, k) => stl.setFloat32(84 + t * 50 + 12 + k * 4, value, true)));
    const design = await createUnc().open(stl.buffer, { name: 'made.stl' });
    return design.components[0].bodies[0];
}
const wholeOf = (body, known = null) => wholeSurfaces({ corners: body.triangles, faceStarts: body.faceStarts, edges: body.edges, edgeStarts: body.edgeStarts, known });
const sizesOf = (body, whole) => [...new Set(Array.from(body.faceStarts, (_, face) => whole.facesWith(face)))].map((faces) => faces.length).sort((a, b) => a - b);
const arc = (x, y, radius, from, to, pieces) => Array.from({ length: pieces + 1 }, (_, k) => {
    const turn = from + ((to - from) * k) / pieces;
    return [x + radius * Math.cos(turn), y + radius * Math.sin(turn)];
});

test('the sides of a round mesh are one surface, and its ends stay two', async () => {
    const body = await pulledUp(arc(0, 0, 5, 0, 2 * Math.PI, 48).slice(0, 48));
    assert.equal(body.faceStarts.length, 50);
    assert.deepEqual(sizesOf(body, wholeOf(body)), [1, 1, 48]);
});

test('a flat face that runs into a round one is not part of it', async () => {
    // A slot: two straight sides and two round ends.
    const body = await pulledUp([...arc(10, 0, 4, -Math.PI / 2, Math.PI / 2, 16), ...arc(-10, 0, 4, Math.PI / 2, 1.5 * Math.PI, 16)]);
    assert.deepEqual(sizesOf(body, wholeOf(body)), [1, 1, 1, 1, 16, 16]);
});

const edgesOf = (body, whole) => [...new Set(Array.from(body.edgeStarts, (_, curve) => whole.curvesWith(curve)))];
const pointsOf = (body, { curve, backwards }) => {
    const ends = [[...body.edges.subarray(body.edgeStarts[curve] * 6).slice(0, 3)], [...body.edges.subarray(0, (body.edgeStarts[curve + 1] ?? body.edges.length / 6) * 6).slice(-3)]];
    return backwards ? ends.reverse() : ends;
};

test('the pieces of a round edge are one, one after the other', async () => {
    const pin = await pulledUp(arc(0, 0, 5, 0, 2 * Math.PI, 48).slice(0, 48));
    const slot = await pulledUp([...arc(10, 0, 4, -Math.PI / 2, Math.PI / 2, 16), ...arc(-10, 0, 4, Math.PI / 2, 1.5 * Math.PI, 16)]);
    assert.equal(edgesOf(pin, wholeOf(pin)).length, 2);
    // Each end of it has two round edges and two straight ones.
    assert.equal(edgesOf(slot, wholeOf(slot)).length, 8);
    for (const body of [pin, slot]) {
        for (const chain of edgesOf(body, wholeOf(body))) {
            const points = chain.map((one) => pointsOf(body, one));
            for (let k = 1; k < points.length; k++) assert.deepEqual(points[k][0], points[k - 1][1]);
            if (body === pin) assert.deepEqual(points[0][0], points.at(-1)[1]);
        }
    }
});

test('edges that meet at a corner are on their own', async () => {
    const body = await pulledUp(arc(0, 0, 5, 0, 2 * Math.PI, 4).slice(0, 4));
    assert.equal(edgesOf(body, wholeOf(body)).length, 12);
});

test('sides that meet at an edge are on their own', async () => {
    const body = await pulledUp(arc(0, 0, 5, 0, 2 * Math.PI, 8).slice(0, 8));
    assert.deepEqual(sizesOf(body, wholeOf(body)), Array(10).fill(1));
});

// A tube of 24 sides in two halves, with the two lines between them.
function halves() {
    const at = (k, z) => [Math.cos((k / 12) * Math.PI), Math.sin((k / 12) * Math.PI), z];
    const triangles = [];
    for (let k = 0; k < 24; k++) triangles.push(at(k, 0), at(k + 1, 0), at(k + 1, 1), at(k, 0), at(k + 1, 1), at(k, 1));
    return { triangles: Float32Array.from(triangles.flat()), faceStarts: [0, 24], edges: Float32Array.from([at(0, 0), at(0, 1), at(12, 0), at(12, 1), at(0, 0), at(1, 0)].flat()), edgeStarts: [0, 1, 2] };
}
const cylinder = (more = {}) => ({ kind: 'cylinder', point: [0, 0, 0], axis: [0, 0, 1], radius: 1, ...more });

test('the halves of a cylinder are one, without the lines between them', () => {
    const body = halves();
    // (Its axis may point the other way, from another point on it.)
    const whole = wholeOf(body, [cylinder(), cylinder({ point: [0, 0, 7], axis: [0, 0, -1] })]);
    assert.deepEqual(whole.facesWith(1), [0, 1]);
    assert.deepEqual([0, 1, 2].map(whole.isSeam), [true, true, false]);
    assert.equal(whole.facesWith(0), whole.facesWith(1));
});

test('other surfaces beside each other stay apart', () => {
    for (const other of [cylinder({ radius: 1.01 }), cylinder({ point: [0.01, 0, 0] }), cylinder({ axis: [0, 0.1, 0.995] }), { kind: 'plane' }, { kind: 'spline' }, null]) {
        const whole = wholeOf(halves(), [cylinder(), other]);
        assert.deepEqual([whole.facesWith(0), whole.isSeam(0)], [[0], false]);
    }
});

test('which face or curve something is in', () => {
    assert.deepEqual([0, 3, 4, 9, 10, 99].map((k) => partAt([0, 4, 10], k)), [0, 0, 1, 1, 2, 2]);
});
