// What a click finds: the same as going through everything, in less.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bodyObject } from '../viewer/src/objects.js';
import { piecesNear } from '../viewer/src/picking.js';

// Numbers that look random and are the same every time.
function dice(seed) {
    let state = seed;
    return () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
}
// A bumpy sheet of small triangles, with a line along each of its rows.
function sheet(n) {
    const roll = dice(7);
    const heights = Array.from({ length: (n + 1) ** 2 }, () => roll() * 0.6);
    const at = (i, j) => [i / 4, heights[i * (n + 1) + j], j / 4];
    const triangles = [];
    const edges = [];
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            triangles.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
            edges.push(...at(i, j), ...at(i, j + 1));
        }
    }
    return { triangles: Float32Array.from(triangles), normals: null, edges: Float32Array.from(edges), faceStarts: [0], edgeStarts: [0] };
}
function placed(body) {
    const object = bodyObject(body, 'Sheet', (material) => material);
    object.position.set(3, -2, 1);
    object.rotation.set(0.4, 1.1, -0.3);
    object.updateMatrixWorld(true);
    return object;
}
// Lines of sight at, past and along the sheet, straight ones too.
function sights() {
    const roll = dice(3);
    const spot = () => new THREE.Vector3(roll() * 14 - 2, roll() * 14 - 9, roll() * 14 - 6);
    const some = Array.from({ length: 200 }, () => { const from = spot().multiplyScalar(3); return new THREE.Ray(from, spot().sub(from).normalize()); });
    return [...some, new THREE.Ray(new THREE.Vector3(5, 20, 1), new THREE.Vector3(0, -1, 0)), new THREE.Ray(new THREE.Vector3(5, -1, 30), new THREE.Vector3(0, 0, -1))];
}

test('a big body is hit where it was when every triangle was looked at', () => {
    const [mesh] = placed(sheet(40)).children;
    let hits = 0;
    for (const ray of sights()) {
        const caster = new THREE.Raycaster(ray.origin, ray.direction);
        const all = [];
        THREE.Mesh.prototype.raycast.call(mesh, caster, all);
        const found = [];
        mesh.raycast(caster, found);
        const about = (list) => list.map(({ faceIndex, distance }) => [faceIndex, distance]);
        assert.deepEqual(about(found), about(all));
        hits += all.length;
    }
    assert.ok(hits > 50, String(hits));
    // It still draws all of itself.
    assert.deepEqual([mesh.geometry.drawRange.start, mesh.geometry.drawRange.count], [0, Infinity]);
});

test('no edge near the pointer is missed, and most of the others are passed over', () => {
    const [, line] = placed(sheet(40)).children;
    const { position } = line.geometry.attributes;
    const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
    let near = 0;
    let looked = 0;
    for (const ray of sights()) {
        const seen = new Set();
        piecesNear(line, ray, () => 0.2, (k) => seen.add(k));
        looked += seen.size;
        for (let k = 0; k < position.count; k += 2) {
            a.fromBufferAttribute(position, k).applyMatrix4(line.matrixWorld);
            b.fromBufferAttribute(position, k + 1).applyMatrix4(line.matrixWorld);
            if (ray.distanceSqToSegment(a, b) > 0.04) continue;
            near++;
            assert.ok(seen.has(k));
        }
    }
    assert.ok(near > 50, String(near));
    assert.ok(looked < (sights().length * position.count) / 2 / 5, String(looked));
});
