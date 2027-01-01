import * as THREE from 'three';
import { el } from './dom.js';

// What a 3D view turns about, chosen anew for each drag, as Onshape does: the
// point under the pointer, and past the design the middle of what is shown.

// Up close most of the design is out of sight, and turning about the middle of
// it would throw what is looked at off the screen. Then it is about the middle
// of what is seen, which so many lines of sight across and down find.
const ACROSS = 5;

const caster = new THREE.Raycaster();
// The line of sight through a point of the canvas, from -1 to 1 each way.
// `back` is how far behind an orthographic camera it starts, as what is there
// is drawn too.
function sight(camera, x, y, back) {
    caster.setFromCamera(new THREE.Vector2(x, y), camera);
    if (camera.isOrthographicCamera) caster.ray.origin.addScaledVector(caster.ray.direction, -back);
    return caster.ray;
}

// The point to turn about, or null where there is nothing to go by.
//
//   camera     the one in use
//   hit(ray)   the first point on what is shown, or null
//   box()      the box around all that is shown
//   at         where the pointer is on the canvas, from -1 to 1 each way, or
//              null for a turn that doesn't start on it (the view cube)
export function centreOf({ camera, hit, box }, at = null) {
    camera.updateMatrixWorld();
    const whole = box();
    if (whole.isEmpty()) return null;
    const middle = whole.getCenter(new THREE.Vector3());
    const radius = whole.getSize(new THREE.Vector3()).length() / 2;
    const ahead = camera.getWorldDirection(new THREE.Vector3());
    const depth = middle.clone().sub(camera.position).dot(ahead);
    const back = Math.max(0, radius * 2 - depth);
    const under = at && hit(sight(camera, at.x, at.y, back));
    if (under) return under.clone();

    const inFront = camera.isOrthographicCamera || depth > camera.near;
    if (inFront) {
        const high = camera.isOrthographicCamera ? (camera.top - camera.bottom) / camera.zoom
            : 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * depth;
        const { x, y } = middle.clone().project(camera);
        if (high >= radius && Math.abs(x) <= 1 && Math.abs(y) <= 1) return middle;
    }
    const seen = new THREE.Vector3();
    let count = 0;
    const place = (k) => ((k + 0.5) / ACROSS) * 2 - 1;
    for (let k = 0; k < ACROSS ** 2; k++) {
        const point = hit(sight(camera, place(k % ACROSS), place(Math.floor(k / ACROSS)), back));
        if (!point) continue;
        seen.add(point);
        count++;
    }
    if (count) return seen.divideScalar(count);
    // Nothing but lines, or nothing at all: straight ahead, as far off as the design.
    return inFront ? camera.position.clone().addScaledVector(ahead, depth) : null;
}

// Where an event is on a canvas, from -1 to 1 each way.
export function placeOn(canvas, { clientX, clientY }) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
}

// Shows what the view turns about while it is dragged. Gives
// mark(camera, point), or mark() to take it away.
export function centreMark(canvas) {
    const node = el('div', 'cad-turn-centre');
    node.hidden = true;
    canvas.after(node);
    return (camera, point = null) => {
        node.hidden = !point;
        if (!point) return;
        const { x, y } = point.clone().project(camera);
        node.style.left = `${((x + 1) / 2) * 100}%`;
        node.style.top = `${((1 - y) / 2) * 100}%`;
    };
}
