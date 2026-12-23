// A SpaceMouse moving the 3D view, with stand-ins for the device, the browser
// and 3Dconnexion's driver. Nobody can plug one in here.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { connect } from '../viewer/src/spacemouse/driver.js';
import { readReport } from '../viewer/src/spacemouse/hid.js';
import { createSpaceMouse, waysOf } from '../viewer/src/spacemouse/index.js';
import { heightOf, isStill, leveller, move, pushOf } from '../viewer/src/spacemouse/view.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const wait = (ms = 0) => new Promise((resolve) => { setTimeout(resolve, ms); });

function viewOf({ perspective = false, up = [0, 1, 0], at = [0, 0, 10] } = {}) {
    const camera = perspective ? new THREE.PerspectiveCamera(40, 1.5, 0.1, 200) : new THREE.OrthographicCamera(-6, 6, 4, -4, 0.1, 200);
    camera.up.set(...up);
    camera.position.set(...at);
    const target = new THREE.Vector3();
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const log = [];
    return {
        camera, target, up: new THREE.Vector3(...up), log, element: Object.assign(new EventTarget(), { clientWidth: 600, contains: (node) => node === 'inside' }),
        bounds: () => new THREE.Sphere(new THREE.Vector3(1, 2, 3), 2), under: () => null,
        begin: () => log.push('begin'), redraw: () => log.push('redraw'), fit: () => log.push('fit'),
    };
}
// Where a point of the design is on screen: x right, y up, both to 1.
const seen = ({ camera }, point) => new THREE.Vector3(...point).project(camera);
const facing = ({ camera, target }) => camera.position.clone().sub(target).normalize();
const STILL = { right: 0, up: 0, nearer: 0, pitch: 0, twist: 0 };
const KINDS = [['orthographic', false], ['perspective', true]];

test('reads the axes in one report or two, and the buttons', () => {
    const data = (...numbers) => new DataView(Int16Array.from(numbers).buffer);
    const axes = [0, 0, 0, 0, 0, 0];
    assert.equal(readReport(1, data(350, -175, 0), axes), null);
    assert.equal(readReport(2, data(0, 0, -700), axes), null);
    assert.deepEqual(axes, [1, -0.5, 0, 0, 0, -1]);
    readReport(1, data(0, 0, 35, 70, 105, 140), axes);
    assert.deepEqual(axes, [0, 0, 0.1, 0.2, 0.3, 0.4]);
    assert.deepEqual(readReport(3, new DataView(Uint8Array.of(0b10, 1).buffer), axes), [2, 9]);
    assert.equal(readReport(23, data(1), axes), null);
});

test('the model goes the way the cap is pushed', () => {
    // What a SpaceMouse Compact says, from the tests of
    // https://github.com/justinberi/spacemouse-onshape, one motion at a time.
    const strongest = (...raw) => {
        const [name, value] = Object.entries(pushOf(raw.map((one) => one / 350))).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
        return `${name} ${Math.sign(value)}`;
    };
    assert.equal(strongest(350, 0, 0, 0, 0, 0), 'right 1');
    assert.equal(strongest(110, 0, -350, 0, -57, 0), 'up 1');
    assert.equal(strongest(36, 350, -39, 33, 29, 0), 'nearer 1');
    assert.equal(strongest(0, 0, 69, 0, 0, 350), 'twist -1');
    assert.equal(strongest(0, 239, 42, 294, 48, 6), 'pitch 1');
    // A hand resting on it moves nothing.
    assert.ok(isStill(pushOf([0.03, -0.02, 0.01, 0, 0.04, -0.04])));
});

for (const [name, perspective] of KINDS) {
    test(`pushing, lifting and pulling (${name})`, () => {
        let view = viewOf({ perspective });
        const height = heightOf(view);
        move(view, { ...STILL, right: 1 }, 0.25);
        // A quarter of the view's height in a quarter of a second.
        near(view.target.x, -height / 4);
        assert.ok(seen(view, [0, 0, 0]).x > 0.1);
        near(seen(view, [0, 0, 0]).y, 0);

        view = viewOf({ perspective });
        move(view, { ...STILL, up: 1 }, 0.25);
        assert.ok(seen(view, [0, 0, 0]).y > 0.1);

        view = viewOf({ perspective });
        const before = seen(view, [1, 0, 0]).x;
        move(view, { ...STILL, nearer: 1 }, 0.25);
        assert.ok(seen(view, [1, 0, 0]).x > before * 1.2);
        near(heightOf(view), height * Math.exp(-1.5 / 4));
        // However long it is pulled it never goes through what it looks at.
        for (let k = 0; k < 100; k++) move(view, { ...STILL, nearer: 1 }, 0.1);
        assert.ok(view.camera.position.z > 0);
    });
}

for (const up of [[0, 1, 0], [0, 0, 1]]) {
    test(`twisting and tilting, with ${up[1] ? 'Y' : 'Z'} up`, () => {
        const at = up[1] ? [0, 0, 10] : [0, -10, 0];
        const close = up[1] ? [0, 0, 1] : [0, -1, 0];
        // Clockwise from above, the near side goes left.
        let view = viewOf({ up, at });
        move(view, { ...STILL, twist: -1 }, 0.1);
        assert.ok(seen(view, close).x < -0.02);
        near(seen(view, close).y, 0);
        near(view.camera.position.length(), 10);
        // Tilted towards you, the top comes nearer and the near side goes down.
        view = viewOf({ up, at });
        const top = seen(view, up).z;
        move(view, { ...STILL, pitch: 1 }, 0.1);
        assert.ok(seen(view, up).z < top);
        assert.ok(seen(view, close).y < -0.02);

        // It stops at the top, and what is up stays up on screen.
        view = viewOf({ up, at });
        for (let k = 0; k < 40; k++) move(view, { right: 0.3, up: 0.2, nearer: 0.1, pitch: 1, twist: 0.7 }, 0.1);
        assert.ok(facing(view).dot(view.up) > 0.99999);
        const side = new THREE.Vector3().setFromMatrixColumn(view.camera.matrixWorld, 0);
        near(side.dot(view.up), 0);
        assert.ok(view.camera.position.toArray().every(Number.isFinite));
    });
}

test('ways to read one', () => {
    const hid = {};
    assert.deepEqual(waysOf({ hid, userAgentData: { platform: 'macOS' } }), ['driver', 'hid']);
    assert.deepEqual(waysOf({ hid, userAgentData: { platform: 'Windows' } }), ['hid', 'driver']);
    assert.deepEqual(waysOf({ platform: 'Win32', maxTouchPoints: 10 }), ['driver']);
    assert.deepEqual(waysOf({ platform: 'MacIntel' }), ['driver']);
    assert.deepEqual(waysOf({ platform: 'MacIntel', maxTouchPoints: 5 }), []);
    assert.deepEqual(waysOf({ hid, platform: 'Linux x86_64' }), ['hid']);
    assert.deepEqual(waysOf({ platform: 'Linux x86_64' }), []);
});

// ---- 3Dconnexion's driver ----

// Says what the real one was recorded saying, in its order.
class FakeDriver extends EventTarget {
    static last = null;
    constructor(address, protocol) {
        super();
        Object.assign(this, { address, protocol, readyState: 0, heard: [], asked: 0, waiting: new Map() });
        FakeDriver.last = this;
        queueMicrotask(() => { this.readyState = 1; this.say([0, 'session', 1, 'Nl-Proxy v1.5.0']); });
    }
    say(message) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) })); }
    send(text) {
        const message = JSON.parse(text);
        this.heard.push(message);
        const [kind, id, what, topic] = message;
        if (kind === 3) this.waiting.get(id)?.([message[2]]);
        if (kind === 4) this.waiting.get(id)?.(null);
        if (kind !== 2) return;
        const result = what === '3dx_rpc:create' ? (topic === '3dconnexion:3dmouse' ? { connexion: 'mouse' } : { instance: 370170960790 }) : {};
        queueMicrotask(() => this.say([3, id, result]));
    }
    // One of its own questions: [the answer], or null if it was refused.
    ask(what, name, ...value) {
        const id = `driver-${++this.asked}`;
        const answer = new Promise((resolve) => { this.waiting.set(id, resolve); });
        this.say([8, '3dconnexion:3dcontroller/370170960790', [2, id, what, '', name, ...value]]);
        return answer;
    }
    read(name) { return this.ask('self:read', name); }
    write(name, value) { return this.ask('self:update', name, value); }
    updates() { return this.heard.filter(([kind, , what]) => kind === 2 && what === '3dx_rpc:update').map((message) => message[4]); }
    close() { if (this.readyState !== 3) { this.readyState = 3; this.dispatchEvent(new Event('close')); } }
}
// Frames are drawn when the test says so.
function pageOf(more = {}) {
    const frames = [];
    let now = 1000;
    return {
        fetch: async (address) => { assert.equal(address, 'https://127.51.68.120:8181/3dconnexion/nlproxy'); return { json: async () => ({ port: 8184 }) }; },
        WebSocket: FakeDriver, performance: { now: () => now },
        requestAnimationFrame: (step) => frames.push(step),
        draw(ms = 16) { now += ms; frames.splice(0).forEach((step) => step(now)); },
        frames, setTimeout, clearTimeout,
        ...more,
    };
}

test("answers what the driver asks, and goes where it says", async () => {
    for (const [, perspective] of KINDS) {
        const page = pageOf();
        const view = viewOf({ perspective });
        const moves = [];
        const link = await connect({ view: () => view, onMove: (on) => moves.push(on), page });
        const driver = FakeDriver.last;
        assert.equal(driver.address, 'wss://127.51.68.120:8184');
        assert.equal(driver.protocol, 'wamp');
        assert.deepEqual(driver.heard.filter(([kind]) => kind === 1).map(([, name]) => name), ['3dx_rpc', '3dconnexion', 'self']);
        assert.deepEqual(driver.heard.find(([kind]) => kind === 5), [5, '3dconnexion:3dcontroller/370170960790']);
        link.focus(true);
        assert.deepEqual(driver.updates().slice(0, 2), [{ frame: { timingSource: 1 } }, { focus: true }]);
        // At rest it is told the time now and then, or it wouldn't notice the cap.
        await wait(120);
        assert.ok(driver.updates().some(({ frame }) => frame?.time));

        assert.deepEqual(await driver.read('view.perspective'), [perspective]);
        assert.deepEqual(await driver.read('view.affine'), [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 10, 1]]);
        assert.deepEqual(await driver.read('model.extents'), [[-1, 0, 1, 3, 4, 5]]);
        // Each kind of view has its own size, all of it numbers.
        for (const name of ['view.extents', 'view.frustum', 'view.fov']) {
            const answer = await driver.read(name);
            assert.equal(answer === null, (name === 'view.extents') === perspective, name);
            assert.ok(!answer || answer.flat().every(Number.isFinite), name);
        }
        assert.deepEqual(await driver.read('hit.lookat'), [null]);
        assert.equal(await driver.read('view.target'), null);
        assert.equal(await driver.read('constructor'), null);

        await driver.write('pivot.position', [0, 0, 0]);
        await driver.write('motion', true);
        assert.deepEqual(view.log, ['begin']);
        // The camera goes 90 degrees round, tilted a little, and 1 up.
        const matrix = new THREE.Matrix4().makeRotationY(Math.PI / 2).multiply(new THREE.Matrix4().makeRotationZ(0.2)).setPosition(10, 1, 0);
        await driver.write('transaction', 1);
        await driver.write('view.affine', matrix.toArray());
        page.draw();
        near(view.camera.position.z, 10); // half a step isn't drawn
        if (!perspective) await driver.write('view.extents', [-3, -2, -200, 3, 2, -0.1]);
        await driver.write('transaction', 0);
        page.draw();
        assert.deepEqual(view.log, ['begin', 'redraw']);
        view.camera.matrixWorld.toArray().forEach((value, k) => near(value, matrix.toArray()[k]));
        near(view.target.x, 0);
        near(view.target.y, 1);
        if (!perspective) near(view.camera.zoom, 2);
        // Looking at its target with its own up is the same view, so the mouse
        // goes on from there.
        const turn = view.camera.quaternion.clone();
        view.camera.lookAt(view.target);
        near(turn.angleTo(view.camera.quaternion), 0, 1e-6);
        // It reads back what it wrote.
        const [back] = await driver.read('view.affine');
        back.forEach((value, k) => near(value, matrix.toArray()[k]));

        await driver.write('motion', false);
        page.draw();
        assert.deepEqual(moves, [true, false]);
        assert.equal(page.frames.length, 0);
        link.close();
        assert.equal(driver.readyState, 3);
    }
});

test('the driver is told Y is up where Z is', async () => {
    const view = viewOf({ up: [0, 0, 1], at: [0, -10, 0] });
    let ray = null;
    view.under = (asked) => { ray = asked.clone(); return new THREE.Vector3(0, -1, 0); };
    const page = pageOf();
    const link = await connect({ view: () => view, page });
    const driver = FakeDriver.last;
    const [affine] = await driver.read('view.affine');
    // From the front is from +Z for it.
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 10, 1].forEach((value, k) => near(affine[k], value));
    await driver.write('hit.lookfrom', [0, 0, 10]);
    await driver.write('hit.direction', [0, 0, -1]);
    const [hit] = await driver.read('hit.lookat');
    [0, 0, 1].forEach((value, k) => near(hit[k], value));
    near(ray.origin.y, -10);
    near(ray.direction.y, 1);
    affine[13] = 2; // up
    await driver.write('view.affine', affine);
    page.draw();
    near(view.camera.position.z, 2);
    near(view.camera.position.y, -10);
    assert.ok(view.camera.up.equals(view.up));
    link.close();
});

test('nonsense from the driver leaves the view alone', async () => {
    const view = viewOf();
    const page = pageOf();
    const link = await connect({ view: () => view, page });
    const driver = FakeDriver.last;
    for (const affine of [null, [1, 2], Array(16).fill(null), 'x']) {
        await driver.write('view.affine', affine);
        await driver.write('view.extents', affine);
        page.draw();
    }
    assert.deepEqual(view.camera.position.toArray(), [0, 0, 10]);
    assert.equal(view.camera.zoom, 1);
    driver.dispatchEvent(Object.assign(new Event('message'), { data: '{' }));
    link.close();
});

test('a view the driver tilted stands up again once something else turns it', async () => {
    const view = viewOf();
    view.camera.up.set(1, 1, 0).normalize();
    view.camera.lookAt(view.target);
    const controls = Object.assign(new THREE.EventDispatcher(), { update() { view.camera.lookAt(view.target); this.dispatchEvent({ type: 'change' }); } });
    leveller(view, controls, { milliseconds: 20, later: (step) => setTimeout(step, 1) });
    // Zooming and panning leave it.
    controls.dispatchEvent({ type: 'start' });
    view.camera.position.multiplyScalar(0.5);
    controls.update();
    controls.dispatchEvent({ type: 'end' });
    await wait(40);
    assert.ok(!view.camera.up.equals(view.up));
    controls.dispatchEvent({ type: 'start' });
    view.camera.position.set(1, 0, 5);
    controls.update();
    await wait(5);
    assert.ok(view.camera.up.y > Math.SQRT1_2);
    await wait(60);
    assert.ok(view.camera.up.equals(view.up));
});

// ---- the button ----

class FakeDevice extends EventTarget {
    constructor(more = {}) { super(); Object.assign(this, { vendorId: 0x256f, productId: 0xc635, opened: false, collections: [{ usagePage: 1, usage: 8 }], ...more }); }
    async open() { if (this.refuses) throw new Error('refused'); this.opened = true; }
    async close() { this.opened = false; }
    report(reportId, data) { this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data: new DataView(data.buffer) })); }
}
function browser({ platform = 'Linux x86_64', picks = null, allowed = [], active = true, driver = false, saved = null } = {}) {
    const hid = picks && Object.assign(new EventTarget(), {
        asked: 0, allowed,
        getDevices: async () => hid.allowed,
        async requestDevice() { hid.asked++; hid.allowed = picks; return picks; },
    });
    const kept = new Map(saved ? [['cad-spacemouse', saved]] : []);
    const document = Object.assign(new EventTarget(), { front: true, hidden: false, hasFocus: () => document.front });
    const page = Object.assign(new EventTarget(), pageOf(), {
        document, kept,
        navigator: { platform, ...(hid && { hid }), userActivation: { isActive: active } },
        localStorage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) },
    });
    if (!driver) page.fetch = async () => { throw new TypeError('refused'); };
    const mouse = createSpaceMouse(page);
    const said = [];
    const gone = new AbortController();
    mouse.watch((state, words) => said.push([state, words]), gone.signal);
    return { page, hid, mouse, said, gone, now: () => said.at(-1) };
}
const push = (device, ...axes) => device.report(1, Int16Array.from(axes));
const wheel = (page, target) => {
    const event = new Event('wheel', { cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    // Node sets the target itself, so the listener is given the event directly.
    page.wheel(event);
    return event.defaultPrevented;
};

test('nothing is asked of the browser until the button is pressed', async () => {
    const { page, hid, mouse, gone, now } = browser({ picks: [new FakeDevice()], platform: 'Win32' });
    page.fetch = () => assert.fail('looked for the driver');
    mouse.attach(viewOf(), gone.signal);
    await wait(5);
    assert.equal(hid.asked, 0);
    assert.deepEqual(now(), ['off', '']);
});

test('one read by the browser moves the view, while the page is in front', async () => {
    const device = new FakeDevice();
    const { page, mouse, gone, now } = browser({ picks: [device] });
    const listen = page.addEventListener.bind(page);
    page.addEventListener = (type, heard, options) => { if (type === 'wheel') page.wheel = heard; listen(type, heard, options); };
    const view = viewOf();
    mouse.attach(view, gone.signal);
    mouse.press();
    await wait(5);
    assert.equal(now()[0], 'on');
    assert.match(now()[1], /connected/);
    assert.equal(page.kept.get('cad-spacemouse'), 'hid');

    push(device, 350, 0, 0, 0, 0, 0);
    assert.deepEqual(view.log, ['begin']);
    assert.deepEqual(now(), ['on', '']); // it is read, so the hint goes
    page.draw(100);
    page.draw(100);
    near(view.target.x, -8 * 0.2);
    // The driver's wheel turns are dropped in the view, and only there.
    assert.equal(wheel(page, 'inside'), true);
    assert.equal(wheel(page, 'outside'), false);
    push(device, 0, 0, 0, 0, 0, 0);
    page.draw();
    assert.equal(page.frames.length, 0);
    assert.equal(wheel(page, 'inside'), true);
    page.draw(200);
    assert.equal(wheel(page, 'inside'), false);

    // Fusion is in front: the cap is for that.
    const x = view.target.x;
    page.document.front = false;
    push(device, 350, 0, 0, 0, 0, 0);
    page.draw(100);
    near(view.target.x, x);
    page.document.front = true;
    device.report(3, Uint8Array.of(2));
    device.report(3, Uint8Array.of(2));
    assert.equal(view.log.filter((what) => what === 'fit').length, 1);

    // Going to another program with the cap held stops it.
    push(device, 0, 350, 0, 0, 0, 0);
    page.draw(100);
    page.document.front = false;
    page.dispatchEvent(new Event('blur'));
    page.draw();
    assert.equal(page.frames.length, 0);

    mouse.press();
    assert.deepEqual(now(), ['off', '']);
    assert.equal(device.opened, false);
    assert.equal(page.kept.size, 0);
});

test('it moves the view last pointed at, and lets go of one that closes', async () => {
    const device = new FakeDevice();
    const { page, mouse } = browser({ picks: [device] });
    const [one, two] = [viewOf(), viewOf()];
    const closes = [new AbortController(), new AbortController()];
    mouse.attach(one, closes[0].signal);
    mouse.attach(two, closes[1].signal);
    mouse.press();
    await wait(5);
    const nudge = () => { push(device, 350, 0, 0, 0, 0, 0); page.draw(); push(device, 0, 0, 0, 0, 0, 0); page.draw(); };
    nudge();
    assert.deepEqual([one.log.length > 0, two.log.length > 0], [false, true]);
    one.element.dispatchEvent(new Event('pointerenter'));
    nudge();
    assert.ok(one.log.length > 0);
    const before = two.log.length;
    closes[0].abort();
    nudge();
    assert.ok(two.log.length > before);
    closes[1].abort();
    nudge();
});

test('connects by itself the next time, and when it is plugged in again', async () => {
    const device = new FakeDevice();
    const { hid, mouse, gone, now } = browser({ picks: [device], allowed: [device], saved: 'hid' });
    mouse.attach(viewOf(), gone.signal);
    await wait(5);
    assert.deepEqual(now(), ['on', '']);
    assert.equal(hid.asked, 0);
    hid.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    assert.deepEqual(now(), ['off', 'Your SpaceMouse was unplugged.']);
    hid.dispatchEvent(Object.assign(new Event('connect'), { device }));
    await wait(5);
    assert.equal(now()[0], 'on');
});

test('says what to do when it cannot be read', async () => {
    const press = async (options) => {
        const all = browser(options);
        all.mouse.attach(viewOf(), all.gone.signal);
        all.mouse.press();
        await wait(5);
        assert.equal(all.now()[0], 'off');
        return all;
    };
    assert.match((await press({ picks: [] })).now()[1], /No SpaceMouse was picked/);
    assert.match((await press({ picks: [new FakeDevice({ refuses: true })] })).now()[1], /udev/);
    assert.match((await press({ picks: [new FakeDevice({ refuses: true })], platform: 'Win32' })).now()[1], /Quit whatever else/);
    assert.match((await press({ platform: 'MacIntel' })).now()[1], /3DxWare.*Chrome and Edge/);
    // An ordinary mouse from the same maker isn't one.
    assert.match((await press({ picks: [new FakeDevice({ collections: [{ usagePage: 1, usage: 2 }] })] })).now()[1], /No SpaceMouse/);
    // The look for the driver outlasted the click, so it takes another.
    const mac = await press({ picks: [new FakeDevice()], platform: 'MacIntel', active: false });
    assert.match(mac.now()[1], /Press the button again/);
    mac.page.navigator.userActivation.isActive = true;
    mac.page.fetch = () => assert.fail('looked for the driver again');
    mac.mouse.press();
    await wait(5);
    assert.equal(mac.now()[0], 'on');
});

test('through the driver, where the browser cannot read one', async () => {
    const { page, mouse, gone, now } = browser({ platform: 'Win32', driver: true });
    const view = viewOf();
    mouse.attach(view, gone.signal);
    mouse.press();
    await wait(5);
    assert.equal(now()[0], 'on');
    assert.equal(page.kept.get('cad-spacemouse'), 'driver');
    const driver = FakeDriver.last;
    assert.ok(driver.updates().some(({ focus }) => focus === true));
    page.document.front = false;
    page.dispatchEvent(new Event('blur'));
    assert.equal(driver.updates().at(-1).focus, false);
    page.document.front = true;
    page.dispatchEvent(new Event('focus'));
    assert.ok(driver.updates().some(({ focus }) => focus === true));
    await driver.write('motion', true);
    assert.deepEqual(now(), ['on', '']);

    // It stops, and is found again when the page next comes to the front.
    driver.close();
    assert.match(now()[1], /stopped/);
    page.dispatchEvent(new Event('focus'));
    await wait(5);
    assert.equal(now()[0], 'on');
    assert.notEqual(FakeDriver.last, driver);
    mouse.press();
    assert.equal(FakeDriver.last.readyState, 3);
    assert.deepEqual(now(), ['off', '']);
});
