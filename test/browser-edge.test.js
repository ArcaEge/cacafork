// The browser's right edge: dragged, moved with the keys, kept and put back.

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { browserEdge } from '../viewer/src/browser-edge.js';

// As much of an element as it uses.
function element(more = {}) {
    const classes = new Set();
    const style = { setProperty(name, value) { style[name] = value; }, removeProperty(name) { delete style[name]; } };
    return Object.assign(new EventTarget(), {
        style, classes,
        classList: { contains: (name) => classes.has(name), add: (name) => classes.add(name), remove: (name) => classes.delete(name), toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
        setAttribute() {}, focus() {}, setPointerCapture() {}, ...more,
    });
}
let store;
beforeEach(() => {
    store = new Map();
    globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
});
class ResizeObserver { observe() {} disconnect() {} }

// A view with room for a browser `room` wide, whose own width is 230.
function setUp({ room = 800, stage = element(), ...options } = {}) {
    let edge;
    globalThis.document = { createElement: () => { edge = element(); return edge; } };
    const width = () => Math.min(room, Number.parseFloat(stage.style['--cad-browser-width'] || 230));
    const pane = element({ after() {}, getBoundingClientRect: () => ({ left: 10, right: 10 + width(), width: width() }) });
    browserEdge(stage, pane, { ResizeObserver, ...options });
    const say = (type, more) => edge.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button: 0, pointerId: 1, ...more }));
    return { stage, width, say, drag(from, to) { say('pointerdown', { clientX: from }); say('pointermove', { clientX: to }); say('pointerup', { clientX: to }); } };
}
const KEY = 'caca-browser-width';

test('the edge is dragged, and the width is there next time', () => {
    const one = setUp();
    assert.equal(one.stage.classes.has('is-browser-sized'), false);
    one.drag(243, 363); // picked up 3 pixels past it
    assert.equal(one.width(), 350);
    assert.equal(store.get(KEY), '350');
    assert.equal(setUp().width(), 350);
    one.say('pointermove', { clientX: 500 });
    assert.equal(one.width(), 350);
});

test('it stays within the view, and wide enough to find', () => {
    const one = setUp({ room: 400 });
    one.drag(240, 5000);
    assert.deepEqual([one.width(), store.get(KEY)], [400, '400']);
    one.drag(410, -50);
    assert.deepEqual([one.width(), store.get(KEY)], [120, '120']);
});

test('a smaller window does not lose the width', () => {
    store.set(KEY, '600');
    assert.equal(setUp({ room: 300 }).width(), 300);
    assert.equal(store.get(KEY), '600');
    setUp({ room: 300 }).drag(310, 310);
    assert.equal(store.get(KEY), '600');
    assert.equal(setUp().width(), 600);
});

test('the keys move it, a press alone does not, and a double click puts it back', () => {
    const one = setUp();
    one.drag(240, 240);
    one.say('keydown', { key: 'a' });
    assert.equal(one.stage.classes.has('is-browser-sized'), false);
    one.say('keydown', { key: 'ArrowRight' });
    assert.equal(one.width(), 254);
    one.say('keydown', { key: 'ArrowLeft' });
    one.say('keydown', { key: 'ArrowLeft' });
    assert.deepEqual([one.width(), store.get(KEY)], [206, '206']);
    one.say('dblclick');
    assert.deepEqual([one.width(), store.has(KEY)], [230, false]);
});

test('works with nowhere to keep it, or nonsense there', () => {
    for (const kept of ['', 'wide', '-5', '1e9']) { store.set(KEY, kept); assert.equal(setUp().width(), 230); }
    globalThis.localStorage = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); }, removeItem() { throw new Error('off'); } };
    const one = setUp();
    one.drag(240, 300);
    assert.equal(one.width(), 290);
});

test("a board's lists keep a width of their own, the same in each of its views", () => {
    const key = 'caca-board-side-width';
    const board = setUp({ key });
    board.drag(240, 340);
    assert.deepEqual([...store], [[key, '330']]);
    assert.equal(setUp().width(), 230);
    // The schematic of the same board, opened after it.
    store.clear();
    const sheets = setUp({ key, stage: board.stage });
    assert.equal(sheets.width(), 330);
    sheets.say('dblclick');
    assert.deepEqual([board.width(), store.size], [230, 0]);
});
