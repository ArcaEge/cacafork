import * as THREE from 'three';

// How a SpaceMouse moves a view. The viewer and the board in 3D each give one:
//
//   camera      the camera in use, perspective or orthographic
//   target      the point it looks at and turns about, which moves with it
//   up          the way that is up, whichever way the camera is tilted
//   bounds()    a sphere around what is drawn
//   under(ray)  the first point on what is drawn, or null
//   element     what the wheel is kept from while the SpaceMouse moves the view
//   begin()     it starts to move, so anything else that turns it stops
//   redraw()    draws it, once the camera has been moved
//   fit()       shows all of it again

// At full tilt: heights of the view a second, radians a second, and how many
// times over (as a power of e) it zooms in a second.
const PAN = 1;
const TURN = 2.5;
const ZOOM = 1.5;
// A knock on the desk isn't a push, and a light push is a slow move.
const REST = 0.04;
const CURVE = 1.6;
// Straight up and down are kept a hair away, as they have no level.
const POLE = 1e-3;

const halfFov = (camera) => THREE.MathUtils.degToRad(camera.fov) / 2;

// How high the view is at the point it turns about, in the design's units.
export const heightOf = ({ camera, target }) => (camera.isOrthographicCamera
    ? (camera.top - camera.bottom) / camera.zoom
    : 2 * Math.tan(halfFov(camera)) * camera.position.distanceTo(target));

const shape = (value) => {
    const push = Math.min(1, Math.abs(value));
    return push <= REST ? 0 : Math.sign(value) * ((push - REST) / (1 - REST)) ** CURVE;
};

// What the six axes ask of the model, which goes the way the cap is pushed.
// The device counts x to the right, y towards you and z down, and turns about
// each of them. On screen that is x right, y up and z towards you. `axes` are
// from -1 to 1. The sideways tilt is left out, as the view stays level.
export function pushOf(axes) {
    const [x, y, z, pitch, , twist] = axes.map(shape);
    return { right: x, up: -z || 0, nearer: y, pitch, twist: -twist || 0 };
}
export const isStill = (push) => Object.values(push).every((part) => part === 0);

// Moves the view by `push` for `seconds`.
export function move(view, push, seconds) {
    const { camera, target, up } = view;
    const height = heightOf(view);
    const offset = camera.position.clone().sub(target);

    // The model turning one way is the camera going round it the other way.
    offset.applyAxisAngle(up, -push.twist * TURN * seconds);
    const polar = offset.angleTo(up);
    const lower = THREE.MathUtils.clamp(polar - push.pitch * TURN * seconds, Math.min(polar, POLE), Math.max(polar, Math.PI - POLE));
    const side = new THREE.Vector3().crossVectors(up, offset);
    if (side.lengthSq() > 0) offset.applyAxisAngle(side.normalize(), lower - polar);

    const closer = Math.exp(-push.nearer * ZOOM * seconds);
    if (camera.isOrthographicCamera) {
        camera.zoom /= closer;
        camera.updateProjectionMatrix();
    } else offset.multiplyScalar(closer);

    camera.up.copy(up);
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const pan = height * PAN * seconds;
    const by = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0).multiplyScalar(-push.right * pan)
        .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1), -push.up * pan);
    target.add(by);
    camera.position.add(by);
    camera.updateMatrixWorld();
}

// ---- for 3Dconnexion's driver ----
//
// It works out the moves itself: it asks where the camera is and says where it
// goes, in matrices with the columns one after another, as three.js has them.
// It is told that Y is up, so where Z is, all of it is turned on the way.

const Y = new THREE.Vector3(0, 1, 0);
const standing = ({ up }) => new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, Y));

export function affineOf(view) {
    view.camera.updateMatrixWorld();
    return standing(view).multiply(view.camera.matrixWorld).toArray();
}
export function boundsOf(view) {
    const { center, radius } = view.bounds();
    const [x, y, z] = center.clone().applyMatrix4(standing(view)).toArray();
    return [x - radius, y - radius, z - radius, x + radius, y + radius, z + radius];
}
// Half the width and height of an orthographic view, and how far it goes.
export function extentsOf({ camera }) {
    const [wide, high] = [(camera.right - camera.left) / 2 / camera.zoom, (camera.top - camera.bottom) / 2 / camera.zoom];
    return [-wide, -high, -camera.far, wide, high, -camera.near];
}
export function frustumOf({ camera }) {
    const high = camera.near * Math.tan(halfFov(camera));
    return [-high * camera.aspect, high * camera.aspect, -high, high, camera.near, camera.far];
}
export const fovOf = ({ camera }) => halfFov(camera) * 2;

// What the driver's ray from `from` meets, or null.
export function hitOf(view, from, direction) {
    const back = standing(view).invert();
    const ray = new THREE.Ray(vector(from).applyMatrix4(back), vector(direction).transformDirection(back));
    const hit = view.under(ray);
    return hit ? hit.clone().applyMatrix4(standing(view)).toArray() : null;
}
const vector = (list) => new THREE.Vector3().fromArray(list);
const numbers = (list, count) => Array.isArray(list) && list.length >= count && list.slice(0, count).every(Number.isFinite);

// Puts the camera where the driver says. `pivot` is what it turns about, if it
// said, and the camera then looks at the point in front of it that is as far.
export function place(view, { affine, extents, pivot }) {
    const { camera, target } = view;
    const distance = camera.position.distanceTo(target);
    if (numbers(affine, 16)) {
        const matrix = standing(view).invert().multiply(new THREE.Matrix4().fromArray(affine));
        const [position, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
        matrix.decompose(position, turn, size);
        camera.position.copy(position);
        camera.quaternion.copy(turn);
    }
    if (camera.isOrthographicCamera && numbers(extents, 6)) {
        const zoom = (camera.top - camera.bottom) / (extents[4] - extents[1]);
        if (zoom > 0 && Number.isFinite(zoom)) camera.zoom = zoom;
        camera.updateProjectionMatrix();
        // One that isn't about its middle is the camera moved sideways.
        camera.translateX((extents[0] + extents[3]) / 2);
        camera.translateY((extents[1] + extents[4]) / 2);
    }
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const about = numbers(pivot, 3) ? vector(pivot).applyMatrix4(standing(view).invert()) : target.clone();
    const depth = about.sub(camera.position).dot(ahead);
    target.copy(camera.position).addScaledVector(ahead, depth > distance * 1e-3 ? depth : distance);
    // A tilted view stays so until something else turns it (see leveller).
    const tilt = tiltOf(view);
    camera.up.copy(tilt !== null && Math.abs(tilt) < 1e-4 ? view.up : screenUp(camera));
    camera.updateMatrixWorld();
}

const screenUp = (camera) => new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);

// How far the view is tilted sideways, in radians. Null for one straight down
// or up, where no way is level.
function tiltOf({ camera, up }) {
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const level = up.clone().projectOnPlane(ahead);
    if (level.length() < 0.02) return null;
    level.normalize();
    const now = screenUp(camera);
    return Math.atan2(ahead.dot(level.clone().cross(now)), level.dot(now));
}

// The driver can tilt the view sideways, which the mouse can't: it goes round
// what is up. So a tilted view is stood up again as something else turns it, a
// little at a time. Gives stand(), for what turns it without `controls`, and
// stop(), for when the SpaceMouse takes over.
export function leveller(view, controls, { milliseconds = 250, later = requestAnimationFrame } = {}) {
    let running = 0;
    let pressed = null;
    const facing = () => view.camera.position.clone().sub(view.target).normalize();
    function stand() {
        if (view.camera.up.equals(view.up)) return;
        const id = ++running;
        const tilt = tiltOf(view) ?? 0;
        const start = performance.now();
        const step = () => {
            if (id !== running) return;
            const left = 1 - Math.min(1, (performance.now() - start) / milliseconds);
            const ahead = facing().negate();
            const level = view.up.clone().projectOnPlane(ahead);
            if (left === 0 || level.length() < 0.02) view.camera.up.copy(view.up);
            else view.camera.up.copy(level.normalize()).applyAxisAngle(ahead, tilt * left * left);
            controls.update();
            if (left > 0 && !view.camera.up.equals(view.up)) later(step);
        };
        later(step);
    }
    controls.addEventListener('start', () => { pressed = facing(); });
    controls.addEventListener('end', () => { pressed = null; });
    // Panning and zooming leave a view tilted; only turning it stands it up.
    controls.addEventListener('change', () => {
        if (!pressed || pressed.angleTo(facing()) < 0.005) return;
        pressed = null;
        stand();
    });
    return { stand, stop() { running++; } };
}
