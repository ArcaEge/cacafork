// Where parts that were moved are and were, for undoing a move, doing it again
// and putting everything back.
//
// `offset(object)` is how far something else has pushed a part (the exploded
// view), or null. That stays on, as it is no move.
export function moves({ offset = () => null } = {}) {
    // Where each part was before its first move.
    const home = new Map();
    const [done, undone] = [[], []];
    let before = null;

    const poseOf = (object) => {
        const position = object.position.clone();
        const off = offset(object);
        if (off) position.sub(off);
        return { position, quaternion: object.quaternion.clone() };
    };
    const now = () => new Map([...home.keys()].map((object) => [object, poseOf(object)]));
    function put(poses) {
        for (const [object, start] of home) {
            const { position, quaternion } = poses.get(object) || start;
            object.position.copy(position);
            const off = offset(object);
            if (off) object.position.add(off);
            object.quaternion.copy(quaternion);
        }
    }
    const isSame = (a, b) => a.position.distanceToSquared(b.position) < 1e-18 && Math.abs(a.quaternion.dot(b.quaternion)) > 1 - 1e-12;
    // (One that wasn't known of yet was where it started.)
    const changed = (a, b) => [...home].filter(([object, start]) => !isSame(a.get(object) || start, b.get(object) || start)).map(([object]) => object);

    function keep(from) {
        const to = now();
        const objects = changed(from, to);
        if (!objects.length) return;
        done.push({ from, to, objects });
        undone.length = 0;
    }
    // Goes one step back or on, past those of parts that are no longer drawn
    // (bodies of a step that the timeline has left). Whether there was one.
    function step(list, other, side) {
        while (list.length) {
            const one = list.pop();
            if (!one.objects.some((object) => object.parent)) continue;
            other.push(one);
            put(one[side]);
            return true;
        }
        return false;
    }
    return {
        // A move starts, of these parts and whatever else `touch` is told of.
        begin() { before = now(); },
        touch(object) { if (!home.has(object)) home.set(object, poseOf(object)); },
        end() {
            if (before) keep(before);
            before = null;
        },
        // Whether a part is anywhere else than where it started.
        get any() { return changed(new Map(), now()).length > 0; },
        reset() {
            const from = now();
            put(new Map());
            keep(from);
        },
        undo: () => step(done, undone, 'from'),
        redo: () => step(undone, done, 'to'),
    };
}
