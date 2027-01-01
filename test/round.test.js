// Round faces drawn with more sides than a file gives them.

import assert from 'node:assert/strict';
import test from 'node:test';
import { ready } from '@arcaege/unc';
import { bodyObject } from '../viewer/src/objects.js';
import { rounding } from '../viewer/src/round.js';

await ready();

const paint = (material) => material;
// A pipe of 24 flat sides, 1 across and 1 long, in centimetres.
function pipe(more = {}) {
    const [triangles, normals, edges] = [[], [], []];
    const at = (k, z) => [Math.cos((k % 24) / 12 * Math.PI) / 2, Math.sin((k % 24) / 12 * Math.PI) / 2, z];
    for (let k = 0; k < 24; k++) {
        const [a, b, c, d] = [at(k, 0), at(k + 1, 0), at(k + 1, 1), at(k, 1)];
        for (const p of [a, b, c, a, c, d]) { triangles.push(...p); normals.push(p[0] * 2, p[1] * 2, 0); }
        edges.push(...a, ...b);
    }
    return { name: 'Pipe', triangles: Float32Array.from(triangles), normals: Float32Array.from(normals), edges: Float32Array.from(edges), faceStarts: [0], edgeStarts: [0], ...more };
}
const MOVED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
const meshOf = (object) => object.children[0];
const count = (object) => meshOf(object).geometry.attributes.position.count / 3;
const draw = (body) => bodyObject(body, 'Pipe', paint);
// Time that goes on by `step` each time it is asked.
const clock = (step) => { let at = 0; return () => (at += step); };
const queue = (more = {}) => rounding({ redraw() {}, done() {}, now: clock(0), ...more });

test('bodies are drawn rounder, with their edges, and the design is left as it was', () => {
    const body = pipe();
    const object = draw(body);
    queue().take([object]);
    assert.ok(count(object) > 48);
    const { position, normal } = meshOf(object).geometry.attributes;
    assert.equal(normal.count, position.count);
    for (let k = 0; k < position.count; k++) assert.ok(Math.abs(Math.hypot(position.getX(k), position.getY(k)) - 0.5) < 1e-6);
    assert.ok(object.children[1].geometry.attributes.position.count > 48);
    assert.equal(meshOf(object).userData.found[0].kind, 'cylinder');
    assert.equal(body.triangles.length, 48 * 9);
    // The same one drawn again (as at another step) isn't worked out again.
    const again = draw(body);
    queue({ rounded() { assert.fail('worked out twice'); } }).take([again]);
    assert.equal(count(again), count(object));
});

test('copies share the rounder mesh, each in its own colours', () => {
    const of = pipe({ colors: new Float32Array(48 * 9).fill(1) });
    const copy = (more) => ({ name: 'Pipe', faceStarts: [0], edgeStarts: [0], copy: { of, matrix: MOVED }, ...more });
    const own = new Float32Array(48 * 9).fill(0);
    const objects = [draw(of), draw(copy({ colors: own })), draw(copy({ colors: own })), draw(copy({}))];
    queue().take(objects);
    const [, two, three, four] = objects.map((object) => meshOf(object).geometry.attributes);
    assert.equal(two.position, three.position);
    assert.equal(two.position, four.position);
    assert.equal(two.color, three.color);
    assert.equal(two.color.count, two.position.count);
    assert.ok(two.color.array.every((v) => v === 0));
    assert.ok(meshOf(objects[0]).geometry.attributes.color.array.every((v) => v === 1));
    assert.equal(four.color, undefined);
});

test('what takes longer waits, what is seen first, and can be called off', async () => {
    const objects = Array.from({ length: 30 }, () => draw(pipe()));
    const shown = new Set(objects.slice(20));
    let finished;
    const all = new Promise((resolve) => { finished = resolve; });
    // Each time it is asked is 30 ms later: a few at once, then one at a time.
    const one = queue({ now: clock(30), done: finished });
    one.take(objects, (object) => shown.has(object));
    const first = objects.filter((object) => count(object) > 48);
    assert.ok(first.length > 0 && first.length < 10);
    assert.ok(first.every((object) => shown.has(object)));
    await all;
    assert.ok(objects.every((object) => count(object) > 48));

    const others = Array.from({ length: 30 }, () => draw(pipe()));
    const two = queue({ now: clock(30), done() { assert.fail('not called off'); } });
    two.take(others);
    two.stop();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    assert.ok(others.some((object) => count(object) === 48));
});

test('a design gets only so many triangles more, and an older unc none', () => {
    const objects = Array.from({ length: 30 }, () => draw(pipe()));
    queue({ room: 500 }).take(objects);
    const more = objects.reduce((sum, object) => sum + count(object) - 48, 0);
    assert.ok(more > 0 && more <= 500, String(more));
    const object = draw(pipe());
    rounding({ rounded: null }).take([object]);
    assert.equal(count(object), 48);
});

test('a big design has its freeform faces rounded less', () => {
    const asked = [];
    const rounded = (body, options) => { asked.push(options.freeform); return null; };
    queue({ rounded }).take([draw(pipe())]);
    const many = pipe({ triangles: new Float32Array(300_001 * 9), normals: new Float32Array(300_001 * 9).fill(1) });
    queue({ rounded }).take([draw(many)]);
    assert.deepEqual(asked, [undefined, 0.003]);
});
