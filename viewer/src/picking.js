import * as THREE from 'three';

// Finding what is under the pointer without going through all of a design,
// which can be millions of triangles and edges. Both are looked at in blocks:
// they come face by face and curve by curve, so what is next to each other in
// the list is mostly so in space, and a block that the line of sight doesn't
// go by is passed over whole.

const BLOCK = 64;

// The box around each block, by the attribute the corners are in, which copies
// of a body share: { count, boxes }, six numbers a block. `corners` is how many
// make one thing: three for a triangle, two for a piece of an edge.
const blocked = new WeakMap();
function blocksOf(attribute, corners) {
    if (blocked.has(attribute)) return blocked.get(attribute);
    const { array } = attribute;
    const every = BLOCK * corners * 3;
    const count = Math.ceil(array.length / every);
    const boxes = new Float32Array(count * 6);
    for (let block = 0; block < count; block++) {
        const at = block * 6;
        boxes.fill(Infinity, at, at + 3);
        boxes.fill(-Infinity, at + 3, at + 6);
        const end = Math.min(array.length, (block + 1) * every);
        for (let k = block * every; k + 2 < end; k += 3) {
            for (let axis = 0; axis < 3; axis++) {
                const value = array[k + axis];
                if (value < boxes[at + axis]) boxes[at + axis] = value;
                if (value > boxes[at + 3 + axis]) boxes[at + 3 + axis] = value;
            }
        }
    }
    const blocks = { count, boxes };
    blocked.set(attribute, blocks);
    return blocks;
}

// Whether the whole line that `ray` is on goes within `reach` of a box.
function passes(ray, boxes, at, reach) {
    let from = -Infinity;
    let to = Infinity;
    for (let axis = 0; axis < 3; axis++) {
        const start = ray.origin.getComponent(axis);
        const way = ray.direction.getComponent(axis);
        const low = boxes[at + axis] - reach;
        const high = boxes[at + 3 + axis] + reach;
        if (way === 0) {
            if (start < low || start > high) return false;
            continue;
        }
        const a = (low - start) / way;
        const b = (high - start) / way;
        from = Math.max(from, Math.min(a, b));
        to = Math.min(to, Math.max(a, b));
    }
    return from <= to;
}

const sphere = new THREE.Sphere();
const inverse = new THREE.Matrix4();
const local = new THREE.Ray();
const nearest = new THREE.Vector3();

// The line of sight in an object's own coordinates, or null where the object is
// further than `reach(sphere)` from it. (Its direction isn't made one long, as
// only where it goes matters here.)
function sightOf(ray, object, reach) {
    const { geometry, matrixWorld } = object;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    sphere.copy(geometry.boundingSphere).applyMatrix4(matrixWorld);
    // On either side of where the ray starts.
    const along = nearest.copy(sphere.center).sub(ray.origin).dot(ray.direction);
    nearest.copy(ray.direction).multiplyScalar(along).add(ray.origin);
    if (nearest.distanceTo(sphere.center) > sphere.radius + reach(sphere)) return null;
    return local.copy(ray).applyMatrix4(inverse.copy(matrixWorld).invert());
}
// Room for what rounding a corner to single precision takes off.
const rounding = (object) => object.geometry.boundingSphere.radius * 1e-5;
const none = () => 0;

// Stands in for a big mesh's own raycast(), with the same answers: three.js
// goes through the triangles it is told to draw, so it is told only those of
// the blocks that the ray goes through.
export function raycastBlocks(raycaster, hits) {
    const { geometry } = this;
    const { raycast } = THREE.Mesh.prototype;
    const { position } = geometry.attributes;
    if (position.count <= BLOCK * 3 * 4) { raycast.call(this, raycaster, hits); return; }
    const sight = sightOf(raycaster.ray, this, none);
    if (!sight) return;
    const { count, boxes } = blocksOf(position, 3);
    const room = rounding(this);
    const { start, count: drawn } = geometry.drawRange;
    // (Blocks next to each other are gone through together.)
    const runs = [];
    for (let block = 0; block < count; block++) {
        if (!passes(sight, boxes, block * 6, room)) continue;
        if (runs.length && runs[runs.length - 1][1] === block) runs[runs.length - 1][1]++;
        else runs.push([block, block + 1]);
    }
    try {
        for (const [from, to] of runs) {
            geometry.setDrawRange(from * BLOCK * 3, (to - from) * BLOCK * 3);
            raycast.call(this, raycaster, hits);
        }
    } finally {
        geometry.setDrawRange(start, drawn);
    }
}

// Calls `see(k)` with the first corner of every piece of `line` (a
// THREE.LineSegments) that may be within `reach` of the line of sight, in
// order. `reach(sphere)` is in the design's size, for something as far off as
// the sphere is.
export function piecesNear(line, ray, reach, see) {
    let far = 0;
    const sight = sightOf(ray, line, (ball) => { far = reach(ball); return far; });
    if (!sight) return;
    const { position } = line.geometry.attributes;
    const { count, boxes } = blocksOf(position, 2);
    const room = far / (line.matrixWorld.getMaxScaleOnAxis() || 1) + rounding(line);
    for (let block = 0; block < count; block++) {
        if (!passes(sight, boxes, block * 6, room)) continue;
        const end = Math.min(position.count, (block + 1) * BLOCK * 2);
        for (let k = block * BLOCK * 2; k + 1 < end; k += 2) see(k);
    }
}
