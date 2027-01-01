// What lights up under the pointer, and that a click takes exactly that.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { litUp, rimOf } from '../viewer/src/lit.js';
import { bodyObject } from '../viewer/src/objects.js';
import { pointing, remembered } from '../viewer/src/pointing.js';

// A view with nothing but its pointer, where the test says when a frame comes.
function view({ aim = ({ clientX }) => (clientX < 0 ? null : things(Math.floor(clientX / 10))), ...options } = {}) {
    const element = new EventTarget();
    const log = { lit: null, times: 0, looks: 0, took: [] };
    let frames = [];
    let clock = 0;
    const pointer = pointing({
        element, now: () => clock, frame: (step) => frames.push(step),
        aim(event) { log.looks++; const lit = aim(event, (time) => { clock += time; }); return lit && { lit, act: () => log.took.push(lit) }; },
        light(lit) { log.lit = lit; log.times++; },
        ...options,
    });
    const frame = () => { const now = frames; frames = []; for (const step of now) step(); return now.length; };
    const send = (type, clientX = 0, clientY = 0, more = {}) => element.dispatchEvent(Object.assign(new Event(type), { clientX, clientY, pointerType: 'mouse', ...more }));
    return { pointer, log, frame, send, move(x, y, more) { send('pointermove', x, y, more); frame(); } };
}
const made = new Map();
const things = (k) => { if (!made.has(k)) made.set(k, { k }); return made.get(k); };
const wait = (time) => new Promise((resolve) => { setTimeout(resolve, time); });

// A box from one corner to the other, its six sides told apart.
function box([x0, y0, z0], [x1, y1, z1]) {
    const geometry = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed();
    geometry.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    return { triangles: geometry.attributes.position.array, normals: geometry.attributes.normal.array, edges: null, faceStarts: [0, 2, 4, 6, 8, 10] };
}

test('what is lit is what a click takes, wherever the pointer goes', () => {
    const meshes = [box([0, 0, 0], [4, 1, 3]), box([1, 1, 1], [2, 3, 2]), box([3, 0, 0], [5, 2, 1])].map((body) => bodyObject(body, 'Box', (material) => material).children[0]);
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
    camera.position.set(12, 9, 15);
    camera.lookAt(2, 1, 1);
    camera.updateMatrixWorld();
    const caster = new THREE.Raycaster();
    const same = remembered();
    const { log, move, send } = view({ aim({ clientX, clientY }) {
        caster.setFromCamera(new THREE.Vector2(clientX / 200 - 1, 1 - clientY / 200), camera);
        const [hit] = caster.intersectObjects(meshes, false);
        return hit ? same([hit.object, Math.floor(hit.faceIndex / 2)], () => ({ body: meshes.indexOf(hit.object), face: Math.floor(hit.faceIndex / 2) })) : null;
    } });
    const seen = new Set();
    let empty = 0;
    for (let k = 0; k < 900; k++) {
        const [x, y] = [(k * 37) % 400, (k * 91) % 400];
        move(x, y);
        const { lit } = log;
        log.took = [];
        send('pointerdown', x, y);
        // A hand isn't quite still.
        send('pointerup', x, y);
        assert.deepEqual(log.took, lit ? [lit] : [], `${x}, ${y}`);
        if (lit) seen.add(`${lit.body} ${lit.face}`); else empty++;
    }
    assert.ok(seen.size >= 7 && empty > 50, `${[...seen]}, ${empty}`);
});

test('a quick press finds the right thing lit, before any frame', () => {
    const { log, move, send } = view();
    move(5);
    send('pointermove', 55);
    assert.equal(log.lit, things(0));
    send('pointerdown', 55);
    assert.equal(log.lit, things(5));
    send('pointerup', 55);
    assert.deepEqual(log.took, [things(5)]);
});

test('it looks once a frame, and draws only when it is on something else', () => {
    const { log, frame, send, move } = view();
    for (let k = 0; k < 50; k++) send('pointermove', k / 10);
    assert.equal(frame(), 1);
    assert.deepEqual([log.looks, log.times, log.lit], [1, 1, things(0)]);
    for (let k = 0; k < 9; k++) move(k);
    assert.deepEqual([log.looks, log.times], [10, 1]);
    move(12);
    assert.deepEqual([log.times, log.lit], [2, things(1)]);
    move(-5);
    assert.deepEqual([log.times, log.lit], [3, null]);
    move(-9);
    assert.equal(log.times, 3);
});

test('looking that takes long leaves the page as long for itself', async () => {
    const { log, frame, send, move } = view({ aim: (event, spend) => { spend(30); return things(1); } });
    move(1);
    assert.equal(log.looks, 1);
    send('pointermove', 2);
    assert.equal(frame(), 0);
    await wait(60);
    assert.equal(frame(), 1);
    assert.equal(log.looks, 2);
});

test('nothing is lit in a drag, or once the pointer is gone', () => {
    const { log, move, send, frame } = view();
    move(5);
    send('pointerdown', 5);
    // Not a drag yet.
    move(8);
    assert.equal(log.lit, things(0));
    send('pointermove', 30);
    assert.equal(log.lit, null);
    move(60);
    assert.equal(log.lit, null);
    send('pointerup', 60);
    assert.deepEqual(log.took, []);
    frame();
    assert.equal(log.lit, things(6));
    send('pointerleave');
    assert.equal(log.lit, null);
    frame();
    assert.equal(log.lit, null);
});

test('nothing is lit while the view turns or zooms, until it is still', async () => {
    const { log, move, pointer, frame } = view();
    move(5);
    for (let k = 0; k < 3; k++) {
        pointer.drawing(true);
        assert.equal(log.lit, null);
        move(5);
        assert.equal(log.lit, null);
        await wait(40);
    }
    await wait(200);
    frame();
    assert.equal(log.lit, things(0));
});

test('when something else is drawn, it looks again at what is under the pointer', () => {
    let now = things(1);
    const { log, move, pointer, frame } = view({ aim: () => now });
    move(5);
    now = things(2);
    pointer.drawing(false);
    assert.equal(log.lit, things(1));
    frame();
    assert.equal(log.lit, things(2));
});

test('a finger lights nothing, and still taps', () => {
    const { log, move, send, frame } = view();
    const finger = { pointerType: 'touch' };
    // Also where a mouse was before.
    move(5);
    send('pointerdown', 25, 0, finger);
    assert.equal(log.lit, null);
    move(26, 0, finger);
    send('pointerup', 26, 0, finger);
    frame();
    assert.equal(log.lit, null);
    assert.deepEqual(log.took, [things(2)]);
});

test('what something else would take is neither lit nor clicked', () => {
    let arrows = true;
    const { log, move, send } = view({ busy: () => arrows, taken: () => arrows });
    move(5);
    send('pointerdown', 5);
    send('pointerup', 5);
    assert.deepEqual([log.lit, log.took], [null, []]);
    arrows = false;
    move(6);
    assert.equal(log.lit, things(0));
});

test('a row in the list lights what it stands for', () => {
    const { log, pointer, frame, move } = view();
    pointer.over(() => things(7));
    frame();
    assert.equal(log.lit, things(7));
    // The view may turn meanwhile.
    pointer.drawing(true);
    frame();
    assert.equal(log.lit, things(7));
    pointer.over(null);
    frame();
    assert.equal(log.lit, null);
    move(5);
    assert.equal(log.lit, things(0));
});

test("a face's rim is its outline, without the sides its triangles share", () => {
    const { triangles } = box([0, 0, 0], [4, 1, 3]);
    const length = (flat) => { let sum = 0; for (let k = 0; k < flat.length; k += 6) sum += Math.hypot(flat[k] - flat[k + 3], flat[k + 1] - flat[k + 4], flat[k + 2] - flat[k + 5]); return sum; };
    // The first side is 3 by 1, and a whole box has no end.
    assert.equal(length(rimOf(triangles.slice(0, 18))), 8);
    assert.deepEqual(rimOf(triangles), []);
});

test('bodies light up with their own corners, and one that is hidden as an outline', () => {
    const scene = new THREE.Scene();
    const body = { ...box([0, 0, 0], [4, 1, 3]), edges: new Float32Array([0, 0, 0, 4, 0, 0]), edgeStarts: [0] };
    const object = bodyObject(body, 'Box', (material) => material);
    const [mesh] = object.children;
    const before = mesh.geometry.attributes.position;
    const glow = litUp(scene, (material) => material);
    const [group] = scene.children;
    const where = (one) => one.matrixWorld;
    glow.show({ meshes: [mesh], hidden: false }, where);
    assert.equal(group.children.length, 3);
    assert.equal(group.children[0].geometry.attributes.position, before);
    glow.show({ meshes: [mesh], hidden: true }, where);
    assert.deepEqual(group.children.map(({ isLineSegments2 }) => Boolean(isLineSegments2)), [true, true]);
    glow.show(null, where);
    assert.equal(group.children.length, 0);
    assert.equal(mesh.geometry.attributes.position, before);
});

test('what is measured has the shapes that were lit, in its own colour', () => {
    const scene = new THREE.Scene();
    const paint = (material, name) => { material.userData.theme = name; return material; };
    const [glow, measured] = [litUp(scene, paint), litUp(scene, paint, { picked: true })];
    const [lit, kept] = scene.children;
    const a = new THREE.Vector3(0, 0, 0);
    const b = new THREE.Vector3(1, 0, 0);
    const face = { type: 'Plane', triangles: [new THREE.Triangle(a, b, new THREE.Vector3(0, 1, 0))], segments: [[a, b]] };
    const edge = { type: 'Line', segments: [[a, b]] };
    const point = { type: 'Point', point: a, segments: [[a, a]] };
    const where = (one) => one.matrixWorld;
    const shapes = (group) => group.children.map(({ type, material: { linewidth, size, depthTest } }) => [type, linewidth, size, depthTest]);
    const colours = (group) => [...new Set(group.children.map(({ material }) => material.userData.theme))].sort();
    for (const pick of [face, edge, point]) {
        glow.show(pick, where);
        measured.show([pick], where);
        assert.deepEqual(shapes(kept), shapes(lit));
        assert.deepEqual([colours(lit), colours(kept)], [['lit', 'litRim'], ['litRim', 'measured']]);
    }
    // An edge looks as a face's outline does.
    glow.show(face, where);
    const outline = shapes(lit).slice(1);
    glow.show(edge, where);
    assert.deepEqual(shapes(lit), outline);
    measured.show([face, point], where);
    assert.equal(kept.children.length, 5);
    measured.show([], where);
    assert.equal(kept.children.length, 0);
    // A section cuts both away, and lets them be again.
    const plane = new THREE.Plane();
    const renderer = { getSize() {} };
    measured.show([face], where);
    measured.place(renderer, scene, plane);
    assert.deepEqual(kept.children[0].material.clippingPlanes, [plane]);
    measured.place(renderer, scene);
    assert.deepEqual(kept.children[0].material.clippingPlanes, []);
});
