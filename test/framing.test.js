// Fitting what is shown, or a part of it, into the view from where it is seen now.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { boxCorners, framing } from '../viewer/src/framing.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const slope = Math.tan(THREE.MathUtils.degToRad(20));
const boxOf = (size, at) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
    mesh.position.set(...at);
    mesh.updateMatrixWorld();
    return mesh;
};
// Where the points are in the view, from -1 to 1 each way, with the camera put there.
function seen(camera, { target, half, distance }, points, aspect) {
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    if (camera.isOrthographicCamera) Object.assign(camera, { top: half, bottom: -half, left: -half * aspect, right: half * aspect });
    else camera.aspect = aspect;
    camera.position.copy(target).addScaledVector(back, camera.isOrthographicCamera ? 500 : distance);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return points.map((point) => point.clone().project(camera));
}

test('all of it is in view and it is as big as that allows, however it is turned', () => {
    const points = boxCorners([boxOf([80, 10, 20], [30, 5, -40]), boxOf([4, 4, 4], [-20, 30, 0])]);
    for (const aspect of [2, 0.5]) {
        for (const turn of [[0, 0, 0], [-0.6, 0.7, 0], [1.2, -2, 0.4], [-Math.PI / 2, 0, 0]]) {
            for (const camera of [new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e4), new THREE.PerspectiveCamera(40, 1, 0.1, 1e4)]) {
                camera.quaternion.setFromEuler(new THREE.Euler(...turn));
                const was = camera.quaternion.clone();
                const most = Math.max(...seen(camera, framing(camera, points, { aspect, slope }), points, aspect).flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]));
                assert.ok(most < 0.9 && most > 0.6, `${most} of the view`);
                near(was.angleTo(camera.quaternion), 0);
            }
        }
    }
});

test('a small part comes closer than the whole, and something flat seen edge on is no trouble', () => {
    const camera = new THREE.OrthographicCamera();
    const [small, large] = [boxOf([1, 1, 1], [9, 9, 9]), boxOf([100, 100, 100], [0, 0, 0])].map((mesh) => framing(camera, boxCorners([mesh]), { aspect: 1.5, slope }));
    assert.ok(small.half < large.half / 50);
    assert.deepEqual(small.target.toArray().map(Math.round), [9, 9, 9]);
    const flat = framing(camera, boxCorners([boxOf([0, 0, 50], [0, 0, 0])]), { aspect: 1.5, slope });
    assert.ok(flat.half > 1 && Number.isFinite(flat.distance));
    assert.equal(framing(camera, [], { aspect: 1, slope }), null);
});
