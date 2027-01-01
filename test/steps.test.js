// Ctrl+Z over moves and things hidden, in the order they were done.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { moves } from '../viewer/src/moves.js';
import { shownStep, steps } from '../viewer/src/steps.js';

function things(names) {
    const on = Object.fromEntries([...names].map((name) => [name, true]));
    const past = steps();
    let told = 0;
    const flip = (which, to) => {
        const all = [...which].map((name) => ({ show: (wanted) => { on[name] = wanted; }, isOn: () => on[name], was: on[name] }));
        for (const one of all) one.show(to);
        past.add(shownStep(all, to, () => { told++; }));
    };
    return { on, past, flip, shown: () => Object.keys(on).filter((name) => on[name]).join(''), get told() { return told; } };
}

test('hidden things come back one step at a time, those hidden together at once', () => {
    const all = things('abcd');
    assert.equal(all.past.undo(), false);
    all.flip('a', false);
    all.flip('bc', false);
    assert.equal(all.shown(), 'd');
    assert.ok(all.past.undo());
    assert.equal(all.shown(), 'bcd');
    assert.ok(all.past.undo());
    assert.equal(all.shown(), 'abcd');
    assert.equal(all.past.undo(), false);
    all.past.redo();
    all.past.redo();
    assert.equal(all.shown(), 'd');
    assert.equal(all.past.redo(), false);
    assert.equal(all.told, 4);
});

test('each of several goes back to how it was, and what is so already is passed over', () => {
    const all = things('abc');
    all.flip('a', false);
    all.flip('abc', false);
    all.past.undo();
    assert.equal(all.shown(), 'bc');
    // Something else has shown it meanwhile.
    all.on.a = true;
    assert.equal(all.past.undo(), false);
    assert.equal(all.shown(), 'abc');
    // And a new step ends what could be done again.
    all.flip('b', false);
    assert.equal(all.past.redo(), false);
});

test('a move and a hide share one list', () => {
    const part = new THREE.Group();
    new THREE.Group().add(part);
    const all = things('a');
    let placed = 0;
    const moved = moves({ past: all.past, placed: () => { placed++; } });
    const drag = () => { moved.begin(); moved.touch(part); part.position.x += 1; moved.end(); };
    drag();
    all.flip('a', false);
    drag();
    all.past.undo();
    assert.deepEqual([part.position.x, all.shown()], [1, '']);
    all.past.undo();
    assert.deepEqual([part.position.x, all.shown()], [1, 'a']);
    all.past.undo();
    assert.deepEqual([part.position.x, all.shown(), placed], [0, 'a', 2]);
});
