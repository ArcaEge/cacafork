import * as THREE from 'three';
import { measure } from '@arcaege/unc';
import { button, el } from './dom.js';
import { grouped, vector } from './text.js';

// The gap check: how far apart two parts are on every side they face each
// other, to see at a glance whether one fits the other. unc measures them.
// This shows the two by themselves, see-through, with what is close on them
// in colour, a label at each side, and the same in a panel.

// Less than this either way, in centimetres, is no gap: it rounds to 0.00 mm.
const NONE = 0.0005;
// What each colour stands for: gaps under `below`, in centimetres, from the one
// before. Wider ones keep the part's own colour.
const BANDS = [
    { name: 'overlap', below: -NONE, label: 'Overlap' },
    { name: 'touching', below: NONE, label: '0 mm' },
    { name: 'tight', below: 0.01, label: 'Under 0.1 mm' },
    { name: 'close', below: 0.03, label: '0.1 to 0.3 mm' },
];
const WIDEST = BANDS[BANDS.length - 1].below;
// Half a hundredth of a millimetre, so that a gap that reads 0.30 mm is coloured
// as one.
const HAIR = 5e-4;
// Sides further apart than this (5 mm), or than so many times the tightest,
// aren't about how the two fit.
const FAR = 0.5;
const TIMES = 4;
// The most sides that are listed, and that have a label in the view.
const MOST = 12;

const ends = BANDS.map(({ below }) => below - (below > NONE ? HAIR : 0));
export const bandOf = (gap) => BANDS[ends.findIndex((end) => gap < end)]?.name || null;

const millimetres = (gap) => grouped(Math.abs(gap) * 10, 2);
// A gap in words.
export function gapText(gap) {
    if (Math.abs(gap) < NONE) return '0 mm';
    return `${millimetres(gap)} mm${gap < 0 ? ' overlap' : ''}`;
}
// The tightest and the widest of a side, or only the one where they are alike.
export function rangeText(least, most) {
    const [one, two] = [gapText(least), gapText(most)];
    if (one === two) return one;
    if (least <= -NONE) return most <= -NONE ? `${millimetres(most)} to ${one}` : `${one} to ${two}`;
    return `${one.replace(/ mm$/, '')} to ${two}`;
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

// `stage` is the element the view is in, `panel` where the panel goes and
// `group` what the colours are added to, in the design's axes. `paint` is
// themeOf's. `partOf(object)` gives { name, meshes } of a body or component,
// `toModel(mesh)` where one is in the design, `project(point)` a place in the
// design on the stage in pixels with whether it is in front, `turned(direction)`
// a direction in the design as the view has it, and `plane()` a section's
// plane. `changed({ pair })` is told when the two that are shown change.
export function gapCheck({ stage, panel, group, colours, partOf, toModel, project, turned, plane, changed, close }) {
    let parts = [];
    let found = null;
    let on = false;
    let turn = 0;
    const uniforms = { colours: { value: BANDS.map(() => new THREE.Color()) }, ends: { value: ends } };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, clipping: true });
    const chosen = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

    const labels = el('div', 'cad-gaps');
    labels.hidden = true;
    const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lines.setAttribute('aria-hidden', 'true');
    labels.append(lines);
    stage.append(labels);
    let tags = [];

    function clearTags() {
        for (const { node, marks } of tags) for (const one of [node, ...marks]) one.remove();
        tags = [];
    }
    function clearView() {
        for (const object of [...group.children]) {
            object.removeFromParent();
            if (!object.userData.shares) object.geometry.dispose();
        }
        clearTags();
        labels.hidden = true;
    }

    // One picked part, in the colour of what is measured.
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

    const bodies = ({ meshes }) => meshes.map((mesh) => ({
        triangles: mesh.geometry.attributes.position.array,
        matrix: toModel(mesh).elements,
        faceStarts: mesh.userData.faceStarts,
        faceSurfaces: mesh.userData.surfaces,
    }));

    function colour({ close: near }) {
        for (const { points, gaps } of near) {
            if (!gaps.length) continue;
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
            geometry.setAttribute('gap', new THREE.BufferAttribute(gaps, 1));
            group.add(new THREE.Mesh(geometry, material));
        }
    }

    // A label where a side is tightest, and one where it is widest if that is
    // another gap. Where they touch the colour says it all.
    function tag(row, { gap, pair }) {
        if (bandOf(gap) === 'touching') return;
        const node = el('span', `cad-gap is-${bandOf(gap) || 'wide'}`, gapText(gap));
        // A line to the label, one across the gap, and a dot on each part.
        const marks = [['line', 'cad-gap-lead'], ['line', 'cad-gap-across'], ['circle', ''], ['circle', '']].map(([kind, name]) => {
            const mark = document.createElementNS('http://www.w3.org/2000/svg', kind);
            if (name) mark.setAttribute('class', name);
            if (kind === 'circle') mark.setAttribute('r', '3');
            return mark;
        });
        lines.append(...marks);
        labels.append(node);
        tags.push({ node, marks, pair: pair.map(vector), row });
        // Pointing at the row shows which it is. (The labels themselves let the
        // pointer through, so as not to be in the way of the view.)
        const lit = (yes) => { for (const one of [node, row]) one.classList.toggle('is-lit', yes); };
        row.addEventListener('pointerenter', () => lit(true));
        row.addEventListener('pointerleave', () => lit(false));
    }

    // The labels stand off from their places, away from the middle of them all,
    // and make room for each other.
    function place() {
        if (!tags.length) return;
        const { clientWidth: width, clientHeight: height } = stage;
        lines.setAttribute('viewBox', `0 0 ${width} ${height}`);
        const put = (mark, values) => { for (const [name, value] of Object.entries(values)) mark.setAttribute(name, value.toFixed(1)); };
        const spots = tags.map((one) => {
            const [a, b] = one.pair.map(project);
            return { ...one, a, b, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w: one.node.offsetWidth, h: one.node.offsetHeight };
        });
        const middle = spots.reduce((sum, { at }) => [sum[0] + at[0] / spots.length, sum[1] + at[1] / spots.length], [0, 0]);
        const taken = [];
        // Beside the browser and the panels, not under them.
        const around = stage.getBoundingClientRect();
        const [browser, column] = ['.cad-browser', '.cad-panels'].map((name) => stage.querySelector(name));
        const [pane, first] = [browser, [...column.children].find((one) => !one.hidden)].map((one) => one?.getBoundingClientRect());
        spots.sort((a, b) => a.at[1] - b.at[1]);
        for (const { node, marks: [lead, across, ...ends], a, b, at: [x, y], w, h } of spots) {
            let [dx, dy] = [x - middle[0], y - middle[1]];
            const far = Math.hypot(dx, dy);
            [dx, dy] = far < 2 ? [0.7, -0.7] : [dx / far, dy / far];
            let top = Math.min(Math.max(y + dy * 34 - h / 2, 4), height - h - 4);
            const from = pane && top < pane.bottom - around.top ? pane.right - around.left : 0;
            const to = first && top + h > first.top - around.top ? first.left - around.left : width;
            const left = Math.max(Math.min(x + dx * (34 + w / 2) - w / 2, to - w - 4), from + 4);
            const blocks = () => taken.find((one) => left < one.right + 3 && left + w > one.left - 3 && top < one.bottom + 3 && top + h > one.top - 3);
            for (let k = 0, hit = blocks(); hit && k < 40; k++, hit = blocks()) top = hit.bottom + 4;
            taken.push({ left, right: left + w, top, bottom: top + h });
            node.style.transform = `translate(${left}px, ${top}px)`;
            put(lead, { x1: x, y1: y, x2: left + w / 2, y2: top + h / 2 });
            put(across, { x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
            [a, b].forEach((end, k) => put(ends[k], { cx: end[0], cy: end[1] }));
        }
    }

    function draw() {
        clearTags();
        const head = el('div', 'cad-dialog-head');
        const title = el('span', 'cad-dialog-title');
        title.append(el('span', '', 'GAPS'));
        const shut = button('cad-dialog-close', '&times;', 'End the gap check');
        shut.addEventListener('click', close);
        head.append(title, shut);
        const body = el('div', 'cad-dialog-body');
        const list = el('dl', 'cad-params');
        const row = (label, value, { band = null, hint = '' } = {}) => {
            const item = el('div', 'cad-param');
            const name = el('dt', '', label);
            if (band) name.prepend(el('span', `cad-swatch is-${band}`));
            const cell = el('dd');
            cell.append(el('span', 'cad-param-value', value));
            if (hint) item.title = hint;
            item.append(name, cell);
            list.append(item);
            return item;
        };
        const notes = [];
        parts.forEach(({ name }, k) => row(`Part ${k + 1}`, name, { hint: name }).classList.add('cad-gap-part'));
        if (parts.length < 2) {
            notes.push(parts.length ? 'Now click the other part.' : 'Click two parts to see the gaps between them.');
        } else if (!found) {
            notes.push('Measuring…');
        } else if (found.gap === null) {
            notes.push('Nothing to measure here.');
        } else {
            const { near, left } = nearSides(found.sides);
            // Where it isn't on any of the sides, or there are none.
            if (!near.length || found.gap < near[0].smallest.gap) tag(row('Closest', gapText(found.gap), { band: bandOf(found.gap) || 'wide' }), found);
            for (const side of near) {
                const { kind, direction, smallest, largest, diameters } = side;
                const size = (diameter) => `\u2300 ${grouped(diameter * 10, 2)}`;
                const label = kind === 'flat' ? sideName(turned(direction)) : kind === 'curved' ? 'Curved faces' : diameters ? `${size(diameters[0])} in ${size(diameters[1])}` : 'All round';
                // (Going round, a hundredth of a millimetre is only rounding.)
                const uneven = kind === 'round' && largest.gap - smallest.gap > 0.001;
                const one = row(label, uneven ? rangeText(smallest.gap, largest.gap) : gapText(smallest.gap), {
                    band: bandOf(smallest.gap) || 'wide',
                    hint: kind === 'flat' ? `Seen from ${parts[found.inner].name}` : uneven ? 'The tightest and the widest, going round' : 'Where they are closest',
                });
                tag(one, smallest);
                if (uneven) tag(one, largest);
            }
            if (left) notes.push(`${left} more ${left === 1 ? 'side is' : 'sides are'} further apart.`);
            const key = el('p', 'cad-gap-key');
            for (const { name, label } of BANDS) {
                const one = el('span', '', label);
                one.prepend(el('span', `cad-swatch is-${name}`));
                key.append(one);
            }
            body.append(key);
            notes.push('Click a part to check it against another.');
        }
        if (list.children.length) body.prepend(list);
        body.append(el('p', 'cad-dialog-note', notes.join(' ')));
        panel.replaceChildren(head, body);
        panel.hidden = !on;
        labels.hidden = !tags.length;
        place();
    }

    // Shows what is picked: one part lit, or two measured. The sides come
    // first, as the colours take longer.
    function show() {
        clearView();
        found = null;
        const now = ++turn;
        if (parts.length === 1) light(parts[0]);
        draw();
        changed({ pair: parts.length === 2 });
        if (parts.length < 2) return;
        const later = (work) => requestAnimationFrame(() => setTimeout(() => { if (now === turn && on) work(); }));
        later(() => {
            const [one, two] = parts.map(bodies);
            found = measure.clearance(one, two);
            draw();
            changed({});
            later(() => {
                colour(measure.clearance(one, two, { within: WIDEST }));
                changed({});
            });
        });
    }

    const repaint = () => {
        BANDS.forEach(({ name }, k) => uniforms.colours.value[k].set(colours[name]));
        chosen.color.set(colours.measured);
    };
    repaint();

    return {
        get on() { return on; },
        // The objects of the two that are shown, once there are two.
        get pair() { return on && parts.length === 2 ? parts.map(({ object }) => object) : null; },
        // Switches it on, starting with those objects, or off.
        set(yes, objects = []) {
            on = yes;
            parts = yes ? objects.slice(0, 2).map(partOf).filter(({ meshes }) => meshes.length) : [];
            show();
        },
        // A part was clicked, or nothing (null).
        take(object) {
            const part = object && partOf(object);
            if (part && !part.meshes.length) return;
            if (!part) { if (!parts.length) return; parts = []; }
            else if (parts.length === 1 && parts[0].object === object) return;
            else parts = parts.length === 1 ? [parts[0], part] : [part];
            show();
        },
        // One step back: to picking, or false where nothing is picked.
        back() {
            if (!parts.length) return false;
            parts = [];
            show();
            return true;
        },
        // The parts moved, or more is known of their faces.
        again() { if (on && parts.length) show(); },
        // Whether everything that was picked is still there.
        check(there) { if (on && parts.some(({ object }) => !there(object))) { parts = []; show(); } },
        // The view was turned over, or the theme changed.
        redraw() { if (on) draw(); },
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
