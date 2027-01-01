// The edges of a row that fade where there is more to scroll to.

import test from 'node:test';
import assert from 'node:assert/strict';
import { fadeEdges } from '../viewer/src/fade.js';

function row({ inside, wide }) {
    const [set, classes] = [{}, new Set()];
    return Object.assign(new EventTarget(), {
        scrollWidth: inside, clientWidth: wide, scrollLeft: 0, offsetHeight: 40, clientHeight: 32,
        style: { setProperty(name, value) { set[name] = value; } },
        classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
        now: () => [classes.has('is-cut'), set['--cad-before'], set['--cad-after']],
        set,
        to(x) { this.scrollLeft = x; this.dispatchEvent(new Event('scroll')); },
    });
}
let sized;
class ResizeObserver {
    constructor(tell) { this.tell = tell; }
    observe() { sized = () => this.tell?.(); this.tell(); }
    disconnect() { this.tell = null; }
}

test('each edge fades by how much there is that way', () => {
    const one = row({ inside: 1000, wide: 300 });
    fadeEdges(one, { ResizeObserver });
    assert.deepEqual(one.now(), [true, '0px', '700px']);
    assert.equal(one.set['--cad-scrollbar'], '8px');
    one.to(10);
    assert.deepEqual(one.now(), [true, '10px', '690px']);
    one.to(699.6);
    assert.deepEqual(one.now(), [true, '700px', '0px']);
});

test('a row that fits has no faded edge, until it is made narrower', () => {
    const one = row({ inside: 300, wide: 300 });
    const stop = fadeEdges(one, { ResizeObserver });
    assert.deepEqual(one.now(), [false, '0px', '0px']);
    one.clientWidth = 200;
    sized();
    assert.deepEqual(one.now(), [true, '0px', '100px']);
    stop();
    one.to(50);
    assert.deepEqual(one.now(), [true, '0px', '100px']);
});
