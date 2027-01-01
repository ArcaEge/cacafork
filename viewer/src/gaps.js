import * as THREE from 'three';
import { measure } from '@arcaege/unc';
import { button, decorate, el } from './dom.js';
import { grouped, vector } from './text.js';

// The gap check: how far apart parts are where they face each other, to see at a
// glance whether they fit. unc measures them. This shows them see-through, with
// what is close in colour and labels in the view: all that is shown, one part
// with those around it, or two or more by themselves, with a label at each side.

// Less than this either way, in centimetres, is no gap: it rounds to 0.00 mm.
const NONE = 0.0005;
// What each colour stands for: gaps under `below`, in centimetres, from the one
// before. Wider ones keep the part's own colour.
const BANDS = [
    { name: 'overlap', below: -NONE, label: '< 0' },
    { name: 'touching', below: NONE, label: '0' },
    { name: 'tight', below: 0.01, label: '< 0.1' },
    { name: 'close', below: 0.03, label: '< 0.3' },
    { name: 'loose', below: 0.05, label: '< 0.5 mm' },
];
const WIDEST = BANDS[BANDS.length - 1].below;
// Half a hundredth of a millimetre, so that a gap that reads 0.30 mm is coloured
// as one.
const HAIR = 5e-4;
// Sides further apart than this (5 mm), or than so many times the tightest,
// aren't about how the two fit.
const FAR = 0.5;
const TIMES = 4;
// The most sides of two parts that have labels, and the most labels at once.
const MOST = 12;
const LABELS = 40;
// How near to each other in the view, in pixels, one label does for two gaps
// that read the same.
const SAME = 70;
// The most that is listed for screen readers.
const LISTED = 200;
// How often what is found is drawn meanwhile, in milliseconds, and less often
// the longer it takes: a share of the time that it has been going.
const OFTEN = 250;
const SELDOM = 0.08;

const ends = BANDS.map(({ below }) => below - (below > NONE ? HAIR : 0));
const LAST = ends[ends.length - 1];
export const bandOf = (gap) => BANDS[ends.findIndex((end) => gap < end)]?.name || null;

// A gap in words: less than 0 where they overlap.
export function gapText(gap) {
    return Math.abs(gap) < NONE ? '0 mm' : `${gap < 0 ? '-' : ''}${grouped(Math.abs(gap) * 10, 2)} mm`;
}
// The tightest and the widest of a side, or only the one where they are alike.
export function rangeText(least, most) {
    const [one, two] = [gapText(least), gapText(most)];
    return one === two ? one : `${one.replace(/ mm$/, '')} to ${two}`;
}

// What a direction in the view's own axes is called, as on the view cube.
export function sideName([x, y, z]) {
    const words = [[y, 'top', 'bottom'], [z, 'front', 'back'], [x, 'right', 'left']]
        .filter(([v]) => Math.abs(v) > 0.38).map(([v, up, down]) => (v > 0 ? up : down)).join(' ');
    return words.replace(/^./, (c) => c.toUpperCase());
}

// The sides worth listing: those about as near as the parts fit, and how many
// are left out.
export function nearSides(sides) {
    const reach = Math.max(FAR, (sides[0]?.smallest.gap || 0) * TIMES);
    const near = sides.filter(({ smallest }) => smallest.gap <= reach).slice(0, MOST);
    return { near, left: sides.length - near.length };
}

const vertexShader = /* glsl */`
attribute float gap;
varying float vGap;
varying vec3 vPlace;
#include <clipping_planes_pars_vertex>
void main() {
    vGap = gap;
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
    vPlace = mvPosition.xyz;
    // Where a face is near several parts, the tightest of them is on top: a hair
    // closer to the eye, straight along the way there.
    float up = clamp(1.0 - gap / ${WIDEST.toFixed(3)}, 0.0, 1.5) * 8e-4;
    if (isOrthographic) gl_Position.z -= up * 0.1 * gl_Position.w;
    else gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - up), 1.0);
}`;
const fragmentShader = /* glsl */`
uniform vec3 colours[${BANDS.length}];
uniform float ends[${BANDS.length}];
varying float vGap;
varying vec3 vPlace;
#include <clipping_planes_pars_fragment>
void main() {
    #include <clipping_planes_fragment>
    if (vGap >= ends[${BANDS.length - 1}]) discard;
    vec3 colour = colours[${BANDS.length - 1}];
    for (int k = ${BANDS.length - 2}; k >= 0; k--) if (vGap < ends[k]) colour = colours[k];
    // A little light from the eye, so that the shape can be told.
    vec3 facing = normalize(cross(dFdx(vPlace), dFdy(vPlace)));
    gl_FragColor = vec4(colour * (0.62 + 0.38 * abs(facing.z)), 1.0);
    #include <colorspace_fragment>
}`;

// Triangles, each a list of { points, gaps }, as places that they share: x, y, z
// and the gap of each, and which three are a triangle's. A big assembly has
// millions, and this takes half the memory.
export function shared(lists) {
    const count = lists.reduce((sum, { gaps }) => sum + gaps.length, 0);
    const places = new Float32Array(count * 4);
    const bits = new Uint32Array(places.buffer);
    const corners = new Uint32Array(count);
    // Where a place is in the list, one more than that, by its own bits.
    const mask = 2 ** Math.ceil(Math.log2(count * 1.5 + 1)) - 1;
    const table = new Uint32Array(mask + 1);
    let used = 0;
    let at = 0;
    for (const { points, gaps } of lists) {
        for (let k = 0; k < gaps.length; k++) {
            const to = used * 4;
            // (Adding 0 makes -0 the same as 0.)
            for (let m = 0; m < 3; m++) places[to + m] = points[k * 3 + m] + 0;
            places[to + 3] = gaps[k] + 0;
            let slot = 0;
            for (let m = 0; m < 4; m++) slot = Math.imul(slot ^ bits[to + m] ^ (bits[to + m] >>> 15), 0x9e3779b1);
            slot = (slot ^ (slot >>> 16)) & mask;
            for (;; slot = (slot + 1) & mask) {
                const one = table[slot];
                if (!one) { table[slot] = ++used; corners[at++] = used - 1; break; }
                const from = (one - 1) * 4;
                if (bits[from] === bits[to] && bits[from + 1] === bits[to + 1] && bits[from + 2] === bits[to + 2] && bits[from + 3] === bits[to + 3]) { corners[at++] = one - 1; break; }
            }
        }
    }
    return { places: places.slice(0, used * 4), corners };
}

// Which labels two parts have: a side's tightest, and its widest if that is
// another gap. Where they touch the colour says it all.
function tagsOf(sides) {
    const tags = [];
    for (const { kind, smallest, largest } of sides) {
        tags.push(smallest);
        // (Going round, a hundredth of a millimetre is only rounding.)
        if (kind === 'round' && largest.gap - smallest.gap > 0.001) tags.push(largest);
    }
    return tags.filter(({ gap }) => bandOf(gap) !== 'touching');
}

// `stage` is the element the view is in, `panel` where the panel goes and
// `group` what the colours are added to, in the design's axes. `colours` is
// themeOf's. `bodies()` gives every body that is shown, `partOf(object)`
// { object, name, meshes } of a body or component, `isIn(object, holder)`
// whether the one is in the other, `toModel(mesh)` where one is
// in the design, `project(point)` a place in the design on the stage in pixels
// and whether it can be seen, `turned(direction)` a direction in the design as
// the view has it, and `plane()` a section's plane. `changed({ picked })` is told
// to draw, with the objects that are picked when those change.
export function gapCheck({ stage, panel, group, colours, bodies, isIn, partOf, toModel, project, turned, plane, changed, close }) {
    let picked = [];
    let on = false;
    let turn = 0;
    // What the colours were last worked out for.
    let shown = '';
    let tags = [];
    let nodes = [];
    // How big a label is, by the shape of its text (all digits are as wide).
    const sizes = new Map();
    const uniforms = { colours: { value: BANDS.map(() => new THREE.Color()) }, ends: { value: ends } };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, clipping: true });
    const chosen = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });

    // The labels are only for the eye: the panel's list has the same.
    const labels = el('div', 'cad-gaps');
    labels.hidden = true;
    labels.setAttribute('aria-hidden', 'true');
    const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    labels.append(lines);
    stage.append(labels);

    const head = el('div', 'cad-dialog-head');
    const title = el('span', 'cad-dialog-title');
    title.append(el('span', '', 'TOLERANCES'));
    const shut = button('cad-dialog-close', '&times;', 'Close tolerances');
    shut.addEventListener('click', close);
    head.append(title, shut);
    const body = el('div', 'cad-dialog-body');
    const key = el('p', 'cad-gap-key');
    for (const { name, label } of BANDS) {
        const one = el('span', '', label);
        one.prepend(el('span', `cad-swatch is-${name}`));
        key.append(one);
    }
    const bar = el('div', 'cad-gap-progress');
    const fill = el('div', 'cad-gap-progress-fill');
    for (const [name, value] of [['role', 'progressbar'], ['aria-valuemin', 0], ['aria-valuemax', 100], ['aria-label', 'Measuring the gaps']]) bar.setAttribute(name, value);
    bar.append(fill);
    const list = el('ul', 'cad-progress-aloud');
    // The labels can be in the way of what they are about.
    let labelled = true;
    const choice = decorate(el('button', 'cad-tool', 'Labels'), '', 'H');
    choice.type = 'button';
    const sayLabelled = () => {
        choice.setAttribute('aria-pressed', String(labelled));
        choice.title = `${labelled ? 'Hide' : 'Show'} the labels (H)`;
    };
    sayLabelled();
    const toggleLabels = () => { labelled = !labelled; sayLabelled(); changed({}); };
    choice.addEventListener('click', toggleLabels);
    body.append(key, choice, list);
    panel.replaceChildren(head, bar, body);

    function clearView() {
        for (const object of [...group.children]) {
            object.removeFromParent();
            if (!object.userData.shares) object.geometry.dispose();
        }
        tags = [];
        list.replaceChildren();
    }

    // The one picked part, darker than the rest, behind the colours on it.
    function light(part) {
        for (const mesh of part.meshes) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', mesh.geometry.attributes.position);
            const cover = new THREE.Mesh(geometry, chosen);
            cover.matrixAutoUpdate = false;
            cover.matrix.copy(toModel(mesh));
            cover.renderOrder = 18;
            // (The corners are the body's own, and stay on the graphics card.)
            cover.userData.shares = true;
            group.add(cover);
        }
    }

    const bodiesOf = ({ meshes }) => meshes.map((mesh) => ({
        triangles: mesh.geometry.attributes.position.array,
        matrix: toModel(mesh).elements,
        faceStarts: mesh.userData.faceStarts,
        // (What a file says of a face, or else what was found when it was drawn
        // rounder.)
        faceSurfaces: mesh.userData.found?.map((one, k) => mesh.userData.surfaces?.[k] || one) || mesh.userData.surfaces,
    }));

    // All that was found since the last time as one mesh, as an assembly can
    // have thousands of pairs.
    function colour(found) {
        const near = found.flatMap((one) => one.close).filter(({ gaps }) => gaps.length);
        if (!near.length) return;
        const { places, corners } = shared(near);
        const geometry = new THREE.BufferGeometry();
        const all = new THREE.InterleavedBuffer(places, 4);
        geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(all, 3, 0));
        geometry.setAttribute('gap', new THREE.InterleavedBufferAttribute(all, 1, 3));
        geometry.setIndex(new THREE.BufferAttribute(corners, 1));
        group.add(new THREE.Mesh(geometry, material));
    }

    // Two parts' sides, as labels and as a line for screen readers.
    function tell({ gap, pair, inner, sides }, one, two) {
        if (gap === null || (picked.length < 2 && !bandOf(gap))) return;
        // By themselves they are told of however far apart they are.
        let { near } = nearSides(sides);
        const alone = picked.length > 1;
        if (!alone) near = near.filter(({ smallest }) => bandOf(smallest.gap));
        const closest = !near.length || gap < near[0].smallest.gap ? [{ kind: null, smallest: { gap, pair }, largest: { gap, pair } }] : [];
        const all = [...closest, ...near];
        const own = tagsOf(all).filter(({ gap: size }) => alone || bandOf(size)).map(({ gap: size, pair: ways }) => ({ gap: size, pair: ways.map(vector) }));
        own.forEach((tag, k) => { tag.first = k === 0; });
        tags.push(...own);
        if (list.children.length >= LISTED) return;
        const words = all.map(({ kind, direction, smallest, largest, diameters }) => {
            const size = (diameter) => `\u2300 ${grouped(diameter * 10, 2)}`;
            const label = kind === null ? 'Closest' : kind === 'flat' ? sideName(turned(direction)) : kind === 'curved' ? 'Curved faces' : diameters ? `${size(diameters[0])} in ${size(diameters[1])}` : 'All round';
            return `${label} ${kind === 'round' ? rangeText(smallest.gap, largest.gap) : gapText(smallest.gap)}`;
        });
        const [seen, other] = inner ? [two, one] : [one, two];
        list.append(el('li', '', `${seen.name}, ${other.name}: ${words.join(', ')}`));
    }

    // A label's element with its marks: a line to it, one across the gap, and a
    // dot on each part.
    function nodeAt(k) {
        while (nodes.length <= k) {
            const node = el('span', 'cad-gap');
            const marks = [['line', 'cad-gap-lead'], ['line', 'cad-gap-across'], ['circle', ''], ['circle', '']].map(([kind, name]) => {
                const mark = document.createElementNS('http://www.w3.org/2000/svg', kind);
                if (name) mark.setAttribute('class', name);
                if (kind === 'circle') mark.setAttribute('r', '3');
                return mark;
            });
            lines.append(...marks);
            labels.append(node);
            nodes.push({ node, marks });
        }
        return nodes[k];
    }

    // The labels stand off from their places, away from the middle of them all,
    // and make room for each other. Where there are too many for the view, those
    // that matter most stay, so that coming closer shows more of them.
    function place() {
        labels.hidden = !tags.length || !labelled;
        if (labels.hidden) return;
        const { clientWidth: width, clientHeight: height } = stage;
        lines.setAttribute('viewBox', `0 0 ${width} ${height}`);
        const put = (mark, values) => { for (const [name, value] of Object.entries(values)) mark.setAttribute(name, value.toFixed(1)); };
        const spots = [];
        for (const one of tags) {
            const [a, b] = one.pair.map(project);
            const at = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            if ((a[2] || b[2]) && at[0] > 0 && at[0] < width && at[1] > 0 && at[1] < height) spots.push({ ...one, a, b, at });
        }
        const middle = spots.reduce((sum, { at }) => [sum[0] + at[0] / spots.length, sum[1] + at[1] / spots.length], [0, 0]);
        const crowd = picked.length !== 2;
        const [off, room] = crowd ? [22, 8] : [34, 3];
        const taken = [];
        // Beside the browser and the panels, not under them.
        const around = stage.getBoundingClientRect();
        const [browser, column] = ['.cad-browser', '.cad-panels'].map((name) => stage.querySelector(name));
        const [pane, first] = [browser, [...column.children].find((one) => !one.hidden)].map((one) => one?.getBoundingClientRect());
        if (crowd) for (const one of [pane, first]) if (one) taken.push({ left: one.left - around.left, right: one.right - around.left, top: one.top - around.top, bottom: one.bottom - around.top });
        spots.sort(crowd ? (a, b) => b.first - a.first || a.gap - b.gap : (a, b) => a.at[1] - b.at[1]);
        let used = 0;
        for (const { gap, a, b, at: [x, y] } of spots) {
            if (used >= LABELS) break;
            // (The key has the unit, and a crowd no room for it.)
            const text = crowd ? gapText(gap).replace(' mm', '') : gapText(gap);
            if (crowd && taken.some((one) => one.text === text && Math.hypot(one.x - x, one.y - y) < SAME)) continue;
            const { node, marks: [lead, across, ...ends] } = nodeAt(used);
            const shape = `${width} ${text.replace(/\d/g, '0')}`;
            if (!sizes.has(shape)) {
                node.textContent = text;
                node.hidden = false;
                sizes.set(shape, [node.offsetWidth, node.offsetHeight]);
            }
            const [w, h] = sizes.get(shape);
            let [dx, dy] = [x - middle[0], y - middle[1]];
            const far = Math.hypot(dx, dy);
            [dx, dy] = far < 2 ? [0.7, -0.7] : [dx / far, dy / far];
            let top = Math.min(Math.max(y + dy * off - h / 2, 4), height - h - 4);
            const from = pane && top < pane.bottom - around.top ? pane.right - around.left : 0;
            const to = first && top + h > first.top - around.top ? first.left - around.left : width;
            const left = Math.max(Math.min(x + dx * (off + w / 2) - w / 2, to - w - 4), from + 4);
            const blocks = () => taken.find((one) => left < one.right + room && left + w > one.left - room && top < one.bottom + room && top + h > one.top - room);
            let hit = blocks();
            for (let k = 0; hit && k < (crowd ? 1 : 40); k++, hit = blocks()) top = hit.bottom + room + 1;
            if (hit) continue;
            if (node.textContent !== text) node.textContent = text;
            node.className = `cad-gap is-${bandOf(gap) || 'wide'}`;
            taken.push({ text, x, y, left, right: left + w, top, bottom: top + h });
            node.style.transform = `translate(${left}px, ${top}px)`;
            put(lead, { x1: x, y1: y, x2: left + w / 2, y2: top + h / 2 });
            put(across, { x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
            [a, b].forEach((end, k) => put(ends[k], { cx: end[0], cy: end[1] }));
            used++;
        }
        nodes.forEach(({ node, marks }, k) => {
            node.hidden = k >= used;
            for (const mark of marks) mark.style.display = k < used ? '' : 'none';
        });
    }

    // What is measured: the picked, and all else unless two or more are.
    function wanted() {
        if (picked.length > 1) return picked;
        return [...picked, ...bodies().filter((object) => !picked.some((one) => isIn(object, one.object))).map(partOf)];
    }

    const signature = () => (picked.length > 1 ? picked.flatMap(({ meshes }) => meshes) : bodies()).map(({ id }) => id).join();

    function progress(share) {
        bar.hidden = share === null;
        if (share === null) return;
        bar.setAttribute('aria-valuenow', Math.round(share * 100));
        fill.style.transform = `translateX(${(share - 1) * 100}%)`;
    }

    // Measures what is picked, or everything, and draws it as it is found.
    async function show() {
        const now = ++turn;
        clearView();
        panel.hidden = !on;
        progress(null);
        if (!on) { shown = ''; labels.hidden = true; changed({ picked: [] }); return; }
        if (picked.length === 1) light(picked[0]);
        const parts = wanted();
        shown = signature();
        changed({ picked: picked.map(({ object }) => object) });
        const two = picked.length === 2;
        const options = {
            steps: ends,
            reach: two ? Infinity : picked.length > 2 ? FAR : WIDEST,
            only: (one, other) => picked.length !== 1 || one === 0 || other === 0,
        };
        progress(0);
        const began = performance.now();
        const lists = parts.map(bodiesOf);
        try {
            // Two by themselves have their labels first, as their colours are
            // finer and take longer.
            for (const passes of two ? [{ within: 0, detail: 1 }, { within: LAST, detail: 1 }] : [{ within: LAST }]) {
                let found = [];
                let since = performance.now();
                for await (const { done, one, two: other, found: gap } of measure.clearances(lists, { ...options, ...passes })) {
                    if (now !== turn) return;
                    if (gap) {
                        if (!two || !passes.within) tell(gap, parts[one], parts[other]);
                        found.push(gap);
                    }
                    if (!two) progress(done);
                    const time = performance.now();
                    if (done < 1 && time - since < Math.max(OFTEN, (time - began) * SELDOM)) continue;
                    colour(found);
                    found = [];
                    since = performance.now();
                    changed({});
                }
            }
        } catch (error) {
            if (now !== turn) return;
            console.error(error);
        }
        if (now !== turn) return;
        progress(null);
        changed({});
    }

    const repaint = () => {
        BANDS.forEach(({ name }, k) => uniforms.colours.value[k].set(colours[name]));
        chosen.color.set(colours.edge);
    };
    repaint();
    const pick = (objects) => objects.map(partOf).filter(({ meshes }) => meshes.length);

    return {
        get on() { return on; },
        // Those that are shown by themselves, or null.
        get alone() { return on && picked.length > 1 ? picked.map(({ object }) => object) : null; },
        // Switches it on, for those objects if there are any, or off.
        set(yes, objects = []) {
            on = yes;
            picked = yes ? pick(objects) : [];
            show();
        },
        // Hides the labels, or shows them again. The colours stay.
        toggleLabels,
        // Parts were clicked, which picks them, or lets one go that was. None is
        // a click beside them all, and lets all go.
        take(objects) {
            const parts = pick(objects);
            if (parts.length ? false : objects.length || !picked.length) return;
            const had = parts.length === 1 && picked.find((one) => one.object === objects[0]);
            if (!parts.length) picked = [];
            else if (had) picked = picked.filter((one) => one !== had);
            // (A component stands for all in it, so not beside one of those.)
            else for (const part of parts) picked = [...picked.filter(({ object }) => !isIn(object, part.object) && !isIn(part.object, object)), part];
            show();
        },
        // One step back: to everything, or false where nothing is picked.
        back() {
            if (!picked.length) return false;
            picked = [];
            show();
            return true;
        },
        // The parts moved, or more is known of their faces.
        again() { if (on) show(); },
        // Other parts may be shown now. `there(object)` is whether one still is.
        check(there) {
            if (!on) return;
            picked = pick(picked.map(({ object }) => object).filter(there));
            if (signature() !== shown) show();
        },
        repaint,
        place() {
            if (!on) return;
            const cut = plane();
            material.clippingPlanes = chosen.clippingPlanes = cut ? [cut] : [];
            place();
        },
        stop() { turn++; clearView(); material.dispose(); chosen.dispose(); },
    };
}
