import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { SOLID } from './shade.js';

// The face a section leaves on each body: filled in the body's colour, hatched,
// and outlined where it meets the outside. It is worked out from where the
// body's triangles cross the plane.
//
// A body that isn't quite closed can leave gaps in its face. Through those one
// sees the body's inside, so insides are painted as the face in front of them.

const SHARED = /* glsl */`
uniform vec3 uAcross;
uniform vec3 uAlong;
uniform vec2 uHatch;
uniform vec2 uLay;
// The colour of the face at a place on it. The lines are the same width at any
// size, dark on a light body and light on a dark one.
vec3 hatched(vec3 body, vec3 place) {
    vec3 own = linearToOutputTexel(vec4(body, 1.0)).rgb;
    vec3 fill = own * 0.85 + 0.1;
    vec3 ink = dot(fill, vec3(0.299, 0.587, 0.114)) > 0.33 ? fill * 0.35 : fill + 0.28;
    float at = dot(place, uAcross * cos(uLay.x) + uAlong * sin(uLay.x)) / (uHatch.x * uLay.y);
    float away = abs(fract(at) - 0.5) / max(length(vec2(dFdx(at), dFdy(at))), 1e-6);
    return mix(ink, fill, clamp(away - uHatch.y * 0.5 + 0.5, 0.0, 1.0));
}`;

const INSIDE = /* glsl */`
uniform vec4 uCut;
uniform float uFill;
varying vec3 vCutAt;`;
// The point of the cut in front of the inside that this pixel shows.
const PAINT = /* glsl */`
mat4 cutWorld = inverse(viewMatrix);
vec3 cutHere = (cutWorld * vec4(vCutAt, 1.0)).xyz;
vec3 cutSight = isOrthographic ? -cutWorld[2].xyz : normalize(cutHere - cameraPosition);
float cutSteep = dot(uCut.xyz, cutSight);
vec3 cutFill = hatched(diffuseColor.rgb, cutHere - cutSight * (dot(uCut.xyz, cutHere) + uCut.w) / (abs(cutSteep) < 1e-5 ? 1e-5 : cutSteep));
if (!gl_FrontFacing && uFill > 0.5) gl_FragColor = vec4(cutFill, 1.0);`;

// How each body's lines lie, so that two that touch are told apart: their
// angle, and how far apart they are.
const LAYS = [[0.25, 1], [0.75, 1], [0.25, 0.65], [0.75, 0.65], [0.25, 1.5], [0.75, 1.5]].map(([turn, apart]) => new THREE.Vector2(turn * Math.PI, apart));

// Where parts overlap, like a pin through a gear with no hole in it, their faces
// are in one place, and which one shows would change from pixel to pixel. The
// smaller is in front. Given each face's { area, box }, its box as [left, low,
// right, high], this gives how many steps each is behind those.
export function stepsBehind(faces) {
    const order = faces.map((_, k) => k).sort((a, b) => faces[a].area - faces[b].area || a - b);
    const steps = new Array(faces.length).fill(0);
    order.forEach((k, n) => {
        const [left, low, right, high] = faces[k].box;
        for (let before = 0; before < n; before++) {
            const { box } = faces[order[before]];
            if (steps[order[before]] >= steps[k] && box[0] < right && box[2] > left && box[1] < high && box[3] > low) steps[k] = steps[order[before]] + 1;
        }
    });
    return steps;
}
// One step, in the least differences in depth that the graphics card tells apart,
// and the most of them, so that none ends up behind something else.
const STEP = 4;
const MOST_STEPS = 50;

export function cutFace(three, paint) {
    const uniforms = {
        uCut: { value: new THREE.Vector4() }, uAcross: { value: new THREE.Vector3() }, uAlong: { value: new THREE.Vector3() },
        // How far apart the lines are, and how wide in pixels.
        uHatch: { value: new THREE.Vector2(1, 1) }, uFill: { value: 0 },
    };
    const outline = new LineSegments2(new LineSegmentsGeometry(), paint(new LineMaterial({ linewidth: 2 }), 'cut'));
    outline.frustumCulled = false;
    outline.visible = false;
    const faces = new THREE.Group();
    three.add(outline, faces);
    let drawn = '';
    const layOf = (nth) => LAYS[Math.max(0, nth) % LAYS.length];

    function clearFaces() {
        for (const face of faces.children) { face.geometry.dispose(); face.material.dispose(); }
        faces.clear();
    }
    function faceOf(mesh, nth, positions, behind) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const tint = mesh.geometry.attributes.color;
        const face = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
            side: THREE.DoubleSide, toneMapped: false,
            polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 + STEP * Math.min(behind, MOST_STEPS),
            uniforms: {
                ...uniforms, uLay: { value: layOf(nth) },
                // A body with a colour for each of its faces is cut in its first.
                uBody: { value: tint ? new THREE.Color().fromBufferAttribute(tint, 0) : mesh.material.color },
            },
            vertexShader: 'varying vec3 at;\nvoid main() { at = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0); }',
            fragmentShader: `${SHARED}\nuniform vec3 uBody;\nvarying vec3 at;\nvoid main() { gl_FragColor = vec4(hatched(uBody, at), 1.0); }`,
        }));
        face.frustumCulled = false;
        face.layers.enable(SOLID);
        return face;
    }

    return {
        // Has `shader`, being compiled for the body that is `nth`, paint its
        // insides while a cut is `on`.
        patch(shader, on, nth) {
            // (Given either way: three.js keeps one set of these for a
            // material, whichever of its programs is in use.)
            Object.assign(shader.uniforms, uniforms, { uLay: { value: layOf(nth) } });
            if (!on) return;
            shader.vertexShader = shader.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec3 vCutAt;')
                .replace('#include <project_vertex>', '#include <project_vertex>\nvCutAt = mvPosition.xyz;');
            shader.fragmentShader = shader.fragmentShader
                .replace('void main() {', `${SHARED}\n${INSIDE}\nvoid main() {`)
                .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${PAINT}`);
        },
        // For each frame: the cut, in the world's coordinates, how much of the
        // world the view is high, the bodies being cut, each with which one it
        // is, and whether only their faces are to show.
        place(plane, height, renderer, meshes, seeThrough) {
            const { normal, constant } = plane;
            uniforms.uCut.value.set(normal.x, normal.y, normal.z, constant);
            uniforms.uFill.value = seeThrough ? 0 : 1;
            const across = uniforms.uAcross.value;
            const along = uniforms.uAlong.value;
            across.crossVectors(Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), normal).normalize();
            along.crossVectors(normal, across);
            uniforms.uHatch.value.set(2 ** Math.round(Math.log2(height / 45)), 1.2 * renderer.getPixelRatio());
            renderer.getSize(outline.material.resolution);
            // A hair behind the cut, so that it isn't cut away itself.
            faces.position.copy(normal).multiplyScalar(height * 2e-4);
            // The rest is worked out again only when something has moved or is drawn
            // rounder.
            const now = [normal.toArray(), constant, ...meshes.map(([mesh]) => `${mesh.id} ${mesh.geometry.attributes.position.count} ${mesh.matrixWorld.elements}`)].join();
            if (now === drawn) return;
            drawn = now;
            clearFaces();
            const every = [];
            const found = [];
            const base = normal.clone().multiplyScalar(-constant);
            for (const [mesh, nth] of meshes) {
                const points = crossings(mesh, plane);
                if (!points.length) continue;
                for (const value of points) every.push(value);
                const flat = new Float64Array(points.length / 3 * 2);
                for (let k = 0, n = 0; k < points.length; k += 3) {
                    const [x, y, z] = [points[k] - base.x, points[k + 1] - base.y, points[k + 2] - base.z];
                    flat[n++] = x * across.x + y * across.y + z * across.z;
                    flat[n++] = x * along.x + y * along.y + z * along.z;
                }
                const corners = filled(flat);
                const positions = new Float32Array(corners.length / 2 * 3);
                const box = [Infinity, Infinity, -Infinity, -Infinity];
                let area = 0;
                for (let k = 0; k < corners.length; k += 6) {
                    const [ax, ay, bx, by, cx, cy] = corners.slice(k, k + 6);
                    area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
                    box[0] = Math.min(box[0], ax, bx, cx);
                    box[1] = Math.min(box[1], ay, by, cy);
                    box[2] = Math.max(box[2], ax, bx, cx);
                    box[3] = Math.max(box[3], ay, by, cy);
                }
                for (let k = 0, n = 0; k < corners.length; k += 2) {
                    positions[n++] = base.x + across.x * corners[k] + along.x * corners[k + 1];
                    positions[n++] = base.y + across.y * corners[k] + along.y * corners[k + 1];
                    positions[n++] = base.z + across.z * corners[k] + along.z * corners[k + 1];
                }
                found.push({ mesh, nth, positions, area, box });
            }
            const behind = stepsBehind(found);
            found.forEach(({ mesh, nth, positions }, k) => faces.add(faceOf(mesh, nth, positions, behind[k])));
            outline.visible = every.length > 0;
            if (!every.length) return;
            outline.geometry.dispose();
            outline.geometry = new LineSegmentsGeometry().setPositions(every);
        },
        clear() { outline.visible = false; clearFaces(); drawn = ''; },
        dispose() { clearFaces(); outline.geometry.dispose(); outline.material.dispose(); },
    };
}

// The triangles that fill what a set of lines closes in, holes left out. Both
// are flat lists of coordinates: x, y, x, y. The lines come in any order. A
// level sweeps up through them, and between every other pair of the lines it
// meets is inside.
export function filled(lines) {
    let size = 0;
    for (const value of lines) size = Math.max(size, Math.abs(value));
    const step = size * 1e-9 || 1;
    const sides = [];
    for (let k = 0; k < lines.length; k += 4) {
        const up = lines[k + 1] <= lines[k + 3];
        const [x0, y0, x1, y1] = up ? [lines[k], lines[k + 1], lines[k + 2], lines[k + 3]] : [lines[k + 2], lines[k + 3], lines[k], lines[k + 1]];
        // Ends that meet are at the same level to within rounding.
        const [low, high] = [Math.round(y0 / step) * step, Math.round(y1 / step) * step];
        if (low < high) sides.push({ x: x0, low, high, lean: (x1 - x0) / (high - low), at: 0, id: sides.length });
    }
    const levels = [...new Set(sides.flatMap((side) => [side.low, side.high]))].sort((a, b) => a - b);
    sides.sort((a, b) => a.low - b.low);
    const out = [];
    const on = (side, y) => side.x + (y - side.low) * side.lean;
    const close = ({ left, right, from }, to) => {
        const [a, b, c, d] = [on(left, from), on(right, from), on(left, to), on(right, to)];
        out.push(a, from, b, from, d, to, a, from, d, to, c, to);
    };
    let active = [];
    let open = new Map();
    let next = 0;
    for (let k = 0; k + 1 < levels.length; k++) {
        const low = levels[k];
        active = active.filter((side) => side.high > low);
        while (next < sides.length && sides[next].low <= low) active.push(sides[next++]);
        const middle = (low + levels[k + 1]) / 2;
        for (const side of active) side.at = on(side, middle);
        active.sort((a, b) => a.at - b.at);
        // A pair that is still side by side goes on; the others end here.
        const still = new Map();
        for (let n = 0; n + 1 < active.length; n += 2) {
            const [left, right] = [active[n], active[n + 1]];
            const pair = left.id * sides.length + right.id;
            still.set(pair, open.get(pair) || { left, right, from: low });
        }
        for (const [pair, piece] of open) if (!still.has(pair)) close(piece, low);
        open = still;
    }
    for (const piece of open.values()) close(piece, levels[levels.length - 1]);
    return out;
}

// Where a body's triangles cross the plane, as line segments in the world.
function crossings(mesh, plane) {
    const own = plane.clone().applyMatrix4(mesh.matrixWorld.clone().invert());
    const { x: nx, y: ny, z: nz } = own.normal;
    const { array } = mesh.geometry.attributes.position;
    const m = mesh.matrixWorld.elements;
    const out = [];
    const cross = (a, b, da, db) => {
        const t = da / (da - db);
        const x = array[a] + (array[b] - array[a]) * t;
        const y = array[a + 1] + (array[b + 1] - array[a + 1]) * t;
        const z = array[a + 2] + (array[b + 2] - array[a + 2]) * t;
        out.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
    };
    for (let k = 0; k < array.length; k += 9) {
        const a = nx * array[k] + ny * array[k + 1] + nz * array[k + 2] + own.constant;
        const b = nx * array[k + 3] + ny * array[k + 4] + nz * array[k + 5] + own.constant;
        const c = nx * array[k + 6] + ny * array[k + 7] + nz * array[k + 8] + own.constant;
        const [ab, bc, ca] = [a > 0 !== b > 0, b > 0 !== c > 0, c > 0 !== a > 0];
        if (!ab && !bc && !ca) continue;
        if (ab) cross(k, k + 3, a, b);
        if (bc) cross(k + 3, k + 6, b, c);
        if (ca) cross(k + 6, k, c, a);
    }
    return out;
}
