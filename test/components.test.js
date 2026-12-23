import assert from 'node:assert/strict';
import { it } from 'node:test';
import { componentSwitch, startsOff } from '../viewer/src/components.js';

it('hides what is inside a hidden component, and brings back what was shown', () => {
    const [arm, hand, thumb, base] = [{}, {}, {}, {}];
    const outer = componentSwitch(arm);
    const middle = componentSwitch(hand, outer);
    const inner = componentSwitch(thumb, middle);
    componentSwitch(base);
    const seen = () => [arm, hand, thumb, base].map((group) => group.visible);
    assert.deepEqual(seen(), [true, true, true, true]);
    outer.visible = false;
    assert.deepEqual(seen(), [false, false, false, true]);
    assert.equal(middle.visible, true, 'its own switch stays on');
    inner.visible = false;
    outer.visible = true;
    assert.deepEqual(seen(), [true, true, false, true]);
    middle.visible = false;
    inner.visible = true;
    assert.deepEqual(seen(), [true, false, false, true]);
});

it('starts with what was hidden in the file switched off, if anything else is left to see', () => {
    const part = (more = {}) => ({ bodies: [{}], parent: null, ...more });
    const design = [{ bodies: [] }, part(), part({ off: true }), part({ parent: 2 })];
    assert.deepEqual(startsOff(design), [false, false, true, false]);
    // The only part left is inside the hidden one.
    assert.deepEqual(startsOff([design[0], { bodies: [] }, ...design.slice(2)]), [false, false, false, false]);
    assert.deepEqual(startsOff([part({ parent: 1 }), part({ parent: 0, off: true })]), [false, false]);
});
