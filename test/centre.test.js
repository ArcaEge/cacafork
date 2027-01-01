// What a drag turns a 3D view about: what is under the pointer, or the middle
// of what is shown, with nothing moving on screen as it is chosen.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { centreOf } from '../viewer/src/centre.js';
import { bodyObject } from '../viewer/src/objects.js';
import { leanOf, move } from '../viewer/src/spacemouse/view.js';
import { turner } from '../viewer/src/turn.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const same = (a, b, by = 1e-6) => assert.ok(a.distanceTo(b) < by, `${a.toArray()} is not ${b.toArray()}`);
const [WIDE, HIGH] = [600, 400];

// A box of triangles, as unc gives a body.
function box([wide, high, deep], at = [0, 0, 0]) {
    const geometry = new THREE.BoxGeometry(wide, high, deep).translate(...at).toNonIndexed();
    return { triangles: geometry.attributes.position.array, normals: geometry.attributes.normal.array, edges: null, faceStarts: [0], edgeStarts: [0] };
}
function pageOf() {
    let [now, frames] = [0, []];
    return Object.assign(new EventTarget(), {
        performance: { now: () => now },
        requestAnimationFrame: (step) => frames.push(step),
        draw(count) { for (let k = 0; k < count; k++) { now += 16; const due = frames; frames = []; due.forEach((step) => step(now)); } },
    });
}
// A view of `bodies`, looked at from the front and `tilt` above it.
function setUp(bodies, { perspective = false, glide = 0, tilt = 0.4, zoom = 1, aimed = [0, 0, 0] } = {}) {
    const camera = perspective ? new THREE.PerspectiveCamera(40, WIDE / HIGH, 0.1, 1000) : new THREE.OrthographicCamera(-15, 15, 10, -10, 0.1, 1000);
    const target = new THREE.Vector3(...aimed);
    const away = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt)).multiplyScalar(30 / (perspective ? zoom : 1));
    camera.position.copy(target).add(away);
    camera.lookAt(target);
    if (!perspective) camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const model = new THREE.Group();
    for (const body of bodies) model.add(bodyObject(body, 'Box', (material) => material));
    model.updateMatrixWorld(true);
    const page = pageOf();
    const canvas = Object.assign(new EventTarget(), {
        style: {}, clientHeight: HIGH, clientWidth: WIDE, getRootNode: () => new EventTarget(), setPointerCapture() {}, releasePointerCapture() {},
        // Not in the corner of the page.
        getBoundingClientRect: () => ({ left: 50, top: 30, width: WIDE, height: HIGH }),
    });
    const controls = new OrbitControls(camera, canvas);
    // (It has looked at its own target already.)
    controls.target.copy(target);
    controls.update();
    camera.updateMatrixWorld();
    const caster = new THREE.Raycaster();
    const view = {
        camera, target: controls.target, up: new THREE.Vector3(0, 1, 0), about: null, looked: 0, turns: 0,
        begin() { turning.stop(); },
        redraw() {},
        centre: (at) => view.about = centreOf({ camera, box: () => new THREE.Box3().setFromObject(model), hit(ray) {
            view.looked++;
            caster.ray.copy(ray);
            return caster.intersectObject(model, true)[0]?.point;
        } }, at),
        turned(change) { view.turns++; change(); },
    };
    const turning = turner(view, { glide, page });
    turning.listen(canvas, controls);
    const say = (type, [x, y], more) => canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, pageX: x, pageY: y, altKey: false, ...more,
    }));
    return {
        view, camera, controls, turning, page, say, model,
        // Where a point of the design is on the page, and far off.
        seen(point) {
            const { x, y } = new THREE.Vector3(...point).project(camera);
            return new THREE.Vector2(50 + ((x + 1) / 2) * WIDE, 30 + ((1 - y) / 2) * HIGH);
        },
        drag([x, y], [dx, dy], more, steps = 8) {
            say('pointerdown', [x, y], more);
            for (let k = 1; k <= steps; k++) say('pointermove', [x + (dx * k) / steps, y + (dy * k) / steps], more);
        },
        drop(more) { say('pointerup', [0, 0], more); },
    };
}
const KINDS = [['orthographic', false], ['perspective', true]];

for (const [name, perspective] of KINDS) {
    test(`turns about what is under the pointer, which stays there (${name})`, () => {
        const corner = [4, 2, 3];
        for (const more of [{}, { altKey: true }, { pointerType: 'touch' }]) {
            const it = setUp([box([8, 4, 6])], { perspective });
            // A hair inside the corner, so that it is on the box.
            const point = [corner[0] - 0.05, corner[1] - 0.05, corner[2]];
            const start = it.seen(point);
            const middle = it.seen([0, 0, 0]);
            it.drag(start.toArray(), [140, 60], more);
            same(it.view.about, new THREE.Vector3(...point), 1e-3);
            same(it.seen(point), start, 1e-2);
            assert.ok(it.seen([0, 0, 0]).distanceTo(middle) > 20);
            it.drop(more);
            // And nothing jumps in the next frame, as OrbitControls goes by the target.
            it.controls.update();
            same(it.seen(point), start, 1e-2);
        }
    });

    test(`past the design it turns about the middle of it (${name})`, () => {
        // Panned to one side, and two bodies that aren't alike.
        const it = setUp([box([8, 4, 6]), box([1, 1, 1], [7.5, 0, 0])], { perspective, aimed: [1, 1, 0] });
        const middle = new THREE.Vector3(2, 0, 0);
        const start = it.seen(middle.toArray());
        it.drag([60, 40], [-90, 200]);
        same(it.view.about, middle);
        same(it.seen(middle.toArray()), start, 1e-4);
    });

    test(`up close and past the design, it turns about what is seen (${name})`, () => {
        // A long bar, looked at where it ends.
        const it = setUp([box([200, 1, 1])], { perspective, zoom: 8, aimed: [100, 0, 0.5] });
        const gap = it.seen([101.5, 0, 0.5]).toArray();
        it.drag(gap, [100, 30]);
        assert.ok(it.view.about.x > 97 && it.view.about.x <= 100, String(it.view.about.x));
        const { x, y } = it.seen([99, 0, 0.5]);
        assert.ok(x > 50 && x < 650 && y > 30 && y < 430, `${x}, ${y}`);
    });

    test(`nothing moves as the centre is chosen (${name})`, () => {
        const it = setUp([box([8, 4, 6])], { perspective });
        const points = [[4, 2, 3], [-4, -2, 3], [4, -2, -3], [0, 0, 0]];
        const before = points.map(it.seen);
        const [from, to] = [it.seen([3, 1, 3]).toArray(), [0.001, 0]];
        it.drag(from, to, {}, 1);
        points.forEach((point, k) => same(it.seen(point), before[k], 0.01));
        // The target is as far off as what it turns about, so panning keeps it under the pointer.
        const ahead = it.camera.getWorldDirection(new THREE.Vector3());
        near(it.view.target.clone().sub(new THREE.Vector3(3, 1, 3)).dot(ahead), 0, 1e-3);
        near(new THREE.Vector3().subVectors(it.view.target, it.camera.position).cross(ahead).length(), 0, 1e-6);
    });

    test(`each drag chooses anew, and a tilt is taken out about the same point (${name})`, () => {
        const it = setUp([box([8, 4, 6])], { perspective });
        it.drag(it.seen([3, 1, 3]).toArray(), [30, 20], { altKey: true });
        it.drag(it.seen([3, 1, 3]).toArray(), [-20, 40], { altKey: true });
        it.drop();
        assert.ok(Math.abs(leanOf(it.view)) > 0.02);
        const second = it.seen([-3, 1, 3]);
        it.drag(second.toArray(), [6, 0]);
        same(it.view.about, new THREE.Vector3(-3, 1, 3), 1e-3);
        it.drop();
        it.page.draw(40);
        near(leanOf(it.view), 0);
        same(it.seen([-3, 1, 3]), second, 0.05);
    });

    test(`the view cube turns it about its middle, wherever that is (${name})`, () => {
        const it = setUp([box([8, 4, 6])], { perspective });
        it.drag(it.seen([3.9, 1.9, 3]).toArray(), [200, 0]);
        it.drop();
        const was = it.seen([0, 0, 0]);
        const drag = it.turning.grab();
        drag(40, 20, 0.012, false);
        same(it.view.about, new THREE.Vector3());
        same(it.seen([0, 0, 0]), was, 1e-4);
        it.turning.lookFrom(new THREE.Vector3(1, 0, 0));
        it.page.draw(80);
        same(it.seen([0, 0, 0]), was, 1e-4);
        near(it.camera.getWorldDirection(new THREE.Vector3()).x, -1);
    });

    test(`a SpaceMouse goes on from there with no jump (${name})`, () => {
        const it = setUp([box([8, 4, 6])], { perspective });
        it.drag(it.seen([3, 1, 3]).toArray(), [120, 40]);
        it.drop();
        const before = it.seen([0, 0, 0]);
        move(it.view, [0, 0, 0, 0, 1e-5, 0], 1);
        same(it.seen([0, 0, 0]), before, 0.01);
        // About the middle of the view.
        const middle = it.seen(it.view.target.toArray());
        move(it.view, [0, 0, 0, 0.5, 0.5, 0.1], 1);
        same(it.seen(it.view.target.toArray()), middle, 1e-6);
        same(middle, new THREE.Vector2(350, 230), 1e-6);
    });
}

test('a view that glides comes to rest about the same point', () => {
    const it = setUp([box([8, 4, 6])], { perspective: true, glide: 80 });
    const start = it.seen([3, 1, 3]);
    it.drag(start.toArray(), [150, 40]);
    it.drop();
    it.page.draw(100);
    same(it.seen([3, 1, 3]), start, 0.01);
});

test('one press of the button looks once, and a click not at all', () => {
    const it = setUp([box([8, 4, 6])]);
    const at = it.seen([3, 1, 3]).toArray();
    it.say('pointerdown', at);
    it.say('pointerup', at);
    assert.equal(it.view.looked, 0);
    it.drag(at, [100, 100], {}, 50);
    assert.equal(it.view.looked, 1);
    assert.ok(it.view.turns > 50);
});

test('the view is stopped and fitted in the middle of a drag', () => {
    const it = setUp([box([8, 4, 6])]);
    it.drag(it.seen([3, 1, 3]).toArray(), [60, 0]);
    it.turning.stop();
    it.view.target.set(0, 0, 0);
    it.say('pointermove', [500, 300]);
    same(it.view.target, new THREE.Vector3());
});

test('with nothing to go by it turns about the target, as before', () => {
    const empty = setUp([]);
    empty.drag([300, 200], [50, 50]);
    same(empty.view.target, new THREE.Vector3());
    // Lines alone: what is straight ahead, as far off as they are.
    const { camera } = setUp([], { zoom: 50, aimed: [3, 0, 0] });
    const lines = new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 0, 10));
    const centre = centreOf({ camera, hit: () => null, box: () => lines }, new THREE.Vector2());
    const middle = centre.clone().project(camera);
    near(middle.x, 0);
    near(middle.y, 0);
});

test('what is behind an orthographic camera, and drawn, can be turned about', () => {
    const it = setUp([box([8, 4, 6])], { tilt: 0 });
    it.camera.position.z = -1;
    it.controls.target.z = -2;
    const hits = it.view.centre(new THREE.Vector2(0, 0));
    near(hits.z, 3);
});

test('a step of the wheel zooms further than two fingers do', () => {
    const it = setUp([box([8, 4, 6])]);
    const zoomed = (more) => {
        const was = it.camera.zoom;
        // (Twice, as Node doesn't call what captures first.)
        for (let k = 0; k < 2; k++) it.say('wheel', [300, 200], { deltaY: -100, deltaMode: 0, deltaX: 0, ...more });
        return it.camera.zoom / was;
    };
    zoomed();
    near(zoomed(), 0.95 ** -3, 1e-9);
    assert.equal(it.controls.zoomSpeed, 1.5);
    it.say('wheel', [300, 200], { deltaY: 100, deltaMode: 0, ctrlKey: true });
    assert.equal(it.controls.zoomSpeed, 1);
    zoomed();
    it.say('pointerdown', [300, 200], { pointerType: 'touch' });
    assert.equal(it.controls.zoomSpeed, 1);
});
