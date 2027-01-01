import { Clipper, EndType, FillRule, JoinType } from 'clipper2-ts';

// Cuts some shapes out of others.

const SCALE = 100_000;
const TOLERANCE = 0.005 * SCALE;
const MARGIN = 0.01 * SCALE;

const toPath = (pts, closed) => {
    const n = closed && pts.length >= 4 && pts[0] === pts[pts.length - 2] && pts[1] === pts[pts.length - 1] ? pts.length - 2 : pts.length;
    const out = [];
    for (let i = 0; i < n; i += 2) out.push({ x: Math.round(pts[i] * SCALE), y: Math.round(pts[i + 1] * SCALE) });
    return out;
};

const fromPath = (path) => {
    const out = new Float64Array(path.length * 2);
    for (let i = 0; i < path.length; i++) {
        out[i * 2] = path[i].x / SCALE;
        out[i * 2 + 1] = path[i].y / SCALE;
    }
    return out;
};

const disk = (x, y, r) => {
    const path = Clipper.ellipse(
        { x: Math.round(x * SCALE), y: Math.round(y * SCALE) },
        Math.max(r * SCALE, 1),
        Math.max(r * SCALE, 1),
        Math.max(16, Math.min(256, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - TOLERANCE / Math.max(r * SCALE, 1)))))),
    );
    return Clipper.isPositive(path) ? path : Clipper.reversePath(path);
};

// A filled area's rings, holes included, as clean paths.
const area = (rings) =>
    Clipper.union(
        rings.filter((r) => r.length >= 6).map((r) => toPath(r, true)),
        FillRule.EvenOdd,
    );

// Shapes grown by a distance each, grouped so one offset call handles every line of the same reach.
class Grower {
    ready = [];
    #lines = new Map();
    #areas = new Map();

    #group(map, d) {
        const key = Math.round(d * SCALE);
        let paths = map.get(key);
        if (!paths) map.set(key, (paths = []));
        return paths;
    }

    add(shape, d) {
        if (shape.t === 'circle') {
            if (shape.w <= 0) this.ready.push(disk(shape.x, shape.y, shape.r + d));
            else {
                this.ready.push(disk(shape.x, shape.y, shape.r + shape.w / 2 + d));
                const inner = shape.r - shape.w / 2 - d;
                if (inner > 0) this.ready.push(Clipper.reversePath(disk(shape.x, shape.y, inner)));
            }
        } else if (shape.t === 'line') {
            if (shape.pts.length < 2) return;
            const reach = Math.max(shape.w, 0.000001) / 2 + d;
            if (reach <= 0) return;
            if (shape.pts.length === 2) this.ready.push(disk(shape.pts[0], shape.pts[1], reach));
            else this.#group(this.#lines, reach).push(toPath(shape.pts, false));
        } else this.#group(this.#areas, d).push(...area(shape.rings));
    }

    paths() {
        const out = [...this.ready];
        for (const [d, paths] of this.#lines) out.push(...Clipper.inflatePaths(paths, Math.max(d, 1), JoinType.Round, EndType.Round, 2, TOLERANCE));
        for (const [d, paths] of this.#areas)
            out.push(...(d === 0 ? Clipper.union(paths, FillRule.NonZero) : Clipper.inflatePaths(paths, d, JoinType.Round, EndType.Polygon, 2, TOLERANCE)));
        return out;
    }
}

// A shape's outline, holes included, as paths to cut with.
export function outlineOf(shape) {
    const grower = new Grower();
    grower.add(shape, 0);
    return grower.paths();
}

// What is left of some shapes once others are cut out of them, as one filled shape.
export function cutAway(shapes, cuts) {
    return cutOut(shapes, cuts.map(outlineOf));
}

// The part of some paths that is in a box. (A path all the way around it comes back as the box, whichever way the path
// went, and the way it goes is what tells a hole.)
const within = (box, paths) =>
    paths.flatMap((path) => {
        const positive = Clipper.isPositive(path);
        return Clipper.rectClip(box, path).map((piece) => (Clipper.isPositive(piece) === positive ? piece : Clipper.reversePath(piece)));
    });

// The same, for cuts given as outlines. Only as much of each as is over the shapes is looked at, since one can go
// across thousands of them. Null where nothing is left.
export function cutOut(shapes, outlines) {
    const kept = Clipper.union(shapes.flatMap(outlineOf), FillRule.NonZero);
    if (!kept.length) return null;
    const { left, top, right, bottom } = Clipper.getBounds(kept.flat());
    const around = { left: left - MARGIN, top: top - MARGIN, right: right + MARGIN, bottom: bottom + MARGIN };
    const cuts = outlines.flatMap((paths) => within(around, paths));
    const rest = Clipper.difference(kept, cuts, FillRule.NonZero);
    return rest.length ? { t: 'poly', rings: rest.map(fromPath) } : null;
}
