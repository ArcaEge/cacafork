import * as THREE from 'three';

// Where a camera goes to have some points fill the view, seen from the side they are seen
// from now: only how near it is and what it is aimed at change.

// How much more than the points themselves the view has room for.
const MARGIN = 1.15;

/**
 * For `points`, in a view `aspect` times as wide as it is high: { target, half, distance }.
 * `target` is the middle of them on screen, `half` what an orthographic camera has to have
 * from there to the top, and `distance` how far off a perspective one has to be, where
 * `slope` is the tangent of half its angle. Null without points.
 */
export function framing({ quaternion }, points, { aspect, slope }) {
    const [right, up, back] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => new THREE.Vector3(...axis).applyQuaternion(quaternion));
    const box = new THREE.Box3();
    const seen = points.map((point) => new THREE.Vector3(point.dot(right), point.dot(up), point.dot(back)));
    for (const point of seen) box.expandByPoint(point);
    if (box.isEmpty()) return null;
    const middle = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // (Something flat that is seen edge on, or a single point, still has a size.)
    const least = Math.max(size.length() / 20, 1e-6);
    const half = Math.max(size.y / 2, size.x / 2 / aspect, least) * MARGIN;
    // What is nearer looks bigger, so each point has its own say.
    const distance = seen.reduce((far, { x, y, z }) => Math.max(far, z - middle.z + (Math.max(Math.abs(y - middle.y), Math.abs(x - middle.x) / aspect) / slope) * MARGIN), (least * MARGIN) / slope);
    const target = right.multiplyScalar(middle.x).addScaledVector(up, middle.y).addScaledVector(back, middle.z);
    return { target, half, distance };
}

/** The corners of what `objects` have drawn in them, each in a box of its own. */
export function boxCorners(objects) {
    const out = [];
    for (const object of objects) {
        const { geometry } = object;
        if (!geometry) continue;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox;
        for (let k = 0; k < 8; k++) {
            const corner = new THREE.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z).applyMatrix4(object.matrixWorld);
            if (Number.isFinite(corner.x + corner.y + corner.z)) out.push(corner);
        }
    }
    return out;
}
