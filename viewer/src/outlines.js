import * as THREE from 'three';
import { placeOf } from './surfaces.js';

// Where a round face curves out of sight, for the wireframe: the two lines down
// the sides of a cylinder, which has no edges there. They are other ones from
// every side, so each side that two triangles of a round face meet at is there
// to be drawn, and the graphics card keeps those with one triangle that faces
// the eye and one that doesn't.

// Triangles that meet flatter than this are on a flat face.
const FLAT = 1 - 2e-6;
// How many of a design's triangles are gone through, which takes a while and some
// 100 bytes each where they are round. Those of the biggest bodies are left out.
const MOST = 1_500_000;
// How long the page is held up at first, and for each bit after that, in
// milliseconds.
const FIRST = 100;
const BIT = 12;

// The sides where the triangles `corners` of a body meet on a round face, but for
// those that one of its `edges` is on: { position, other, one, two }. Each has its
// two ends, for each end where the other is, and the ways that both triangles face.
export function roundSides(corners, normals, edges = null) {
    const ids = new Map();
    const idOf = (list, k) => {
        const place = placeOf(list, k);
        let id = ids.get(place);
        if (id === undefined) { id = ids.size; ids.set(place, id); }
        return id;
    };
    const most = corners.length / 3 + (edges?.length || 0) / 3 + 1;
    const sideOf = (a, b) => Math.min(a, b) * most + Math.max(a, b);
    // What was at a side: the corner that it starts at, or that it is done with.
    const sides = new Map();
    const DONE = -1;
    for (let k = 0; edges && k + 5 < edges.length; k += 6) sides.set(sideOf(idOf(edges, k), idOf(edges, k + 3)), DONE);

    // Outwards, as the body's own normals are, whichever way the corners go round.
    const ways = new Float32Array(corners.length / 3);
    for (let k = 0; k < corners.length; k += 9) {
        const [ax, ay, az] = [corners[k + 3] - corners[k], corners[k + 4] - corners[k + 1], corners[k + 5] - corners[k + 2]];
        const [bx, by, bz] = [corners[k + 6] - corners[k], corners[k + 7] - corners[k + 1], corners[k + 8] - corners[k + 2]];
        const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const size = (Math.hypot(x, y, z) || 1) * (normals && x * normals[k] + y * normals[k + 1] + z * normals[k + 2] < 0 ? -1 : 1);
        ways[k / 3] = x / size;
        ways[k / 3 + 1] = y / size;
        ways[k / 3 + 2] = z / size;
    }
    const found = [];
    for (let k = 0; k < corners.length; k += 9) {
        const three = [idOf(corners, k), idOf(corners, k + 3), idOf(corners, k + 6)];
        for (let side = 0; side < 3; side++) {
            const [a, b] = [three[side], three[(side + 1) % 3]];
            if (a === b) continue;
            const key = sideOf(a, b);
            const first = sides.get(key);
            if (first === undefined) { sides.set(key, k + side * 3); continue; }
            if (first === DONE) continue;
            sides.set(key, DONE);
            const [m, n] = [Math.floor(first / 9) * 3, k / 3];
            if (ways[m] * ways[n] + ways[m + 1] * ways[n + 1] + ways[m + 2] * ways[n + 2] < FLAT) found.push(k + side * 3, k + ((side + 1) % 3) * 3, m, n);
        }
    }

    const count = found.length / 2;
    const [position, other] = [new Float32Array(count * 3), new Float32Array(count * 3)];
    // (Four numbers each, as graphics cards want them in fours of bytes.)
    const [one, two] = [new Int16Array(count * 4), new Int16Array(count * 4)];
    for (let n = 0; n < count; n++) {
        const at = (n >> 1) * 4;
        const [here, there] = n % 2 ? [found[at + 1], found[at]] : [found[at], found[at + 1]];
        for (let axis = 0; axis < 3; axis++) {
            position[n * 3 + axis] = corners[here + axis];
            other[n * 3 + axis] = corners[there + axis];
            one[n * 4 + axis] = Math.round(ways[found[at + 2] + axis] * 32767);
            two[n * 4 + axis] = Math.round(ways[found[at + 3] + axis] * 32767);
        }
    }
    return { position, other, one, two };
}

// By the corners they are of, which copies of a body share.
const made = new WeakMap();
function sidesOf(mesh) {
    const { position, normal } = mesh.geometry.attributes;
    if (!made.has(position.array)) {
        const edges = mesh.parent?.children.find((one) => one.isLineSegments)?.geometry.attributes.position.array;
        const found = roundSides(position.array, normal?.array, edges);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(found.position, 3));
        geometry.setAttribute('other', new THREE.BufferAttribute(found.other, 3));
        geometry.setAttribute('one', new THREE.BufferAttribute(found.one, 4, true));
        geometry.setAttribute('two', new THREE.BufferAttribute(found.two, 4, true));
        made.set(position.array, geometry);
    }
    return made.get(position.array);
}

// Draws them on meshes of bodyObject's. `paint` is themeOf's, and `redraw()` is
// called as more of them are ready.
export function outlines({ paint, redraw, now = () => performance.now() }) {
    const material = paint(new THREE.LineBasicMaterial(), 'wire');
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 other;\nattribute vec4 one;\nattribute vec4 two;')
            // (Gone by from the middle, so that both ends are kept or neither.)
            .replace('#include <project_vertex>', `#include <project_vertex>
                vec3 eye = isOrthographic ? vec3(0.0, 0.0, 1.0) : -(modelViewMatrix * vec4((position + other) * 0.5, 1.0)).xyz;
                if (dot(normalMatrix * one.xyz, eye) * dot(normalMatrix * two.xyz, eye) > 0.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`);
    };
    material.customProgramCacheKey = () => 'cad-outline';
    // Each mesh's lines, and the corners that they were made for.
    const lines = new Map();
    let waiting = [];
    let timer = null;

    function work(long) {
        const until = now() + long;
        for (let any = false; waiting.length && (!any || now() < until); any = true) {
            const mesh = waiting.shift();
            const own = lines.get(mesh);
            if (!own) continue;
            own.line.geometry = sidesOf(mesh);
            own.line.visible = true;
        }
    }
    function later() {
        timer = setTimeout(() => {
            timer = null;
            work(BIT);
            redraw();
            if (waiting.length) later();
        });
    }
    return {
        material,
        // For each frame: has these meshes show theirs, or none where it is null.
        show(meshes) {
            if (!meshes) {
                if (!material.visible) return;
                material.visible = false;
                waiting = [];
                for (const own of lines.values()) if (!own.line.visible) own.corners = null;
                return;
            }
            material.visible = true;
            // (Some are there only for a step of the timeline.)
            if (lines.size > meshes.length) {
                const here = new Set(meshes);
                for (const [mesh, { line }] of lines) if (!here.has(mesh)) { line.removeFromParent(); lines.delete(mesh); }
            }
            const fresh = [];
            for (const mesh of meshes) {
                const corners = mesh.geometry.attributes.position.array;
                if (lines.get(mesh)?.corners === corners) continue;
                if (!lines.has(mesh)) {
                    const line = new THREE.LineSegments(new THREE.BufferGeometry(), material);
                    line.visible = false;
                    mesh.add(line);
                    lines.set(mesh, { line });
                }
                lines.get(mesh).corners = corners;
                fresh.push(mesh);
            }
            if (!fresh.length) return;
            const size = (mesh) => mesh.geometry.attributes.position.count / 3;
            waiting = [...new Set([...waiting, ...fresh])].sort((a, b) => size(a) - size(b));
            // (Copies share theirs.)
            const counted = new Set();
            let sum = 0;
            waiting = waiting.filter((mesh) => {
                const { array } = mesh.geometry.attributes.position;
                if (!counted.has(array)) { counted.add(array); sum += size(mesh); }
                return sum <= MOST;
            });
            if (timer !== null) return;
            work(FIRST);
            if (waiting.length) later();
        },
        stop() {
            clearTimeout(timer);
            waiting = [];
            for (const { line } of lines.values()) { line.removeFromParent(); line.geometry.dispose(); }
            lines.clear();
            material.dispose();
        },
    };
}
