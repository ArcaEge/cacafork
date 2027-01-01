import { steps } from './steps.js';

// Where parts that were moved are and were, for undoing a move, doing it again
// and putting everything back.
//
// `offset(object)` is how far something else has pushed a part (the exploded
// view), or null. That stays on, as it is no move. `past` is what the moves are
// kept in (steps.js), and `placed()` is told when one was undone or done again.
export function moves({ offset = () => null, past = steps(), placed = () => {} } = {}) {
    // Where each part was before its first move.
    const home = new Map();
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
        // One of parts that are no longer drawn (bodies of a step that the
        // timeline has left) is passed over.
        const go = (poses) => {
            if (!objects.some((object) => object.parent)) return false;
            put(poses);
            placed();
            return true;
        };
        past.add({ undo: () => go(from), redo: () => go(to) });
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
        undo: past.undo,
        redo: past.redo,
    };
}
