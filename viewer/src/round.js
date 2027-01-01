import * as unc from '@arcaege/unc';
import { bodyOf, roundObjects } from './objects.js';

// Round faces come with some 24 flat sides a turn, and a shaft drawn so can
// seem to touch a hole that it has room in. unc puts in more sides where they
// are needed (an older one doesn't). That takes a while in a big design, so what
// isn't done at once is done bit by bit with the design on screen.

// How long the page is held up, in milliseconds: when bodies are drawn, and for
// each bit after that.
const FIRST = 120;
const BIT = 12;
// How often what is round by then is drawn meanwhile.
const OFTEN = 300;
// How many triangles a design may get more, which is about 200 MB. A phone or
// tablet, which don't say how much memory they have, get fewer.
const ROOM = 1_500_000;
const ROOM_SMALL = 300_000;
// One body gets no more than so many times its own, and a few.
const TIMES = 8;
const FEW = 20_000;

// From so many triangles on, faces that are no cylinder, cone, ball or ring are
// rounded less (0.03 mm), so that there is room for the holes and shafts.
const BIG = 300_000;
const LOOSE = 0.003;

function roomHere() {
    const { deviceMemory: memory, maxTouchPoints: touches = 0 } = globalThis.navigator || {};
    return memory < 4 || (memory === undefined && touches > 1) ? ROOM_SMALL : ROOM;
}

// { take(objects, shown), stop() }. `take` rounds these (what bodyObject gave)
// after any that still wait, those that `shown(object)` says are seen first.
// `redraw()` is called now and then while some have to wait, and `done()` when
// the last of those is round. `stop` lets go of them all, for others.
export function rounding({ redraw, done, rounded = unc.rounded, room = roomHere(), now = () => performance.now() }) {
    let waiting = [];
    let timer = null;
    let left = room;
    let size = 0;
    let seen = 0;

    // Goes on for so long, and gives whether all is done. Copies of one body
    // are done together, as they share its corners.
    function work(long) {
        const until = now() + long;
        // (One at least, however long the page took to get here.)
        for (let any = false; waiting.length && left > 0 && (!any || now() < until); any = true) {
            const { body, objects } = waiting.shift();
            const own = body.triangles.length / 9;
            const most = own + Math.min(left, own * (TIMES - 1) + FEW);
            left -= roundObjects(body, objects, (one, exactly = most) => rounded(one, { most: exactly, ...(size > BIG ? { freeform: LOOSE } : {}) }));
        }
        if (left <= 0) waiting = [];
        return !waiting.length;
    }
    function later() {
        timer = setTimeout(() => {
            timer = null;
            if (work(BIT)) { done(); return; }
            if (now() - seen > OFTEN) { redraw(); seen = now(); }
            later();
        });
    }
    return {
        take(objects, shown = () => true) {
            if (!rounded) return;
            const groups = new Map();
            for (const object of objects) {
                const body = bodyOf(object);
                if (!body?.normals) continue;
                if (!groups.has(body)) {
                    groups.set(body, { body, objects: [], shown: false });
                    size += body.triangles.length / 9;
                }
                const group = groups.get(body);
                group.objects.push(object);
                group.shown ||= shown(object);
            }
            const late = timer !== null;
            waiting = [...waiting, ...groups.values()].sort((a, b) => b.shown - a.shown);
            seen = now();
            if (late) return;
            if (!work(FIRST)) later();
        },
        stop() { clearTimeout(timer); timer = null; waiting = []; [left, size] = [room, 0]; },
    };
}
