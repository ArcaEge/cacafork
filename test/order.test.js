// The order that see-through bodies are drawn in: the same from every side, as
// three.js sorts them, or surfaces flicker as the view turns.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { drawInOrder } from '../viewer/src/objects.js';

// By size, each at its own place.
function bodies(list) {
    return list.map(([name, size, at]) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, 1));
        mesh.name = name;
        mesh.position.set(...at);
        mesh.updateMatrixWorld();
        return mesh;
    });
}
// The orders met on the way round: by renderOrder, then farthest first, as
// three.js does.
function ordersRound(meshes) {
    const met = new Set();
    for (let turn = 0; turn < 6.28; turn += 0.05) {
        const sight = new THREE.Vector3(Math.cos(turn), Math.sin(turn), 0.5);
        const far = (mesh) => -mesh.position.dot(sight);
        met.add([...meshes].sort((a, b) => a.renderOrder - b.renderOrder || far(b) - far(a) || a.id - b.id).map((one) => one.name).join(' '));
    }
    return [...met];
}
const some = () => bodies([['pin', 1, [3, 0, 0]], ['plate', 20, [0, 1, 0]], ['gear', 8, [-3, 0, 2]], ['other gear', 8, [3, 1, 2]]]);

test('see-through bodies keep one order as the view turns, the largest first', () => {
    const meshes = some();
    assert.ok(ordersRound(meshes).length > 1);
    drawInOrder(meshes, true);
    assert.deepEqual(ordersRound(meshes), ['plate gear other gear pin']);
});

test('they come after the grid and before edges, and solid ones are left alone', () => {
    const meshes = some();
    drawInOrder(meshes, true);
    assert.ok(meshes.every(({ renderOrder }) => renderOrder > -1 && renderOrder < 0));
    drawInOrder(meshes, false);
    assert.ok(meshes.every(({ renderOrder }) => renderOrder === 0));
});

test('a body that is drawn larger counts as large', () => {
    const meshes = some();
    meshes[0].scale.setScalar(50);
    meshes[0].updateMatrixWorld();
    drawInOrder(meshes, true);
    assert.deepEqual(ordersRound(meshes), ['pin plate gear other gear']);
});
