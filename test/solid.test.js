import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { aimed } from '../viewer/src/boards/solid.js';

describe('the board in 3D', () => {
    it('is clicked where it is drawn, with a list at the side or without', () => {
        const box = { left: 30, top: 20, width: 1000, height: 600 };
        for (const list of [0, 238]) {
            // (As solid.js sets its camera up.)
            const camera = new THREE.PerspectiveCamera(35, (box.width - list) / box.height, 1, 1000);
            camera.setViewOffset(box.width - list, box.height, -list, 0, box.width, box.height);
            camera.up.set(0, 0, 1);
            camera.position.set(0, -80, 90);
            camera.lookAt(0, 0, 0);
            camera.updateMatrixWorld();
            for (const corner of [[0, 0, 0], [25, 15, 0], [-25, -15, 2]]) {
                const point = new THREE.Vector3(...corner);
                const at = point.clone().project(camera);
                const caster = new THREE.Raycaster();
                caster.setFromCamera(aimed({ clientX: box.left + ((at.x + 1) / 2) * box.width, clientY: box.top + ((1 - at.y) / 2) * box.height }, box), camera);
                assert.ok(caster.ray.distanceToPoint(point) < 1e-6);
            }
            // The middle of the board is in the middle of what the list leaves.
            const middle = new THREE.Vector3().project(camera);
            assert.ok(Math.abs(((middle.x + 1) / 2) * box.width - (list + (box.width - list) / 2)) < 1e-6);
        }
    });
});
