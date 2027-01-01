// Undoing moves of parts, doing them again, and putting everything back.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { moves } from '../viewer/src/moves.js';

const scene = new THREE.Group();
function part(x = 0) {
    const one = new THREE.Group();
    one.position.x = x;
    scene.add(one);
    return one;
}
function drag(moved, parts, by, turn = 0) {
    moved.begin();
    for (const one of parts) {
        moved.touch(one);
        one.position.x += by;
        one.rotateZ(turn);
    }
    moved.end();
}
const at = (...parts) => parts.map(({ position }) => Math.round(position.x * 1e6) / 1e6);

test('a move is taken back and done again, one at a time', () => {
    const [a, b] = [part(1), part(2)];
    const moved = moves();
    assert.equal(moved.undo(), false);
    drag(moved, [a], 5, 0.5);
    drag(moved, [a, b], 10);
    drag(moved, [b], 1);
    assert.deepEqual(at(a, b), [16, 13]);
    moved.undo();
    assert.deepEqual(at(a, b), [16, 12]);
    moved.undo();
    assert.deepEqual(at(a, b), [6, 2]);
    assert.ok(Math.abs(a.rotation.z - 0.5) < 1e-9 && moved.any);
    moved.undo();
    assert.deepEqual(at(a, b), [1, 2]);
    assert.ok(Math.abs(a.rotation.z) < 1e-9 && !moved.any);
    assert.equal(moved.undo(), false);
    for (const want of [[6, 2], [16, 12], [16, 13]]) { assert.ok(moved.redo()); assert.deepEqual(at(a, b), want); }
    assert.equal(moved.redo(), false);
});

test('Reset is taken back too, and a new move ends what could be done again', () => {
    const [a, b] = [part(1), part(2)];
    const moved = moves();
    drag(moved, [a], 5);
    drag(moved, [b], 7);
    moved.reset();
    assert.deepEqual([...at(a, b), moved.any], [1, 2, false]);
    moved.reset(); // There is nothing to put back, or to take back.
    moved.undo();
    assert.deepEqual([...at(a, b), moved.any], [6, 9, true]);
    moved.undo();
    drag(moved, [a], 1);
    assert.equal(moved.redo(), false);
    assert.deepEqual(at(a, b), [7, 2]);
});

test('a press that moves nothing is no move', () => {
    const a = part();
    const moved = moves();
    drag(moved, [a], 3);
    drag(moved, [a], 0);
    moved.undo();
    assert.deepEqual(at(a), [0]);
});

test('the exploded view stays as it is', () => {
    const a = part(1);
    let off = null;
    const moved = moves({ offset: () => off });
    const explode = (x) => { a.position.x += x - (off?.x || 0); off = x ? new THREE.Vector3(x, 0, 0) : null; };
    explode(100);
    drag(moved, [a], 5);
    explode(50);
    assert.deepEqual(at(a), [56]);
    moved.undo();
    assert.deepEqual(at(a), [51]);
    explode(0);
    moved.redo();
    assert.deepEqual(at(a), [6]);
});

test('moves of bodies that are gone are passed over', () => {
    const [a, b] = [part(1), part(2)];
    const moved = moves();
    drag(moved, [a], 5);
    drag(moved, [b], 5);
    b.removeFromParent();
    assert.ok(moved.undo());
    assert.deepEqual(at(a), [1]);
});
