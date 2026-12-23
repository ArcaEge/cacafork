import { button, el } from '../dom.js';
import { connect } from './driver.js';
import { ask, FIT_BUTTON, known, read } from './hid.js';
import { isStill, move, pushOf } from './view.js';

export { leveller } from './view.js';

// A 3Dconnexion SpaceMouse moves the 3D view. There are two ways to read one:
// the browser itself (hid.js), and 3Dconnexion's driver (driver.js). Neither is
// touched until someone presses the button, as the browser then asks them
// whether the page may. After that it connects by itself, by the way that
// worked, until the button is pressed again.
//
// All the viewers on a page share one, and it moves the one last pointed at.

const KEY = 'cad-spacemouse';
// The driver also turns the cap into wheel turns, in programs it thinks don't
// know a SpaceMouse. They are dropped while it moves and this long after.
const QUIET = 150;
// How long to look for the driver: a Mac without it never says so. Longer where
// the browser can't tell whether it is still asking whether the page may.
const [LOOK, LOOK_LONGER, ASKING] = [5000, 15000, 60000];

const LOOKING = 'Looking for your SpaceMouse…';
const FOUND = 'SpaceMouse connected. Push, lift, tilt or twist the cap to move the view.';
const AGAIN = "3Dconnexion's driver isn't running. Press the button again to pick your SpaceMouse.";
const NOT_PICKED = 'No SpaceMouse was picked. Plug it in, then press the button again.';
const IN_USE = "The browser couldn't open your SpaceMouse. Quit whatever else is using it, then press the button again.";
const NOT_ALLOWED = "Linux doesn't let the browser open your SpaceMouse. Give your user access to it with a udev rule, then press the button again.";
const BLOCKED = "The browser keeps this page from 3Dconnexion's driver. Allow local network access in its settings for this site, then press the button again.";
const NO_DRIVER = "Couldn't reach 3Dconnexion's driver. Start or install 3DxWare, then press the button again.";
const ELSEWHERE = ' Chrome and Edge can do without it.';

// Which ways this browser has, the likeliest first. On a Mac the driver keeps
// the device from the browser, so it comes first there. There is no driver but
// for Windows and Macs, and none on an iPad, which says it is a Mac.
export function waysOf({ hid, userAgentData, platform = '', maxTouchPoints = 0 } = {}) {
    const system = userAgentData?.platform || platform;
    const mac = /^mac/i.test(system) && !(maxTouchPoints > 1);
    return [mac && 'driver', hid && 'hid', /^win/i.test(system) && 'driver'].filter(Boolean);
}

const why = (words) => Object.assign(new Error(words), { words });

// `page` is the window, or what a test gives in its place.
export function createSpaceMouse(page = globalThis) {
    const { document, navigator } = page;
    const ways = waysOf(navigator);
    const { hid } = navigator;
    const views = [];
    const told = new Set();
    let [state, words, link, looking] = ['off', '', null, null];
    let [push, frame, last, quietUntil, lost, skipDriver] = [null, 0, 0, 0, false, false];

    const saved = () => { try { return page.localStorage.getItem(KEY); } catch { return null; /* storage is off */ } };
    const save = (way) => { try { if (way) page.localStorage.setItem(KEY, way); else page.localStorage.removeItem(KEY); } catch { /* kept until the page closes */ } };
    const set = (to, say = '') => {
        [state, words] = [to, say];
        told.forEach((tell) => tell(state, words));
    };

    // The view to move: not while another program is in front, as the cap is
    // for that one then.
    const current = () => (document.hasFocus() && !document.hidden ? views.find((view) => view.element.clientWidth > 0) || null : null);
    const refocus = () => {
        const view = current();
        if (!view) push = null;
        link?.focus?.(Boolean(view));
    };
    function moving(on) {
        quietUntil = on ? Infinity : page.performance.now() + QUIET;
        if (on && words === FOUND) set(state);
    }

    // ---- read by the browser: the moves are worked out here ----
    function step(time) {
        frame = 0;
        const view = current();
        if (!push || !view) { moving(false); return; }
        // A page that was held up doesn't jump.
        const seconds = Math.min(0.1, Math.max(0, time - last) / 1000);
        last = time;
        move(view, push, seconds);
        view.redraw();
        frame = page.requestAnimationFrame(step);
    }
    function onAxes(axes) {
        const view = current();
        const pushed = view ? pushOf(axes) : null;
        push = pushed && !isStill(pushed) ? pushed : null;
        if (!push || frame) return;
        view.begin();
        moving(true);
        last = page.performance.now();
        frame = page.requestAnimationFrame(step);
    }
    async function openHid(asked) {
        let devices = await known(hid);
        if (!devices.length && asked) {
            // The click only counts for so long.
            if (navigator.userActivation && !navigator.userActivation.isActive) throw Object.assign(why(AGAIN), { again: true });
            devices = await ask(hid);
        }
        if (!devices.length) throw why(NOT_PICKED);
        try {
            return await read(devices, { onAxes, onButton: (number) => { if (number === FIT_BUTTON) current()?.fit(); } });
        } catch {
            throw why(/linux/i.test(navigator.userAgentData?.platform || navigator.platform) ? NOT_ALLOWED : IN_USE);
        }
    }

    // ---- through the driver ----
    async function openDriver(signal) {
        const limit = new AbortController();
        const timers = [];
        signal.addEventListener('abort', () => limit.abort(signal.reason), { signal: limit.signal });
        const allow = (ms) => timers.push(page.setTimeout(() => limit.abort(new Error('timeout')), ms));
        // Chrome asks whether the page may reach this computer's own programs.
        const permission = await navigator.permissions?.query({ name: 'loopback-network' }).catch(() => null);
        if (permission?.state === 'prompt') {
            allow(ASKING);
            permission.addEventListener('change', () => allow(LOOK), { once: true });
        } else allow(permission ? LOOK : LOOK_LONGER);
        let made = null;
        try {
            made = await connect({
                view: current,
                onMove: moving,
                onClose: () => {
                    if (!made || link !== made) return;
                    [link, lost] = [null, true];
                    set('off', "3Dconnexion's driver stopped.");
                },
                signal: limit.signal,
                page,
            });
            return made;
        } catch {
            throw why(permission?.state === 'denied' ? BLOCKED : NO_DRIVER + (hid ? '' : ELSEWHERE));
        } finally {
            timers.forEach((timer) => page.clearTimeout(timer));
        }
    }

    // `asked` is someone pressing the button, so the browser may ask them things
    // and what went wrong is said.
    async function start(asked) {
        const mine = looking = new AbortController();
        lost = false;
        set('working', asked ? LOOKING : '');
        let failure = null;
        const tries = asked ? ways.filter((way) => way !== 'driver' || !skipDriver) : ways.filter((way) => way === saved());
        skipDriver = false;
        for (const way of tries) {
            try {
                const made = await (way === 'hid' ? openHid(asked) : openDriver(mine.signal));
                if (mine.signal.aborted) { made.close(); return; }
                link = made;
                looking = null;
                save(way);
                refocus();
                set('on', asked ? FOUND : '');
                return;
            } catch (error) {
                if (mine.signal.aborted) return;
                skipDriver = Boolean(error.again);
                // What the browser itself says is nearer the mark.
                if (!failure || way === 'hid') failure = error;
            }
        }
        looking = null;
        set('off', asked ? failure?.words || NOT_PICKED : '');
    }
    function finish() {
        looking?.abort();
        looking = null;
        const old = link;
        link = null;
        push = null;
        old?.close();
        save(null);
        set('off');
    }

    let listening = false;
    function listen() {
        if (listening) return;
        listening = true;
        for (const event of ['focus', 'blur']) page.addEventListener(event, refocus);
        document.addEventListener('visibilitychange', refocus);
        // The driver started again, or the computer woke up.
        page.addEventListener('focus', () => { if (lost && saved() === 'driver' && !looking) start(false); });
        page.addEventListener('wheel', (event) => {
            if (page.performance.now() > quietUntil || !current()?.element.contains(event.target)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, { capture: true, passive: false });
        hid?.addEventListener('disconnect', ({ device }) => {
            if (!link?.has?.(device)) return;
            const old = link;
            [link, push] = [null, null];
            old.close();
            set('off', 'Your SpaceMouse was unplugged.');
        });
        hid?.addEventListener('connect', () => { if (!link && !looking && saved() === 'hid') start(false); });
    }

    return {
        ways,
        // Lets it move `view` until `signal` ends.
        attach(view, signal) {
            const front = () => {
                if (views[0] === view) return;
                views.splice(views.indexOf(view), 1);
                views.unshift(view);
                refocus();
            };
            listen();
            views.unshift(view);
            for (const event of ['pointerenter', 'pointerdown']) view.element.addEventListener(event, front, { signal });
            signal.addEventListener('abort', () => { views.splice(views.indexOf(view), 1); refocus(); });
            refocus();
            if (!link && !looking && saved()) start(false);
        },
        // Calls `tell(state, words)` now and whenever they change.
        watch(tell, signal) {
            told.add(tell);
            signal.addEventListener('abort', () => told.delete(tell));
            tell(state, words);
        },
        press: () => (link || looking ? finish() : start(true)),
    };
}

let shared = null;

// The button that connects it, for the toolbar of a 3D view, or null where the
// browser has no way to read one. What it has to say shows in `host`.
export function spaceMouseButton({ view, host, icon, signal }) {
    shared ||= createSpaceMouse();
    const mouse = shared;
    if (!mouse.ways.length) return null;
    const node = button('cad-tool cad-mouse', `<span class="cad-icon">${icon}</span>`, 'Connect a SpaceMouse');
    const note = el('p', 'cad-mouse-note');
    note.setAttribute('role', 'status');
    host.append(note);
    let hiding = 0;
    mouse.watch((state, words) => {
        node.setAttribute('aria-pressed', String(state === 'on'));
        node.classList.toggle('is-working', state === 'working');
        node.title = { on: 'Disconnect the SpaceMouse', working: 'Stop looking for a SpaceMouse' }[state] || 'Connect a SpaceMouse';
        node.setAttribute('aria-label', node.title);
        note.textContent = words;
        clearTimeout(hiding);
        // Long enough to read; what is still going on stays.
        if (words && state !== 'working') hiding = setTimeout(() => { note.textContent = ''; }, 12000);
    }, signal);
    signal.addEventListener('abort', () => clearTimeout(hiding));
    node.addEventListener('click', () => mouse.press());
    mouse.attach(view, signal);
    return node;
}
