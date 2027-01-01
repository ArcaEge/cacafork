// Moves a few numbers to others over a fraction of a second, for a view that
// zooms by itself. Where they are going can change on the way, as it does under
// a slider, and they go on from there at the speed they have.

// About how long it takes to get most of the way, in seconds.
const TIME = 0.15;
// How near is there.
const CLOSE = 5e-4;

// `page` is the window, or a test's own.
export function easer({ page = globalThis } = {}) {
    let now = null;
    let speeds = [];
    let [end, show] = [[], null];
    // A number that is no longer this one has been stopped.
    let run = 0;

    // A spring that doesn't swing past.
    function step(seconds) {
        const pull = 2 / TIME;
        const x = pull * seconds;
        const fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x ** 3);
        now = now.map((value, k) => {
            const off = value - end[k];
            const pace = (speeds[k] + pull * off) * seconds;
            speeds[k] = (speeds[k] - pull * pace) * fade;
            return end[k] + (off + pace) * fade;
        });
    }
    function finish() {
        if (!now) return;
        now = null;
        run++;
        show(end, true);
    }

    return {
        get on() { return Boolean(now); },
        // Goes to `to`, from `from` unless it is on its way already.
        // `draw(numbers, last)` is called at once and then on each frame.
        go(from, to, draw) {
            [end, show] = [to, draw];
            if (now) { show(now, false); return; }
            now = [...from];
            speeds = from.map(() => 0);
            show(now, false);
            const id = ++run;
            let before = page.performance.now();
            const frame = () => {
                if (id !== run) return;
                const time = page.performance.now();
                step((time - before) / 1000);
                before = time;
                if (now.every((value, k) => Math.abs(value - end[k]) < CLOSE * Math.max(1, Math.abs(end[k])) && Math.abs(speeds[k]) < CLOSE * 20 * Math.max(1, Math.abs(end[k])))) { finish(); return; }
                show(now, false);
                page.requestAnimationFrame(frame);
            };
            page.requestAnimationFrame(frame);
        },
        // Leaves it where it is, or has it there at once.
        stop() { now = null; run++; },
        finish,
    };
}
