// The lines down the sides of round faces in wireframe: which there are, and that
// the two that are drawn of a cylinder are where it curves out of sight.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { bodyObject } from '../viewer/src/objects.js';
import { outlines, roundSides } from '../viewer/src/outlines.js';

const paint = (material) => material;
// A closed cylinder of `count` sides, 1 in radius and 2 high. `backwards` turns
// every other triangle round.
function pin(count = 24, backwards = false) {
    const [triangles, normals, edges] = [[], [], []];
    const at = (k, z) => [Math.cos((k % count) / count * 2 * Math.PI), Math.sin((k % count) / count * 2 * Math.PI), z];
    const add = (three, ways) => {
        const turned = backwards && triangles.length % 2 === 0;
        for (const k of turned ? [0, 2, 1] : [0, 1, 2]) { triangles.push(...three[k]); normals.push(...ways[k]); }
    };
    for (let k = 0; k < count; k++) {
        const [a, b, c, d] = [at(k, 0), at(k + 1, 0), at(k + 1, 2), at(k, 2)];
        const out = (p) => [p[0], p[1], 0];
        add([a, b, c], [a, b, c].map(out));
        add([a, c, d], [a, c, d].map(out));
        add([[0, 0, 2], d, c], Array(3).fill([0, 0, 1]));
        add([[0, 0, 0], b, a], Array(3).fill([0, 0, -1]));
        edges.push(...a, ...b, ...d, ...c);
    }
    return { name: 'Pin', triangles: Float32Array.from(triangles), normals: Float32Array.from(normals), edges: Float32Array.from(edges), faceStarts: [0], edgeStarts: [0] };
}
// What the graphics card keeps, seen along `sight` from far off.
function kept({ position, one, two }, sight) {
    const out = [];
    const facing = (list, n) => list[n * 4] * sight[0] + list[n * 4 + 1] * sight[1] + list[n * 4 + 2] * sight[2];
    for (let n = 0; n < position.length / 3; n += 2) if (facing(one, n) * facing(two, n) <= 0) out.push(Array.from(position.slice(n * 3, n * 3 + 6)));
    return out;
}

for (const backwards of [false, true]) {
    test(`a cylinder has a line down each side, from wherever it is seen${backwards ? ', whichever way its triangles go round' : ''}`, () => {
        const body = pin(24, backwards);
        const found = roundSides(body.triangles, body.normals, body.edges);
        // One for each of its sides: none on its ends, across a side or on an edge.
        assert.equal(found.position.length / 6, 24);
        for (const turn of [0.1, 0.77, 2.3, 4.05]) {
            const lines = kept(found, [Math.cos(turn), Math.sin(turn), 0.4]);
            assert.equal(lines.length, 2);
            for (const [x, y, z, u, v, w] of lines) {
                assert.ok(Math.abs(x * Math.cos(turn) + y * Math.sin(turn)) < 0.14, 'off to the side');
                assert.deepEqual([x, y], [u, v]);
                assert.equal(Math.abs(z - w), 2);
            }
        }
    });
}

test('both ends of a line have the same to go by', () => {
    const { position, other, one, two } = roundSides(pin().triangles, pin().normals, pin().edges);
    for (let n = 0; n < position.length / 3; n += 2) {
        assert.deepEqual(position.slice(n * 3, n * 3 + 3), other.slice(n * 3 + 3, n * 3 + 6));
        assert.deepEqual(position.slice(n * 3 + 3, n * 3 + 6), other.slice(n * 3, n * 3 + 3));
        assert.deepEqual(one.slice(n * 4, n * 4 + 4), one.slice(n * 4 + 4, n * 4 + 8));
        assert.deepEqual(two.slice(n * 4, n * 4 + 4), two.slice(n * 4 + 4, n * 4 + 8));
    }
});

test('a box has none', () => {
    const geometry = new THREE.BoxGeometry(1, 2, 3).toNonIndexed();
    const edges = new THREE.EdgesGeometry(geometry).attributes.position.array;
    assert.equal(roundSides(geometry.attributes.position.array, geometry.attributes.normal.array, edges).position.length, 0);
});

test('bodies have them in wireframe only, the big ones later, and again when drawn rounder', async () => {
    const meshes = [pin(64), pin(12), pin(24)].map((body) => bodyObject(body, 'Pin', paint).children[0]);
    let [time, drawn] = [0, 0];
    const sides = outlines({ paint, redraw: () => drawn++, now: () => (time += 60) });
    const counts = () => meshes.map((mesh) => mesh.children.filter((one) => one.visible).reduce((sum, { geometry }) => sum + geometry.attributes.position.count / 2, 0));
    sides.show(null);
    assert.deepEqual(counts(), [0, 0, 0]);
    sides.show(meshes);
    assert.deepEqual(counts(), [0, 12, 24]);
    while (counts().includes(0)) await new Promise((resolve) => { setTimeout(resolve); });
    assert.deepEqual(counts(), [64, 12, 24]);
    assert.ok(drawn > 0);
    meshes[1].geometry.setAttribute('position', meshes[2].geometry.attributes.position);
    sides.show(meshes);
    assert.deepEqual(counts(), [64, 24, 24]);
    sides.show(null);
    assert.equal(sides.material.visible, false);
    // One that is gone with a step of the timeline.
    sides.show(meshes.slice(0, 2));
    assert.deepEqual(counts(), [64, 24, 0]);
    sides.stop();
    assert.deepEqual(counts(), [0, 0, 0]);
});
