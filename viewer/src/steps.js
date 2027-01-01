// What was done and can be taken back, whatever kind of thing each was: one list,
// so that Ctrl+Z goes through them in the order they happened.
//
// A step is { undo(), redo() }. Either says whether it changed anything: one that
// didn't, as what it was about is gone or has been put back since, is dropped.
export function steps() {
    const [done, undone] = [[], []];
    const go = (from, to, how) => {
        while (from.length) {
            const one = from.pop();
            if (!one[how]()) continue;
            to.push(one);
            return true;
        }
        return false;
    };
    return {
        add(step) {
            done.push(step);
            undone.length = 0;
        },
        // Whether there was one.
        undo: () => go(done, undone, 'undo'),
        redo: () => go(undone, done, 'redo'),
    };
}

// Things that were shown or hidden together, as a step: `all` are { show(on), isOn(),
// was }, with `was` how it was before, and `after()` is told once they are changed.
export function shownStep(all, on, after = () => {}) {
    const turn = (wanted) => {
        const wrong = all.filter((one) => one.isOn() !== wanted(one));
        for (const one of wrong) one.show(wanted(one));
        if (wrong.length) after();
        return wrong.length > 0;
    };
    return { undo: () => turn((one) => one.was), redo: () => turn(() => on) };
}
