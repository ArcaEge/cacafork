// Whole surfaces and edges, for what the pointer is on. A file can have one in several
// faces: many programs keep a cylinder as two halves, and a mesh (STL, 3MF, ...)
// has each flat side of its round faces as one of its own. The edges of those
// come in as many pieces.

// Sides of a mesh that meet at less than this go on smoothly. Where they meet
// at more unc draws an edge.
const SMOOTH = Math.cos(Math.PI / 6);
// What lies within a degree or so of this is flat.
const FLAT = 0.9997;
// A round face's sides are about as wide as each other, and a flat face that
// runs into it is mostly wider than so many of them.
const WIDER = 2.5;
// A mesh of more triangles than this stays as it is: looking through it would
// hold the page up. So does a surface of more, which would take as long to light.
const MOST = 200_000;
const MOST_LIT = 60_000;

// Which part, by where each starts, the `k`th thing is in.
export function partAt(starts, k) {
    let [low, high] = [0, starts.length - 1];
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (starts[middle] <= k) low = middle; else high = middle - 1;
    }
    return low;
}

// One number for where a corner is, to a ten-thousandth of a millimetre, as
// two faces that meet can differ in the last bit. `list` has centimetres.
export const placeOf = (list, k) => Math.round(list[k] * 1e5) * 0.7548776662466927 + Math.round(list[k + 1] * 1e5) * 0.5698402909980532 + Math.round(list[k + 2] * 1e5) * 0.4301597090019468;

const near = (a, b, room) => Math.abs(a - b) <= room;
// Whether two exact surfaces, as unc gives them, are parts of one.
function isSame(one, two) {
    if (!one || one.kind !== two?.kind || one.kind === 'plane' || one.kind === 'spline') return false;
    const size = Math.max(1, Math.abs(one.radius || one.major || 0));
    const room = size * 1e-4;
    for (const key of ['radius', 'major', 'minor']) if (one[key] !== undefined && !near(one[key], two[key], room)) return false;
    if (one.angle !== undefined && !near(Math.abs(one.angle), Math.abs(two.angle), 1e-2)) return false;
    if (!one.point || !two.point) return false;
    const between = one.point.map((value, k) => two.point[k] - value);
    if (one.kind === 'sphere') return Math.hypot(...between) <= room;
    if (!one.axis || !two.axis) return false;
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (Math.abs(dot(one.axis, two.axis)) < 1 - 1e-7) return false;
    // (Any point of an axis will do for a cylinder or cone.)
    const along = dot(between, one.axis);
    const off = one.kind === 'torus' ? between : between.map((value, k) => value - along * one.axis[k]);
    return Math.hypot(...off) <= room;
}

// `corners` are a body's triangles and `faceStarts` where each of its faces
// starts in them, `edges` and `edgeStarts` its curves likewise, and `known` what
// its faces are exactly, where that is known. Gives { facesWith(face),
// isSeam(curve), curvesWith(curve) }: the faces of the surface that one is in,
// whether a curve only divides one, and the curves of the edge that one is in,
// one after the other, as { curve, backwards }.
export function wholeSurfaces({ corners, faceStarts, edges = null, edgeStarts = null, known = null }) {
    const count = faceStarts.length;
    const alone = { facesWith: (face) => [face], isSeam: () => false, curvesWith: (curve) => [{ curve, backwards: false }] };
    const triangles = corners.length / 9;
    if (count < 2 || triangles > MOST) return alone;
    const isMesh = !known?.some((one) => one && one.kind !== 'plane');

    const into = Int32Array.from({ length: count }, (_, k) => k);
    const rootOf = (face) => {
        while (into[face] !== face) { into[face] = into[into[face]]; face = into[face]; }
        return face;
    };
    const join = (one, two) => { const [a, b] = [rootOf(one), rootOf(two)]; into[Math.max(a, b)] = Math.min(a, b); };

    const ids = new Map();
    const idOf = (list, k) => {
        const place = placeOf(list, k);
        let id = ids.get(place);
        if (id === undefined) { id = ids.size; ids.set(place, id); }
        return id;
    };
    const most = triangles * 3 + (edges?.length || 0) / 3 + 1;
    const sideOf = (a, b) => Math.min(a, b) * most + Math.max(a, b);

    const normalOf = (t) => {
        const k = t * 9;
        const [ax, ay, az] = [corners[k + 3] - corners[k], corners[k + 4] - corners[k + 1], corners[k + 5] - corners[k + 2]];
        const [bx, by, bz] = [corners[k + 6] - corners[k], corners[k + 7] - corners[k + 1], corners[k + 8] - corners[k + 2]];
        const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const size = Math.hypot(...normal);
        return size ? [normal[0] / size, normal[1] / size, normal[2] / size, size] : [0, 0, 0, 0];
    };
    const turn = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const endOf = (face) => (face + 1 < count ? faceStarts[face + 1] : triangles);

    const seams = new Set();
    const curves = besideCurves();
    if (isMesh) joinSides(); else joinHalves();
    const linked = joinCurves();

    function curveEnd(curve) { return curve + 1 < edgeStarts.length ? edgeStarts[curve + 1] : edges.length / 6; }
    // The curves, each with the faces on either side of it: [face, triangle][].
    function besideCurves() {
        const curves = new Map();
        for (let curve = 0; edges && curve < (edgeStarts?.length || 0); curve++) {
            const k = ((edgeStarts[curve] + curveEnd(curve)) >> 1) * 6;
            if (k + 5 < edges.length) curves.set(sideOf(idOf(edges, k), idOf(edges, k + 3)), { curve, on: [] });
        }
        for (let face = 0; face < count; face++) {
            for (let t = faceStarts[face]; t < endOf(face); t++) {
                const three = [0, 3, 6].map((k) => ids.get(placeOf(corners, t * 9 + k)));
                for (let side = 0; side < 3; side++) {
                    const [a, b] = [three[side], three[(side + 1) % 3]];
                    if (a !== undefined && b !== undefined) curves.get(sideOf(a, b))?.on.push([face, t]);
                }
            }
        }
        return [...curves.values()].filter(({ on }) => on.length === 2);
    }

    // Faces on either side of a curve that are the same exact surface.
    function joinHalves() {
        for (const { curve, on } of curves) {
            const [[one, s], [two, t]] = on;
            // (Two cones can meet at their wide ends.)
            if ((one !== two && !isSame(known[one], known[two])) || turn(normalOf(s), normalOf(t)) < SMOOTH) continue;
            join(one, two);
            seams.add(curve);
        }
    }

    // A mesh's flat faces that go on smoothly and are about as wide.
    function joinSides() {
        const normals = Array.from({ length: count }, (_, face) => {
            let best = [0, 0, 0, 0];
            for (let t = faceStarts[face]; t < endOf(face); t++) {
                const normal = normalOf(t);
                if (normal[3] > best[3]) best = normal;
            }
            // (None for a face that isn't flat, which is whole as it is.)
            for (let t = faceStarts[face]; t < endOf(face); t++) {
                const normal = normalOf(t);
                if (normal[3] > best[3] * 1e-6 && turn(normal, best) < FLAT) return null;
            }
            return best;
        });
        // How far a face goes from the line that two of its corners are on.
        const widthFrom = (face, p, q) => {
            const way = [0, 1, 2].map((axis) => corners[q + axis] - corners[p + axis]);
            const long = Math.hypot(...way) || 1;
            const [from, to] = [faceStarts[face] * 3, endOf(face) * 3];
            const step = Math.ceil((to - from) / 300);
            let widest = 0;
            for (let v = from; v < to; v += step) {
                const [x, y, z] = [0, 1, 2].map((axis) => corners[v * 3 + axis] - corners[p + axis]);
                widest = Math.max(widest, Math.hypot(y * way[2] - z * way[1], z * way[0] - x * way[2], x * way[1] - y * way[0]) / long);
            }
            return widest;
        };
        const drawn = new Set();
        for (let k = 0; edges && k + 5 < edges.length; k += 6) drawn.add(sideOf(idOf(edges, k), idOf(edges, k + 3)));
        const sides = new Map();
        for (let face = 0; face < count; face++) {
            for (let t = faceStarts[face]; t < endOf(face); t++) {
                const three = [0, 3, 6].map((k) => idOf(corners, t * 9 + k));
                for (let side = 0; side < 3; side++) {
                    const key = sideOf(three[side], three[(side + 1) % 3]);
                    const [p, q] = [t * 9 + side * 3, t * 9 + ((side + 1) % 3) * 3];
                    const other = sides.get(key);
                    if (other === undefined) { sides.set(key, face); continue; }
                    if (other === face || !normals[other] || !normals[face] || drawn.has(key) || rootOf(other) === rootOf(face) || turn(normals[other], normals[face]) < SMOOTH) continue;
                    const [one, two] = [widthFrom(other, p, q), widthFrom(face, p, q)];
                    if (Math.max(one, two) <= Math.min(one, two) * WIDER) join(other, face);
                }
            }
        }
    }

    // Curves that go on smoothly between the same two surfaces. Gives what comes
    // after each end of a curve, by twice its number and 1 more for its far end.
    function joinCurves() {
        const ends = new Map();
        for (const { curve, on } of curves) {
            if (seams.has(curve)) continue;
            const [one, two] = on.map(([face]) => rootOf(face));
            const pair = Math.min(one, two) * count + Math.max(one, two);
            for (const [k, from, to] of [[0, edgeStarts[curve] * 6, 3], [1, curveEnd(curve) * 6 - 3, -3]]) {
                const way = [0, 1, 2].map((axis) => edges[from + to + axis] - edges[from + axis]);
                const long = Math.hypot(...way) || 1;
                const key = `${idOf(edges, from)} ${pair}`;
                if (!ends.has(key)) ends.set(key, []);
                ends.get(key).push({ end: curve * 2 + k, way: way.map((value) => value / long) });
            }
        }
        const linked = new Map();
        for (const here of ends.values()) {
            if (here.length !== 2 || turn(here[0].way, here[1].way) > -SMOOTH) continue;
            linked.set(here[0].end, here[1].end);
            linked.set(here[1].end, here[0].end);
        }
        return linked;
    }
    const chains = new Map();
    function chainOf(curve) {
        // Back to where it starts, or once round.
        let first = curve * 2;
        for (let before = linked.get(first); before !== undefined && before >> 1 !== curve; before = linked.get(first)) first = before ^ 1;
        const chain = [];
        for (let at = first; at !== undefined; at = linked.get(at ^ 1)) {
            if (chain.length && at === first) break;
            chain.push({ curve: at >> 1, backwards: Boolean(at & 1) });
        }
        return chain;
    }

    const groups = new Map();
    for (let face = 0; face < count; face++) {
        const root = rootOf(face);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(face);
    }
    return {
        facesWith(face) {
            const faces = groups.get(rootOf(face));
            const size = faces.reduce((sum, one) => sum + endOf(one) - faceStarts[one], 0);
            return size > MOST_LIT ? [face] : faces;
        },
        isSeam: (curve) => seams.has(curve),
        curvesWith(curve) {
            if (!chains.has(curve)) {
                const chain = chainOf(curve);
                for (const one of chain) chains.set(one.curve, chain);
            }
            return chains.get(curve);
        },
    };
}

// The same for a body that is drawn, as bodyObject gave its mesh, worked out
// once for as long as its corners and what is known of it stay.
const made = new WeakMap();
export function surfacesOn(mesh) {
    const { faceStarts, surfaces, found } = mesh.userData;
    const corners = mesh.geometry.attributes.position.array;
    const last = made.get(corners);
    if (last && last.surfaces === surfaces && last.found === found) return last.whole;
    const line = mesh.parent?.children.find((one) => one.isLineSegments);
    const known = found?.map((one, k) => surfaces?.[k] || one) || surfaces;
    const whole = wholeSurfaces({ corners, faceStarts, edges: line?.geometry.attributes.position.array, edgeStarts: line?.userData.starts, known });
    made.set(corners, { surfaces, found, whole });
    return whole;
}
