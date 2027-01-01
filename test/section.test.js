import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filled, stepsBehind } from '../viewer/src/section.js';

const loop = (...points) => points.flatMap((p, k) => [...p, ...points[(k + 1) % points.length]]);
const area = (corners) => {
    let sum = 0;
    for (let k = 0; k < corners.length; k += 6) {
        const [ax, ay, bx, by, cx, cy] = corners.slice(k, k + 6);
        sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    }
    return sum;
};
const round = (radius, count, x = 0, y = 0) => loop(...Array.from({ length: count }, (_, k) => [x + radius * Math.cos(k / count * 2 * Math.PI), y + radius * Math.sin(k / count * 2 * Math.PI)]));
const roundArea = (radius, count) => count / 2 * radius ** 2 * Math.sin(2 * Math.PI / count);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, b), `${a} is not ${b}`);

describe('the face a section leaves', () => {
    it('fills a square, whichever way its lines run', () => {
        const square = loop([0, 0], [4, 0], [4, 3], [0, 3]);
        near(area(filled(square)), 12);
        near(area(filled([...square.slice(6, 8), ...square.slice(4, 6), ...square.slice(0, 4), ...square.slice(8)])), 12);
    });
    it('leaves holes out, and fills an island in one', () => {
        near(area(filled([...round(10, 90), ...round(6, 70), ...round(2, 31, 1, 1)])), roundArea(10, 90) - roundArea(6, 70) + roundArea(2, 31));
    });
    it('fills separate parts and slanted, notched ones', () => {
        near(area(filled([...loop([0, 0], [5, 1], [6, 6], [3, 2], [1, 7]), ...round(1, 12, 20, 0)])), 18.5 + roundArea(1, 12));
    });
    it('keeps to one strip where nothing changes', () => {
        assert.equal(filled(loop([0, 0], [4, 0], [4, 3], [0, 3])).length, 12);
    });
    it('puts the smaller of two that overlap in front, whatever order they come in', () => {
        const at = (x, y, size) => ({ area: size * size, box: [x, y, x + size, y + size] });
        // A plate, two gears on it, a pin through each, and a block beside them.
        const [plate, one, two, pin, other, beside] = [at(0, 0, 100), at(0, 0, 30), at(40, 0, 40), at(10, 10, 5), at(55, 10, 5), at(100, 0, 20)];
        assert.deepEqual(stepsBehind([plate, one, two, pin, other, beside]), [2, 1, 1, 0, 0, 0]);
        assert.deepEqual(stepsBehind([pin, beside, two, other, one, plate]), [0, 0, 1, 0, 1, 2]);
        // Two that are the same still have an order.
        assert.deepEqual(stepsBehind([pin, pin]), [0, 1]);
        assert.deepEqual(stepsBehind([]), []);
    });
    it('has nothing to fill without lines', () => assert.deepEqual(filled([]), []));
});
