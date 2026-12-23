import { affineOf, boundsOf, extentsOf, fovOf, frustumOf, hitOf, place } from './view.js';

// A SpaceMouse through 3Dconnexion's own driver, 3DxWare, for browsers that
// don't list one themselves, and on a Mac, where the driver keeps the device to
// itself. It runs a small server on this computer that web pages may use.
//
// 3Dconnexion's script for it can't be shipped with caca, as its licence
// doesn't go with the GPL. So this speaks to the server itself. What it says
// is written down in https://github.com/schwa/SpaceMouse (docs/protocol.md)
// and recorded in https://github.com/RmStorm/spacenav-ws: WAMP version 1, in
// which each message is a list that starts with its kind.
//
// The driver does the steering, with the settings someone has there. It asks
// for the camera as the cap is first moved, then says where it goes.

const HOST = '127.51.68.120';
const [WELCOME, PREFIX, CALL, RESULT, ERROR, SUBSCRIBE, EVENT] = [0, 1, 2, 3, 4, 5, 8];
// It looks at the cap when it is told the time: for every frame while the view
// moves, and else just often enough to notice.
const RESTING = 50;
const REFUSED = Symbol('refused');
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const flat = ({ camera }) => camera.isOrthographicCamera === true;
// What it may ask of a view. Anything else is refused, which it copes with.
const ANSWERS = {
    'view.affine': affineOf,
    'view.extents': (view) => (flat(view) ? extentsOf(view) : REFUSED),
    'view.frustum': (view) => (flat(view) ? REFUSED : frustumOf(view)),
    'view.fov': (view) => (flat(view) ? REFUSED : fovOf(view)),
    'view.perspective': (view) => !flat(view),
    'view.rotatable': () => true,
    // The ground, under what is drawn.
    'view.constructionPlane': (view) => [0, 1, 0, -boundsOf(view)[1]],
    'model.floorPlane': (view) => [0, 1, 0, -boundsOf(view)[1]],
    'model.extents': boundsOf,
    'selection.empty': () => true,
    coordinateSystem: () => IDENTITY,
    'views.front': () => IDENTITY,
};

// Connects, or fails if the driver isn't there. `view()` gives the view to
// move, or null; `onMove(moving)` says when it starts and stops.
export async function connect({ view, onMove = () => {}, onClose = () => {}, signal, page = globalThis }) {
    // Its port changes each time it starts.
    const found = await page.fetch(`https://${HOST}:8181/3dconnexion/nlproxy`, { signal, credentials: 'omit' });
    const { port } = await found.json();
    if (!Number.isInteger(port)) throw new Error('no port');
    signal?.throwIfAborted();
    const socket = new page.WebSocket(`wss://${HOST}:${port}`, 'wamp');

    const waiting = new Map();
    let [calls, closed, topic, focused, moving, inStep, frame, resting] = [0, false, '', false, false, false, 0, 0];
    // What it has said since the last frame, what it turns the view about (which
    // it may say before it starts), and the ray it is asking about.
    let said = null;
    let pivot = null;
    const ray = {};
    const say = (...message) => { if (socket.readyState === 1) socket.send(JSON.stringify(message)); };
    const call = (what, ...rest) => new Promise((resolve, reject) => {
        const id = `caca-${++calls}`;
        waiting.set(id, { resolve, reject });
        say(CALL, id, what, ...rest);
    });
    const tell = (what) => { if (topic) call('3dx_rpc:update', topic, what).catch(() => { /* an older driver keeps its own time */ }); };

    const apply = () => {
        const [now, change] = [view(), said];
        said = null;
        if (!now || !change) return false;
        place(now, { ...change, pivot });
        return true;
    };
    function tick(time) {
        frame = 0;
        if (closed) return;
        if (!inStep && apply()) view().redraw();
        if (!moving) return;
        tell({ frame: { time } });
        frame = page.requestAnimationFrame(tick);
    }
    const soon = () => { frame ||= page.requestAnimationFrame(tick); };

    function read(name) {
        const now = view();
        if (name === 'frame.timingSource') return 1;
        if (!now) return REFUSED;
        if (!inStep) apply();
        if (name === 'hit.lookat') return ray.from && ray.direction ? hitOf(now, ray.from, ray.direction) : null;
        return Object.hasOwn(ANSWERS, name) ? ANSWERS[name](now) : REFUSED;
    }
    function write(name, value) {
        switch (name) {
        case 'motion':
            if (moving === Boolean(value)) break;
            moving = Boolean(value);
            if (moving) view()?.begin();
            onMove(moving);
            soon();
            break;
        // The writes for one frame come between a number and 0.
        case 'transaction': inStep = value !== 0; if (!inStep && said) soon(); break;
        case 'view.affine': said = { ...said, affine: value }; soon(); break;
        case 'view.extents': said = { ...said, extents: value }; soon(); break;
        case 'pivot.position': pivot = value; break;
        case 'hit.lookfrom': ray.from = value; break;
        case 'hit.direction': ray.direction = value; break;
        case 'hit.aperture': case 'hit.selectionOnly': case 'pivot.visible': break;
        default: return REFUSED;
        }
        return null;
    }
    // Its questions come as calls inside events.
    function answer([kind, id, what, , name, value]) {
        if (kind !== CALL) return;
        let result = REFUSED;
        try {
            if (what === 'self:read') result = read(name);
            else if (what === 'self:update') result = write(name, value);
        } catch (error) {
            console.warn(`SpaceMouse: ${name}: ${error.message}`);
        }
        if (result === REFUSED) say(ERROR, id, `${what}#generic`, `${name} unknown property`);
        else say(RESULT, id, result);
    }

    const still = () => {
        if (moving) onMove(false);
        moving = false;
        inStep = false;
    };
    const over = () => {
        if (closed) return;
        closed = true;
        clearInterval(resting);
        for (const { reject } of waiting.values()) reject(new Error('closed'));
        waiting.clear();
        still();
        socket.close();
        onClose();
    };
    const welcomed = new Promise((resolve, reject) => {
        socket.addEventListener('message', ({ data }) => {
            let message;
            try { message = JSON.parse(data); } catch { return; }
            const [kind, id, ...rest] = message;
            if (kind === WELCOME) resolve();
            else if (kind === EVENT && Array.isArray(rest[0])) answer(rest[0]);
            else if (kind === RESULT) { waiting.get(id)?.resolve(rest[0]); waiting.delete(id); }
            else if (kind === ERROR) { waiting.get(id)?.reject(new Error(rest[1])); waiting.delete(id); }
        });
        socket.addEventListener('close', () => { reject(new Error('closed')); over(); });
        socket.addEventListener('error', () => { reject(new Error('refused')); over(); });
        signal?.addEventListener('abort', () => { reject(signal.reason); over(); });
    });
    await welcomed;
    say(PREFIX, '3dx_rpc', `wss://${HOST}/3dconnexion#`);
    say(PREFIX, '3dconnexion', `wss://${HOST}/3dconnexion`);
    say(PREFIX, 'self', 'caca://viewer');
    const { connexion } = await call('3dx_rpc:create', '3dconnexion:3dmouse', '0.8.1');
    const { instance } = await call('3dx_rpc:create', '3dconnexion:3dcontroller', connexion, { version: 0.8, name: 'caca', rowMajorOrder: false });
    topic = `3dconnexion:3dcontroller/${instance}`;
    say(SUBSCRIBE, topic);
    tell({ frame: { timingSource: 1 } });

    return {
        // Whether the cap is for this page now. The driver has other programs
        // to steer.
        focus(on) {
            if (closed || on === focused) return;
            focused = on;
            tell({ focus: on });
            clearInterval(resting);
            if (!on) still();
            else resting = setInterval(() => { if (!moving) tell({ frame: { time: page.performance.now() } }); }, RESTING);
        },
        close: over,
    };
}
