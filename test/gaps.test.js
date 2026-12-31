import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bandOf, gapText, nearSides, rangeText, sideName } from '../viewer/src/gaps.js';

// All in centimetres.

test('a gap has the colour of its size, and a wide one has none', () => {
    assert.deepEqual([-0.02, 0, 0.001, 0.009, 0.01, 0.029, 0.03, 1].map(bandOf), ['overlap', 'touching', 'tight', 'tight', 'close', 'close', null, null]);
    // What reads 0.10 or 0.30 mm is coloured as that.
    assert.deepEqual([0.0096, 0.0296].map(bandOf), ['close', null]);
    // Nor does it make parts that touch overlap, or stand apart.
    assert.deepEqual([-0.00002, 0.00002].map(bandOf), ['touching', 'touching']);
});

test('gaps in words', () => {
    assert.equal(gapText(0.02), '0.20 mm');
    assert.equal(gapText(-0.015), '0.15 mm overlap');
    assert.deepEqual([0, -0.0001, 0.0004].map(gapText), ['0 mm', '0 mm', '0 mm']);
    assert.equal(rangeText(0.02, 0.02001), '0.20 mm');
    assert.equal(rangeText(0.005, 0.035), '0.05 to 0.35 mm');
    assert.equal(rangeText(0, 0.02), '0 to 0.20 mm');
    assert.equal(rangeText(-0.02, -0.01), '0.10 to 0.20 mm overlap');
    assert.equal(rangeText(-0.02, 0.01), '0.20 mm overlap to 0.10 mm');
});

test('sides are named as on the view cube', () => {
    assert.equal(sideName([1, 0, 0]), 'Right');
    assert.equal(sideName([0, -1, 0]), 'Bottom');
    assert.equal(sideName([0.1, 0.1, 0.99]), 'Front');
    assert.equal(sideName([-0.7, 0.7, 0]), 'Top left');
});

test('sides that are far apart are left out, unless the whole fit is as loose', () => {
    const sides = (...gaps) => gaps.map((gap) => ({ smallest: { gap } }));
    assert.deepEqual([nearSides(sides(0.02, 0.4, 3)).near.length, nearSides(sides(0.02, 0.4, 3)).left], [2, 1]);
    assert.equal(nearSides(sides(1, 3, 9)).near.length, 2);
    assert.equal(nearSides([]).near.length, 0);
    assert.equal(nearSides(sides(...Array(20).fill(0.1))).near.length, 12);
});
