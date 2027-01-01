// A made-up board project for the tests and the README's pictures: a USB-C
// powered blinker with four LEDs. It is written out from the tables below as
// KiCad 8 files and as Gerber and drill files, so that the two always agree.
// Nothing here comes from a real design.

const TITLE = 'blinky';
const DATE = '2026-01-05';
const REV = 'A';

const num = (v) => String(Number(v.toFixed(4)) || 0);
const nums = (...values) => values.map(num).join(' ');
const str = (text) => JSON.stringify(text);
const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
const segments = (points) => points.slice(1).map((point, i) => [points[i], point]);

// KiCad gives everything a random id. These come from a name instead, so that
// the files are the same every time.
function uuid(name) {
    let hash = 2166136261;
    const hex = Array.from({ length: 32 }, (_, i) => {
        for (const c of `${name}/${i}`) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
        return ((hash >>> 13) & 15).toString(16);
    }).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}
const id = (name) => `(uuid ${str(uuid(name))})`;

// ---- The board, in millimetres from its top left corner with y down

const BOARD = { x: 120, y: 85, width: 50, height: 30, corner: 3 };
const CLEARANCE = 0.25;
const EDGE_CLEARANCE = 0.5;
const SPOKE = 0.4;
const VIA = { size: 0.6, drill: 0.3 };

// Two-ended parts lying along x, with pad 1 on the left. An LED has its
// cathode there, which gets a bracket on the silkscreen.
function chip(descr, pad, body, led) {
    const [x, w, h] = pad;
    const [bx, by] = [body[0] / 2, body[1] / 2];
    const [cx, cy] = [x + w / 2 + 0.25, Math.max(h / 2, by) + 0.25];
    const gap = x - w / 2 - 0.25;
    return {
        descr,
        pads: [['1', 'rr', -x, 0, w, h], ['2', 'rr', x, 0, w, h]],
        silk: led ? [[x, -cy, -cx, -cy, -cx, cy, x, cy]] : [[-gap, -by - 0.1, gap, -by - 0.1], [-gap, by + 0.1, gap, by + 0.1]],
        fab: [[-bx, -by, bx, -by, bx, by, -bx, by, -bx, -by]],
        courtyard: [-cx, -cy, cx, cy],
    };
}

// A pad is [number, shape, x, y, width, height, hole width, hole height]:
// rr is a rounded rectangle, and a pad with no number is a bare hole.
const FOOTPRINTS = {
    'Resistor_SMD:R_0603_1608Metric': chip('Resistor, 0603', [0.825, 0.8, 0.95], [1.6, 0.8]),
    'Capacitor_SMD:C_0603_1608Metric': chip('Capacitor, 0603', [0.775, 0.9, 0.95], [1.6, 0.8]),
    'Capacitor_SMD:C_0805_2012Metric': chip('Capacitor, 0805', [0.95, 1, 1.45], [2, 1.25]),
    'LED_SMD:LED_0805_2012Metric': chip('LED, 0805', [0.95, 1, 1.4], [2, 1.25], true),
    'Package_TO_SOT_SMD:SOT-23-5': {
        descr: 'SOT-23, 5 pins',
        pads: [['1', -0.95], ['2', 0], ['3', 0.95], ['4', 0.95, 1], ['5', -0.95, 1]].map(([n, y, right]) => [n, 'rr', right ? 1.14 : -1.14, y, 1.32, 0.6]),
        silk: [[-0.8, -1.56, 0.8, -1.56], [-0.8, 1.56, 0.8, 1.56]],
        dot: [-2.05, -1.45],
        fab: [[-0.4, -1.45, 0.8, -1.45, 0.8, 1.45, -0.8, 1.45, -0.8, -1.05, -0.4, -1.45]],
        courtyard: [-2.05, -1.7, 2.05, 1.7],
    },
    'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm': {
        descr: 'SOIC, 8 pins, 3.9 x 4.9 mm',
        pads: Array.from({ length: 8 }, (_, i) => [String(i + 1), 'rr', i < 4 ? -2.475 : 2.475, 1.27 * (i < 4 ? i - 1.5 : 5.5 - i), 1.95, 0.6]),
        silk: [[-1.95, -2.56, 1.95, -2.56], [-1.95, 2.56, 1.95, 2.56]],
        dot: [-3.1, -2.75],
        fab: [[-0.95, -2.45, 1.95, -2.45, 1.95, 2.45, -1.95, 2.45, -1.95, -1.45, -0.95, -2.45]],
        courtyard: [-3.7, -2.7, 3.7, 2.7],
    },
    'Connector_USB:USB_C_Receptacle_PowerOnly': {
        descr: 'USB-C receptacle for power only, 6 contacts',
        pads: [
            ...[['B12', -2.75, 0.8], ['B9', -1.52, 0.76], ['A5', -0.5, 0.6], ['B5', 0.5, 0.6], ['A9', 1.52, 0.76], ['A12', 2.75, 0.8]].map(([n, x, w]) => [n, 'rr', x, -4, w, 1.2]),
            ...[-4.32, 4.32].flatMap((x) => [['SH', 'oval', x, -3.1, 1, 2, 0.6, 1.6], ['SH', 'oval', x, 0.9, 1, 1.8, 0.6, 1.4]]),
            ...[-2.89, 2.89].map((x) => ['', 'circle', x, -2.6, 0.65, 0.65, 0.65, 0.65]),
        ],
        silk: [[-4.47, -1.8, -4.47, -0.3], [4.47, -1.8, 4.47, -0.3], [-4.47, 2.1, -4.47, 3.1], [4.47, 2.1, 4.47, 3.1]],
        fab: [[-4.47, -3.65, 4.47, -3.65, 4.47, 3.65, -4.47, 3.65, -4.47, -3.65]],
        courtyard: [-5.1, -4.85, 5.1, 4.15],
    },
    'Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical': {
        descr: 'Pin header, 1 x 4, 2.54 mm',
        through: true,
        pads: [0, 1, 2, 3].map((i) => [String(i + 1), i ? 'circle' : 'rect', 0, 2.54 * i, 1.7, 1.7, 1, 1]),
        silk: [[-1.33, 1.27, 1.33, 1.27, 1.33, 8.95, -1.33, 8.95, -1.33, 1.27], [-1.33, 0, -1.33, -1.33, 0, -1.33]],
        fab: [[-0.6, -1.27, 1.27, -1.27, 1.27, 8.89, -1.27, 8.89, -1.27, -0.6, -0.6, -1.27]],
        courtyard: [-1.8, -1.8, 1.8, 9.4],
    },
    'Button_Switch_SMD:SW_SPST_5.2x5.2mm': {
        descr: 'Push button, 5.2 x 5.2 mm',
        pads: [['1', -3.1, -1.85], ['1', 3.1, -1.85], ['2', -3.1, 1.85], ['2', 3.1, 1.85]].map(([n, x, y]) => [n, 'rr', x, y, 1.8, 1.1]),
        silk: [[-1.9, -2.72, 1.9, -2.72], [-1.9, 2.72, 1.9, 2.72], [-2.72, -0.9, -2.72, 0.9], [2.72, -0.9, 2.72, 0.9]],
        ring: [0, 0, 1.5],
        fab: [[-2.6, -2.6, 2.6, -2.6, 2.6, 2.6, -2.6, 2.6, -2.6, -2.6]],
        courtyard: [-4.25, -2.95, 4.25, 2.95],
    },
    'MountingHole:MountingHole_2.7mm_M2.5': {
        descr: 'Mounting hole for an M2.5 screw',
        hole: true,
        pads: [['', 'circle', 0, 0, 2.7, 2.7, 2.7, 2.7]],
        silk: [],
        fab: [],
        courtyard: [-2.95, -2.95, 2.95, 2.95],
    },
};

const R0603 = 'Resistor_SMD:R_0603_1608Metric';
const C0805 = 'Capacitor_SMD:C_0805_2012Metric';
const HOLE = 'MountingHole:MountingHole_2.7mm_M2.5';
const LED_ROWS = [9, 13, 17, 21];

// `label` is where the reference goes, from the middle of the part.
const PARTS = [
    { ref: 'J1', value: 'USB-C 5V', footprint: 'Connector_USB:USB_C_Receptacle_PowerOnly', x: 3.35, y: 15, turn: 270, label: [0.65, -5.85], nets: { A9: 'VBUS', B9: 'VBUS', A12: 'GND', B12: 'GND', SH: 'GND', A5: 'Net-(J1-CC1)', B5: 'Net-(J1-CC2)' } },
    { ref: 'U2', value: 'AP2112K-3.3', footprint: 'Package_TO_SOT_SMD:SOT-23-5', x: 16, y: 9, turn: 0, label: [0, -2.6], nets: { 1: 'VBUS', 2: 'GND', 3: 'VBUS', 4: 'unconnected-(U2-NC-Pad4)', 5: '+3V3' } },
    { ref: 'C1', value: '10u', footprint: C0805, x: 11.6, y: 9, turn: 90, label: [-1.95, -0.95], nets: { 1: 'VBUS', 2: 'GND' } },
    { ref: 'C2', value: '10u', footprint: C0805, x: 20, y: 9, turn: 270, label: [2, 0.95], nets: { 1: '+3V3', 2: 'GND' } },
    { ref: 'R5', value: '5.1k', footprint: R0603, x: 12.6, y: 14.1, turn: 0, label: [0, -1.4], nets: { 1: 'Net-(J1-CC1)', 2: 'GND' } },
    { ref: 'R6', value: '5.1k', footprint: R0603, x: 12.6, y: 15.9, turn: 0, label: [0, 1.4], nets: { 1: 'Net-(J1-CC2)', 2: 'GND' } },
    { ref: 'U1', value: 'CH32V003J4M6', footprint: 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm', x: 27, y: 15.095, turn: 0, label: [0, -3.4], nets: { 1: '/BTN', 2: 'GND', 3: '/LED4', 4: '+3V3', 5: '/LED3', 6: '/LED2', 7: '/LED1', 8: '/SWDIO' } },
    { ref: 'C3', value: '100n', footprint: 'Capacitor_SMD:C_0603_1608Metric', x: 22.2, y: 19.4, turn: 270, back: true, label: [1.9, 0], nets: { 1: '+3V3', 2: 'GND' } },
    { ref: 'SW1', value: 'Mode', footprint: 'Button_Switch_SMD:SW_SPST_5.2x5.2mm', x: 14.6, y: 23.8, turn: 0, label: [0, -3.5], nets: { 1: '/BTN', 2: 'GND' } },
    { ref: 'J2', value: 'Debug', footprint: 'Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical', x: 23.19, y: 4.4, turn: 90, label: [-2.5, 0], nets: { 1: '+3V3', 2: '/BTN', 3: '/SWDIO', 4: 'GND' } },
    ...LED_ROWS.flatMap((y, i) => [
        { ref: `R${i + 1}`, value: '330', footprint: R0603, x: 36, y, turn: 0, label: [0, -1.4], nets: { 1: `/LED${i + 1}`, 2: `Net-(D${i + 1}-A)` } },
        { ref: `D${i + 1}`, value: 'Green', footprint: 'LED_SMD:LED_0805_2012Metric', x: 41, y, turn: 180, label: [0, -1.65], nets: { 1: 'GND', 2: `Net-(D${i + 1}-A)` } },
    ]),
    { ref: 'H1', value: 'M2.5', footprint: HOLE, x: 3.5, y: 3.5, turn: 0, label: [4, 0], nets: {} },
    { ref: 'H2', value: 'M2.5', footprint: HOLE, x: 46.5, y: 26.5, turn: 0, label: [-4, 0], nets: {} },
];

const TRACKS = [
    ['VBUS', 'F', 0.5, [7.35, 13.48, 9.6, 13.48, 9.6, 10.55, 10.2, 9.95, 14.86, 9.95]],
    ['VBUS', 'F', 0.5, [13.2, 9.95, 13.2, 8.45, 13.6, 8.05, 14.86, 8.05]],
    ['VBUS', 'F', 0.5, [7.35, 16.52, 9.6, 16.52]],
    ['VBUS', 'B', 0.5, [9.6, 16.52, 9.6, 13.48]],
    ['Net-(J1-CC1)', 'F', 0.25, [7.35, 14.5, 10.9, 14.5, 11.3, 14.1, 11.775, 14.1]],
    ['Net-(J1-CC2)', 'F', 0.25, [7.35, 15.5, 10.9, 15.5, 11.3, 15.9, 11.775, 15.9]],
    ['GND', 'F', 0.4, [13.425, 14.1, 13.425, 15.9]],
    ['GND', 'F', 0.4, [13.425, 15, 14.9, 15]],
    ['GND', 'F', 0.5, [7.35, 12.25, 7.35, 10.68]],
    ['GND', 'F', 0.5, [7.35, 17.75, 7.35, 19.32]],
    ['GND', 'F', 0.5, [11.6, 8.05, 11.6, 6.6]],
    ['GND', 'F', 0.4, [14.86, 9, 16.4, 9]],
    ['GND', 'F', 0.5, [20, 9.95, 20, 11.4]],
    ['+3V3', 'F', 0.5, [17.14, 8.05, 20.6, 8.05, 23.19, 5.46, 23.19, 4.4]],
    ['+3V3', 'B', 0.4, [23.19, 4.4, 23.19, 16.01, 22.2, 17, 22.2, 18.625]],
    ['+3V3', 'F', 0.4, [22.2, 17, 24.525, 17]],
    ['GND', 'F', 0.4, [24.525, 14.46, 22.2, 14.46]],
    ['/BTN', 'F', 0.25, [25.73, 4.4, 25.73, 8.6, 24.525, 9.805, 24.525, 13.19, 21.6, 13.19, 20.8, 13.99, 20.8, 20.9, 19.75, 21.95, 11.5, 21.95]],
    ['/SWDIO', 'F', 0.25, [28.27, 4.4, 28.27, 8.6, 29.475, 9.805, 29.475, 13.19]],
    ['/LED1', 'F', 0.25, [29.475, 14.46, 31.2, 14.46, 32, 13.66, 32, 10, 33, 9, 35.175, 9]],
    ['/LED2', 'F', 0.25, [29.475, 15.73, 31.2, 15.73, 33.93, 13, 35.175, 13]],
    ['/LED3', 'F', 0.25, [29.475, 17, 35.175, 17]],
    ['/LED4', 'F', 0.25, [24.525, 15.73, 26.2, 15.73, 27, 16.53, 27, 20.2, 27.8, 21, 35.175, 21]],
    ['GND', 'F', 0.4, [11.5, 25.65, 17.7, 25.65, 20, 25.65]],
    ...LED_ROWS.flatMap((y, i) => [
        [`Net-(D${i + 1}-A)`, 'F', 0.25, [36.825, y, 40.05, y]],
        ['GND', 'F', 0.4, [41.95, y, 43.8, y]],
    ]),
];

const VIAS = [
    ...[[9.6, 13.48], [9.6, 16.52]].map((at) => ['VBUS', ...at]),
    ...[[14.9, 15], [11.6, 6.6], [16.4, 9], [20, 11.4], [22.2, 14.46], [20, 25.65], ...LED_ROWS.map((y) => [43.8, y])].map((at) => ['GND', ...at]),
    ['+3V3', 22.2, 17],
];

const TEXTS = [
    ['F', 'blinky', 34, 26, 2.4, 0.35],
    ...['3V3', 'BTN', 'IO', 'GND'].map((text, i) => ['F', text, 23.19 + 2.54 * i, 1.8, 0.7, 0.12]),
    ['B', `blinky rev ${REV}`, 40.5, 4.4, 1.5, 0.25],
];

// Turns a point of a part's footprint into one on the board. KiCad flips a
// part over its x axis to put it on the back.
function place({ x, y, turn, back }, px, py) {
    const [sin, cos] = [Math.round(Math.sin((turn * Math.PI) / 180)), Math.round(Math.cos((turn * Math.PI) / 180))];
    const fy = back ? -py : py;
    return [x + px * cos + fy * sin, y - px * sin + fy * cos];
}

const pads = PARTS.flatMap((part) =>
    FOOTPRINTS[part.footprint].pads.map(([number, shape, px, py, w, h, dw = 0, dh = 0]) => {
        const [x, y] = place(part, px, py);
        const upright = part.turn % 180 === 0;
        const [width, height, holeWidth, holeHeight] = upright ? [w, h, dw, dh] : [h, w, dh, dw];
        const round = { rr: Math.min(w, h) / 4, rect: 0 }[shape] ?? Math.min(w, h) / 2;
        return { x, y, width, height, holeWidth, holeHeight, round, shape, plated: number !== '', side: dw ? 'both' : part.back ? 'B' : 'F', net: part.nets[number] };
    }),
);
const padsOn = (side) => pads.filter((pad) => pad.plated && (pad.side === side || pad.side === 'both'));

// ---- The ground plane's fill

// Distances to a shape's edge, below zero inside it.
const toBox = (x, y, box) => {
    const [dx, dy] = [Math.abs(x - box.x) - box.width / 2 + box.round, Math.abs(y - box.y) - box.height / 2 + box.round];
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - box.round;
};
const toLine = (x, y, [[ax, ay], [bx, by]]) => {
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
};

const plane = { x: BOARD.width / 2, y: BOARD.height / 2, width: BOARD.width - 2 * EDGE_CLEARANCE, height: BOARD.height - 2 * EDGE_CLEARANCE, round: BOARD.corner - EDGE_CLEARANCE };
const backLines = TRACKS.filter(([net, side]) => side === 'B' && net !== 'GND').flatMap(([, , width, points]) => segments(pairs(points)).map((line) => ({ line, width })));
const kept = [
    ...pads.filter((pad) => !pad.plated),
    ...padsOn('B').filter((pad) => pad.net !== 'GND'),
    ...VIAS.filter(([net]) => net !== 'GND').map(([, x, y]) => ({ x, y, width: VIA.size, height: VIA.size, round: VIA.size / 2 })),
];
// Ground pads join the plane by four thin spokes, so they can be soldered.
const thermals = padsOn('B').filter((pad) => pad.net === 'GND');
const spokes = (pad) => [
    { ...pad, width: pad.width + 4 * CLEARANCE, height: SPOKE, round: 0 },
    { ...pad, width: SPOKE, height: pad.height + 4 * CLEARANCE, round: 0 },
];

function planeDepth(x, y) {
    let depth = Infinity;
    for (const pad of thermals) {
        const away = toBox(x, y, pad) - CLEARANCE;
        if (away < depth) depth = Math.min(depth, Math.max(away, ...spokes(pad).map((box) => -toBox(x, y, box))));
    }
    depth = Math.min(depth, -toBox(x, y, plane));
    for (const { line, width } of backLines) depth = Math.min(depth, toLine(x, y, line) - width / 2 - CLEARANCE);
    for (const box of kept) depth = Math.min(depth, toBox(x, y, box) - CLEARANCE);
    return depth;
}

// Follows the plane's edge through a fine grid (marching squares), which
// gives a loop for its outside and one for each opening.
function planeLoops(step = 0.1) {
    const [columns, rows] = [Math.round(BOARD.width / step), Math.round(BOARD.height / step)];
    const depth = Array.from({ length: rows + 1 }, (_, j) => Array.from({ length: columns + 1 }, (_, i) => planeDepth(i * step, j * step)));
    const next = new Map();
    const points = new Map();
    // The point where the edge crosses the side of a cell between two corners.
    const cross = ([i, j], [k, l]) => {
        const key = i + j < k + l ? `${i},${j},${k}` : `${k},${l},${i}`;
        const t = depth[j][i] / (depth[j][i] - depth[l][k]);
        points.set(key, [(i + t * (k - i)) * step, (j + t * (l - j)) * step]);
        return key;
    };
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++) {
            const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
            const inside = corners.map(([x, y]) => depth[y][x] > 0);
            // Each run of corners inside the plane is cut off by one piece of edge.
            for (let k = 0; k < 4; k++) {
                if (inside[k] || !inside[(k + 1) % 4]) continue;
                let end = (k + 1) % 4;
                while (inside[(end + 1) % 4]) end = (end + 1) % 4;
                next.set(cross(corners[end], corners[(end + 1) % 4]), cross(corners[k], corners[(k + 1) % 4]));
            }
        }
    }
    const loops = [];
    while (next.size) {
        const loop = [];
        for (let key = next.keys().next().value; next.has(key); ) {
            loop.push(points.get(key));
            const after = next.get(key);
            next.delete(key);
            key = after;
        }
        const half = loop.length >> 1;
        loops.push([...simplify(loop.slice(0, half + 1)).slice(0, -1), ...simplify([...loop.slice(half), loop[0]]).slice(0, -1)]);
    }
    return loops;
}

// Drops the points a straight line already passes within 0.01 mm of.
function simplify(points) {
    const ends = [points[0], points.at(-1)];
    const away = points.map(([x, y]) => toLine(x, y, ends));
    const far = away.indexOf(Math.max(...away));
    return away[far] < 0.01 ? ends : [...simplify(points.slice(0, far + 1)).slice(0, -1), ...simplify(points.slice(far))];
}

// KiCad's filled polygons have no holes: each is joined to the outside by a
// cut of no width. Going from the left, a cut to the left of a hole only ever
// meets what is already joined.
function planePolygon() {
    const left = (loop) => loop.reduce((best, [x], i) => (x < loop[best][0] ? i : best), 0);
    const [outside, ...holes] = planeLoops().map((loop) => ({ loop, at: left(loop) })).sort((a, b) => a.loop[a.at][0] - b.loop[b.at][0]);
    let polygon = outside.loop;
    for (const { loop, at } of holes) {
        const [x, y] = loop[at];
        let hit = { x: -Infinity };
        polygon.forEach(([ax, ay], i) => {
            const [bx, by] = polygon[(i + 1) % polygon.length];
            if (ay > y === by > y) return;
            const cut = ax + ((y - ay) / (by - ay)) * (bx - ax);
            if (cut < x && cut > hit.x) hit = { x: cut, i };
        });
        polygon = [...polygon.slice(0, hit.i + 1), [hit.x, y], ...loop.slice(at), ...loop.slice(0, at + 1), [hit.x, y], ...polygon.slice(hit.i + 1)];
    }
    return polygon;
}

// ---- The board as KiCad writes it

const onPage = (x, y) => nums(BOARD.x + x, BOARD.y + y);
const effects = (size, width, more = '') => `(effects (font (size ${nums(size, size)}) (thickness ${num(width)}))${more})`;
const stroke = (width) => `(stroke (width ${num(width)}) (type solid))`;

// Clockwise from the left end of the top edge: four lines, each with the
// corner after it as start, middle, end and centre.
function outline(inset = 0) {
    const { width: w, height: h, corner: r } = BOARD;
    const [right, bottom, far] = [w - inset, h - inset, inset + (r - inset) * (1 - Math.SQRT1_2)];
    return [
        [[r, inset], [w - r, inset], [w - far, far], [right, r], [w - r, r]],
        [[right, r], [right, h - r], [w - far, h - far], [w - r, bottom], [w - r, h - r]],
        [[w - r, bottom], [r, bottom], [far, h - far], [inset, h - r], [r, h - r]],
        [[inset, h - r], [inset, r], [far, far], [r, inset], [r, r]],
    ];
}

function kicadFootprint(part, netCode) {
    const { ref, value, footprint: name, x, y, turn, back } = part;
    const footprint = FOOTPRINTS[name];
    const side = back ? 'B' : 'F';
    const flip = back ? -1 : 1;
    const key = `pcb/${ref}`;
    const mirror = back ? ' (justify mirror)' : '';
    // Text is placed by the board's axes, so that it is turned back here.
    const inner = (dx, dy) => {
        const [ax, ay] = place({ x: 0, y: 0, turn: (360 - turn) % 360 }, dx, dy);
        return nums(ax, ay);
    };
    const line = (layer, width) => (points, i) =>
        segments(pairs(points)).map(([a, b], j) => `(fp_line (start ${nums(a[0], a[1] * flip)}) (end ${nums(b[0], b[1] * flip)}) ${stroke(width)} (layer "${side}.${layer}") ${id(`${key}/${layer}/${i}/${j}`)})`);
    const circle = (cx, cy, r, width, fill, layer) =>
        `(fp_circle (center ${nums(cx, cy * flip)}) (end ${nums(cx + r, cy * flip)}) ${stroke(width)} (fill ${fill}) (layer "${side}.${layer}") ${id(`${key}/${layer}/circle`)})`;
    const [cx1, cy1, cx2, cy2] = footprint.courtyard;
    const attr = footprint.hole ? 'exclude_from_pos_files exclude_from_bom' : footprint.through ? 'through_hole' : 'smd';
    // The value goes in the middle of the part, as large as fits there.
    const middle = place({ x: 0, y: 0, turn }, (cx1 + cx2) / 2, ((cy1 + cy2) / 2) * flip);
    const valueSize = Math.min(0.6, ((turn % 180 ? cy2 - cy1 : cx2 - cx1) - 0.6) / (value.length * 0.95));
    return `(footprint ${str(name)} (layer "${side}.Cu") ${id(key)} (at ${onPage(x, y)}${turn ? ` ${turn}` : ''}) (descr ${str(footprint.descr)})
    (property "Reference" "${ref}" (at ${inner(...part.label)} 0) (layer "${side}.SilkS") ${id(`${key}/ref`)} ${effects(0.8, 0.13, mirror)})
    (property "Value" ${str(value)} (at ${inner(...middle)} 0) (layer "${side}.Fab") ${id(`${key}/value`)} ${effects(valueSize, valueSize * 0.15, mirror)})
    (property "Description" ${str(footprint.descr)} (at 0 0 0) (layer "${side}.Fab") (hide yes) ${id(`${key}/descr`)} ${effects(1, 0.15, mirror)})
    (path "/${ON_POWER.has(ref) ? `${uuid('sheet/Power')}/` : ''}${uuid(`sch/${ref}`)}") (sheetname ${str(ON_POWER.has(ref) ? 'Power' : 'Root')}) (sheetfile "${ON_POWER.has(ref) ? 'power' : TITLE}.kicad_sch") (attr ${attr})
    ${[
        ...footprint.silk.flatMap(line('SilkS', 0.12)),
        ...(footprint.dot ? [circle(...footprint.dot, 0.15, 0.1, 'solid', 'SilkS')] : []),
        ...(footprint.ring ? [circle(...footprint.ring, 0.12, 'none', 'SilkS')] : []),
        ...(footprint.hole ? [circle(0, 0, cx2, 0.05, 'none', 'CrtYd')] : line('CrtYd', 0.05)([cx1, cy1, cx2, cy1, cx2, cy2, cx1, cy2, cx1, cy1], 0)),
        ...footprint.fab.flatMap(line('Fab', 0.1)),
        ...footprint.pads.map(([number, shape, px, py, w, h, dw, dh], i) => {
            const kind = !dw ? 'smd' : number ? 'thru_hole' : 'np_thru_hole';
            const drill = !dw ? '' : dw === dh ? ` (drill ${num(dw)})` : ` (drill oval ${nums(dw, dh)})`;
            const layers = dw ? '"*.Cu" "*.Mask"' : `"${side}.Cu" "${side}.Paste" "${side}.Mask"`;
            const net = part.nets[number];
            const shapes = shape === 'rr' ? 'roundrect' : shape;
            return `(pad "${number}" ${kind} ${shapes} (at ${nums(px, py * flip)}${turn ? ` ${turn}` : ''}) (size ${nums(w, h)})${drill} (layers ${layers})${shape === 'rr' ? ' (roundrect_rratio 0.25)' : ''}${net ? ` (net ${netCode(net)} ${str(net)})` : ''} ${id(`${key}/pad/${i}`)})`;
        }),
    ].join('\n    ')}
)`;
}

function kicadBoard() {
    const nets = ['', 'GND', '+3V3', 'VBUS', ...new Set(PARTS.flatMap((part) => Object.values(part.nets)).filter((net) => !['GND', '+3V3', 'VBUS'].includes(net)).sort())];
    const netCode = (net) => nets.indexOf(net);
    const layers = [
        [0, 'F.Cu'], [31, 'B.Cu'], [34, 'B.Paste'], [35, 'F.Paste'], [36, 'B.SilkS', 'B.Silkscreen'], [37, 'F.SilkS', 'F.Silkscreen'], [38, 'B.Mask'], [39, 'F.Mask'],
        [44, 'Edge.Cuts'], [46, 'B.CrtYd', 'B.Courtyard'], [47, 'F.CrtYd', 'F.Courtyard'], [48, 'B.Fab'], [49, 'F.Fab'],
    ];
    return `(kicad_pcb (version 20240108) (generator "pcbnew") (generator_version "8.0")
(general (thickness 1.6) (legacy_teardrops no))
(paper "A4")
${titleBlock('USB-C blinker')}
(layers
    ${layers.map(([n, name, label]) => `(${n} "${name}" ${name.endsWith('.Cu') ? 'signal' : 'user'}${label ? ` "${label}"` : ''})`).join('\n    ')}
)
(setup (pad_to_mask_clearance 0) (allow_soldermask_bridges_in_footprints no))
${nets.map((net, i) => `(net ${i} ${str(net)})`).join('\n')}
${PARTS.map((part) => kicadFootprint(part, netCode)).join('\n')}
${outline().map(([a, b, middle, c], i) => `(gr_line (start ${onPage(...a)}) (end ${onPage(...b)}) ${stroke(0.1)} (layer "Edge.Cuts") ${id(`pcb/edge/${i}`)})
(gr_arc (start ${onPage(...b)}) (mid ${onPage(...middle)}) (end ${onPage(...c)}) ${stroke(0.1)} (layer "Edge.Cuts") ${id(`pcb/corner/${i}`)})`).join('\n')}
${TEXTS.map(([side, text, x, y, size, width], i) => `(gr_text ${str(text)} (at ${onPage(x, y)} 0) (layer "${side}.SilkS") ${id(`pcb/text/${i}`)} ${effects(size, width, side === 'B' ? ' (justify mirror)' : '')})`).join('\n')}
${TRACKS.flatMap(([net, side, width, points], i) => segments(pairs(points)).map(([a, b], j) => `(segment (start ${onPage(...a)}) (end ${onPage(...b)}) (width ${num(width)}) (layer "${side}.Cu") (net ${netCode(net)}) ${id(`pcb/track/${i}/${j}`)})`)).join('\n')}
${VIAS.map(([net, x, y], i) => `(via (at ${onPage(x, y)}) (size ${num(VIA.size)}) (drill ${num(VIA.drill)}) (layers "F.Cu" "B.Cu") (net ${netCode(net)}) ${id(`pcb/via/${i}`)})`).join('\n')}
(zone (net ${netCode('GND')}) (net_name "GND") (layer "B.Cu") ${id('pcb/zone')} (name "Ground") (hatch edge 0.5)
    (connect_pads (clearance ${CLEARANCE})) (min_thickness 0.25) (filled_areas_thickness no)
    (fill yes (thermal_gap ${CLEARANCE}) (thermal_bridge_width ${SPOKE}))
    (polygon (pts ${[[0, 0], [BOARD.width, 0], [BOARD.width, BOARD.height], [0, BOARD.height]].map((point) => `(xy ${onPage(...point)})`).join(' ')}))
    (filled_polygon (layer "B.Cu") (pts
        ${planePolygon().map((point) => `(xy ${onPage(...point)})`).join('\n        ')}
    ))
)
)
`;
}

// ---- The board as Gerber and drill files

// A small stroke font with only the letters the board needs. Each letter is
// its lines, and each two digits are a point: across, then down from the top.
const GLYPHS = {
    1: '112026 1636', 2: '01103041420646', 3: '004022324345361605', 4: '36300444', 5: '400002324345361605', 6: '3010010516364543321203',
    A: '062046 1434', B: '00063645443342413000 0333', C: '4130100105163645', D: '00062644422000', G: '41301001051636454323', H: '0006 4046 0343',
    I: '0020 1016 0626', J: '404536160504', N: '06004640', O: '100105163645413010', R: '06003041423303 2346', S: '413010010213334445361605',
    T: '0040 2026', U: '000516364540', V: '002640', W: '0016223640', b: '00063645433202', e: '044443321203051636', i: '0206 0000',
    k: '0006 4204 2346', l: '000516', n: '0206 0422324346', r: '0206 042232', v: '022642', y: '0225 4208',
};

function strokes([side, text, x, y, size]) {
    const lines = [];
    let across = 0;
    for (const letter of text) {
        const glyph = (GLYPHS[letter] ?? '20').split(' ').map((line) => line.match(/../g).map(([px, py]) => [Number(px), Number(py)]));
        if (letter !== ' ') for (const line of glyph) lines.push(line.map(([px, py]) => [across + px, py]));
        across += Math.max(...glyph.flat().map(([px]) => px)) + 1.8;
    }
    const middle = (across - 1.8) / 2;
    const flip = side === 'B' ? -1 : 1;
    return lines.map((line) => line.map(([px, py]) => [x + (flip * (px - middle) * size) / 6.5, y + ((py - 3) * size) / 6]));
}

// Gerber's y points up, and its lengths are in millionths of a millimetre.
const micro = (v) => Math.round(v * 1e6);
const gerberAt = (x, y) => `X${micro(BOARD.x + x)}Y${micro(-(BOARD.y + y))}`;

function gerber(fileFunction, draw) {
    const apertures = [];
    const body = [];
    let current;
    const use = (aperture) => {
        if (!apertures.includes(aperture)) apertures.push(aperture);
        if (current !== aperture) body.push(`D${apertures.indexOf(aperture) + 10}*`);
        current = aperture;
    };
    const arc = ([x, y], [cx, cy], [ex, ey]) => body.push('G02*', `${gerberAt(ex, ey)}I${micro(cx - x)}J${micro(y - cy)}D01*`, 'G01*');
    draw({
        line(points, width) {
            use(`C,${num(width)}`);
            points.forEach((point, i) => body.push(`${gerberAt(...point)}D0${i ? 1 : 2}*`));
        },
        circle(x, y, r, width) {
            use(`C,${num(width)}`);
            body.push(`${gerberAt(x + r, y)}D02*`);
            arc([x + r, y], [x, y], [x + r, y]);
        },
        // A pad, grown by so much on every side.
        flash({ x, y, width, height, round, shape = 'circle' }, grow = 0) {
            const [w, h] = [num(width + 2 * grow), num(height + 2 * grow)];
            use({ rr: `RoundRect,${w}X${h}X${num(round + grow)}`, rect: `R,${w}X${h}`, oval: `O,${w}X${h}`, circle: `C,${w}` }[shape]);
            body.push(`${gerberAt(x, y)}D03*`);
        },
        outline(width, inset) {
            if (width) use(`C,${num(width)}`);
            body.push(`${gerberAt(...outline(inset)[0][0])}D02*`);
            for (const [, start, , end, centre] of outline(inset)) {
                body.push(`${gerberAt(...start)}D01*`);
                arc(start, centre, end);
            }
        },
        write: (...lines) => body.push(...lines),
    });
    // A rounded rectangle is two crossed ones and a circle in each corner.
    const macro = ['%AMRoundRect*', '0 width, height, corner radius*', '21,1,$1-2x$3,$2,0,0,0*', '21,1,$1,$2-2x$3,0,0,0*', ...['$1/2-$3,$2/2-$3', '$3-$1/2,$2/2-$3', '$3-$1/2,$3-$2/2', '$1/2-$3,$3-$2/2'].map((at) => `1,1,2x$3,${at}*`)];
    return [
        `%TF.GenerationSoftware,caca,test/boards.js,1*%`,
        `%TF.CreationDate,${DATE}T12:00:00+00:00*%`,
        `%TF.ProjectId,${TITLE},${uuid('project')},${REV}*%`,
        `%TF.FileFunction,${fileFunction}*%`,
        '%TF.FilePolarity,Positive*%', '%FSLAX46Y46*%', 'G04 Made up for the tests of caca*', '%MOMM*%', '%LPD*%', 'G75*', 'G01*',
        ...(apertures.some((aperture) => aperture.startsWith('RoundRect')) ? [`${macro.join('\n')}%`] : []),
        ...apertures.map((aperture, i) => `%ADD${i + 10}${aperture}*%`),
        ...body, 'M02*', '',
    ].join('\n');
}

function drill(fileFunction, wanted) {
    const holes = [...pads.filter((pad) => pad.holeWidth), ...VIAS.map(([, x, y]) => ({ x, y, holeWidth: VIA.drill, holeHeight: VIA.drill, plated: true }))].filter((hole) => hole.plated === wanted);
    const size = (hole) => Math.min(hole.holeWidth, hole.holeHeight);
    const sizes = [...new Set(holes.map(size))].sort((a, b) => a - b);
    const at = (x, y) => `X${(BOARD.x + x).toFixed(3)}Y${(-BOARD.y - y).toFixed(3)}`;
    return [
        'M48', `; #@! TF.FileFunction,${fileFunction}`, 'FMAT,2', 'METRIC',
        ...sizes.map((width, i) => `T${i + 1}C${width.toFixed(3)}`), '%', 'G90', 'G05',
        ...sizes.flatMap((width, i) => [
            `T${i + 1}`,
            // An oval hole is a slot between two points.
            ...holes.filter((hole) => size(hole) === width).map(({ x, y, holeWidth, holeHeight }) => {
                const [dx, dy] = [(holeWidth - width) / 2, (holeHeight - width) / 2];
                return dx || dy ? `${at(x - dx, y - dy)}G85${at(x + dx, y + dy)}` : at(x, y);
            }),
        ]),
        'M30', '',
    ].join('\n');
}

export function gerbers() {
    const copper = (side) => (pen) => {
        for (const [, layer, width, points] of TRACKS) if (layer === side) pen.line(pairs(points), width);
        for (const pad of padsOn(side)) pen.flash(pad);
        for (const [, x, y] of VIAS) pen.flash({ x, y, width: VIA.size });
    };
    // The plane is the whole board, then what has to stay clear of it, then
    // the copper itself on top.
    const ground = (pen) => {
        pen.write('G36*');
        pen.outline(0, EDGE_CLEARANCE);
        pen.write('G37*', '%LPC*%');
        for (const { line, width } of backLines) pen.line(line, width + 2 * CLEARANCE);
        for (const shape of [...kept, ...thermals]) pen.flash(shape, CLEARANCE);
        pen.write('%LPD*%');
        for (const spoke of thermals.flatMap(spokes)) pen.flash({ ...spoke, shape: 'rect' });
        copper('B')(pen);
    };
    const mask = (side) => (pen) => pads.filter((pad) => pad.side === side || pad.side === 'both').forEach((pad) => pen.flash(pad, pad.plated ? 0.05 : 0));
    const silkscreen = (side) => (pen) => {
        for (const part of PARTS.filter(({ back }) => (back ? 'B' : 'F') === side)) {
            const { silk, dot, ring } = FOOTPRINTS[part.footprint];
            for (const points of silk) pen.line(pairs(points).map(([x, y]) => place(part, x, y)), 0.12);
            if (dot) {
                const [x, y] = place(part, ...dot);
                pen.flash({ x, y, width: 0.4 });
            }
            if (ring) pen.circle(...place(part, ring[0], ring[1]), ring[2], 0.12);
            for (const line of strokes([side, part.ref, part.x + part.label[0], part.y + part.label[1], 0.8])) pen.line(line, 0.13);
        }
        for (const text of TEXTS.filter(([layer]) => layer === side)) for (const line of strokes(text)) pen.line(line, text[5]);
    };
    const name = (rest) => `${TITLE}-${rest}`;
    return {
        [name('F_Cu.gtl')]: gerber('Copper,L1,Top', copper('F')),
        [name('B_Cu.gbl')]: gerber('Copper,L2,Bot', ground),
        [name('F_Mask.gts')]: gerber('Soldermask,Top', mask('F')),
        [name('B_Mask.gbs')]: gerber('Soldermask,Bot', mask('B')),
        [name('F_Silkscreen.gto')]: gerber('Legend,Top', silkscreen('F')),
        [name('B_Silkscreen.gbo')]: gerber('Legend,Bot', silkscreen('B')),
        [name('F_Paste.gtp')]: gerber('Paste,Top', (pen) => pads.filter((pad) => pad.side === 'F').forEach((pad) => pen.flash(pad))),
        [name('Edge_Cuts.gm1')]: gerber('Profile,NP', (pen) => pen.outline(0.1)),
        [name('PTH.drl')]: drill('Plated,1,2,PTH', true),
        [name('NPTH.drl')]: drill('NonPlated,1,2,NPTH', false),
    };
}

// ---- The schematic, in steps of its 1.27 mm grid

const GRID = 1.27;
const onSheet = (...values) => nums(...values.map((v) => v * GRID));
const POLE = [['1', '~', 'passive', 0, 3, 270], ['2', '~', 'passive', 0, -3, 90]];

// A pin is [number, name, type, x, y, the way it points into the body,
// length]. y points up here, as it does in a symbol library.
const SYMBOLS = {
    'Device:R': { pins: POLE.map((pin) => [...pin, 1]), rects: [[-0.8, 2, 0.8, -2, 'none']], bare: true },
    'Device:C': { pins: POLE.map((pin) => [...pin, 2.4]), lines: [[-1.5, 0.6, 1.5, 0.6], [-1.5, -0.6, 1.5, -0.6]], thick: 0.5, bare: true },
    'Device:LED': {
        pins: [['1', 'K', 'passive', -3, 0, 0, 2], ['2', 'A', 'passive', 3, 0, 180, 2]],
        lines: [[-1, 1, -1, -1], [1, 1, 1, -1, -1, 0, 1, 1], [-1, 0, 1, 0], [-1, 1.7, -2.4, 3.1, -1.7, 3.1], [-2.4, 3.1, -2.4, 2.4], [0.4, 1.7, -1, 3.1, -0.3, 3.1], [-1, 3.1, -1, 2.4]],
        thick: 0.25,
        bare: true,
    },
    'Switch:SW_Push': { pins: [['1', '1', 'passive', -4, 0, 0, 2], ['2', '2', 'passive', 4, 0, 180, 2]], circles: [[-1.6, 0, 0.4], [1.6, 0, 0.4]], lines: [[-2, 1, 2, 1], [0, 1, 0, 2.4]], bare: true },
    'Connector_Generic:Conn_01x04': { pins: [2, 0, -2, -4].map((y, i) => [String(i + 1), `Pin_${i + 1}`, 'passive', -4, y, 0, 3]), rects: [[-1, 3, 1, -5, 'background'], ...[2, 0, -2, -4].map((y) => [-1, y + 0.2, 0, y - 0.2, 'none'])], noNames: true },
    'Connector:USB_C_Power': {
        pins: [
            ['A9', 'VBUS', 'passive', 12, 6, 180, 4], ['B9', 'VBUS', 'passive', 12, 6, 180, 4, true], ['A5', 'CC1', 'bidirectional', 12, 2, 180, 4], ['B5', 'CC2', 'bidirectional', 12, 0, 180, 4],
            ['A12', 'GND', 'passive', 0, -11, 90, 3], ['B12', 'GND', 'passive', 0, -11, 90, 3, true], ['SH', 'SHIELD', 'passive', -4, -11, 90, 3],
        ],
        rects: [[-8, 8, 8, -8, 'background']],
        lines: [[-6, 5, -6, 1], [-3.4, 5, -3.4, 1], [-4.7, 4.6, -4.7, 1.4]],
        arcs: [[-6, 5, -4.7, 6.3, -3.4, 5], [-6, 1, -4.7, -0.3, -3.4, 1]],
    },
    'Regulator_Linear:AP2112K-3.3': {
        pins: [['1', 'VIN', 'power_in', -8, 2, 0, 2], ['3', 'EN', 'input', -8, -2, 0, 2], ['2', 'GND', 'power_in', 0, -6, 90, 2], ['5', 'VOUT', 'power_out', 8, 2, 180, 2], ['4', 'NC', 'no_connect', 8, -2, 180, 2]],
        rects: [[-6, 4, 6, -4, 'background']],
    },
    'MCU:CH32V003J4M6': {
        pins: [
            ['1', 'PA1', 'bidirectional', -12, 2, 0, 2], ['8', 'PD1/SWIO', 'bidirectional', -12, -2, 0, 2], ['4', 'VDD', 'power_in', 0, 8, 270, 2], ['2', 'VSS', 'power_in', 0, -8, 90, 2],
            ['7', 'PC4', 'bidirectional', 12, 3, 180, 2], ['6', 'PC2', 'bidirectional', 12, 1, 180, 2], ['5', 'PC1', 'bidirectional', 12, -1, 180, 2], ['3', 'PA2', 'bidirectional', 12, -3, 180, 2],
        ],
        rects: [[-10, 6, 10, -6, 'background']],
    },
    'Mechanical:MountingHole': { pins: [], circles: [[0, 0, 1]], thick: 1.27 },
    'power:GND': { power: 'power_in', down: true, lines: [[0, 0, 0, -1, 1, -1, 0, -2, -1, -1, 0, -1]] },
    'power:+3V3': { power: 'power_in', lines: [[0, 0, 0, 2], [-0.6, 1, 0, 2, 0.6, 1]] },
    'power:VBUS': { power: 'power_in', lines: [[0, 0, 0, 2], [-0.6, 1, 0, 2, 0.6, 1]] },
    'power:PWR_FLAG': { power: 'power_out', lines: [[0, 0, 0, 1, -0.8, 1.5, 0, 2, 0.8, 1.5, 0, 1]] },
};

// Parts are [reference, symbol, x, y, turn, where the reference goes, where
// the value goes]. The rest of a part comes from the board's list.
const MAIN = {
    paper: 'A4',
    boxes: [[14, 14, 78, 56, 'Power'], [82, 14, 146, 56, 'Microcontroller'], [150, 14, 220, 92, 'LEDs'], [14, 60, 78, 92, 'Button'], [82, 60, 146, 92, 'Debug header'], [14, 96, 78, 118, 'Mounting holes'], [82, 96, 146, 118, 'Notes']],
    parts: [
        ['U1', 'MCU:CH32V003J4M6', 112, 38, 0, [-10, -7, 'left'], [2, 7, 'left']],
        ['C3', 'Device:C', 138, 29, 0, [2.5, -1, 'left'], [2.5, 1, 'left']],
        ['SW1', 'Switch:SW_Push', 42, 74, 0, [0, -4], [0, 2]],
        ['J2', 'Connector_Generic:Conn_01x04', 128, 74, 0, [0, -4], [0, 6.2]],
        ...[1, 2, 3, 4].flatMap((n) => [[`R${n}`, 'Device:R', 174, 12 + 14 * n, 90, [0, -2.2], [0, 2.2]], [`D${n}`, 'Device:LED', 188, 12 + 14 * n, 180, [0, -2.7], [0, 4.4]]]),
        ['H1', 'Mechanical:MountingHole', 34, 108, 0, [3, -1, 'left'], [3, 1, 'left']],
        ['H2', 'Mechanical:MountingHole', 54, 108, 0, [3, -1, 'left'], [3, 1, 'left']],
    ],
    power: [['+3V3', 60, 28], ['+3V3', 112, 24], ['GND', 112, 47], ['GND', 138, 33], ['GND', 58, 78], ['+3V3', 106, 70], ['GND', 106, 82], ['GND', 202, 74]],
    wires: [
        [46, 32, 60, 32, 60, 28],
        [112, 30, 112, 26], [112, 26, 112, 24], [112, 26, 138, 26], [112, 46, 112, 47], [138, 32, 138, 33],
        [92, 36, 100, 36], [92, 40, 100, 40], ...[35, 37, 39, 41].map((y) => [124, y, 131, y]),
        [28, 74, 38, 74], [46, 74, 58, 74, 58, 78],
        [124, 72, 106, 72, 106, 70], [124, 74, 114, 74], [124, 76, 114, 76], [124, 78, 106, 78, 106, 82],
        ...[26, 40, 54, 68].flatMap((y) => [[160, y, 171, y], [177, y, 185, y], [191, y, 202, y]]),
        [202, 26, 202, 40], [202, 40, 202, 54], [202, 54, 202, 68], [202, 68, 202, 74],
    ],
    junctions: [[112, 26], [202, 40], [202, 54], [202, 68]],
    labels: [['BTN', 92, 36], ['SWDIO', 92, 40], ...[1, 2, 3, 4].flatMap((n) => [[`LED${n}`, 125, 33 + 2 * n], [`LED${n}`, 162, 12 + 14 * n]]), ['BTN', 30, 74], ['BTN', 114, 74], ['SWDIO', 114, 76]],
    notes: [['BTN is held high by the pull-up in U1.', 20, 87], ['Each LED takes about 4 mA.', 156, 86], ['1. Both holes take an M2.5 screw.\n2. SWDIO is the only debug wire.\n3. C3 is on the back, by pin 4 of U1.', 88, 106]],
    children: [{ name: 'Power', file: 'power.kicad_sch', x: 22, y: 26, width: 24, height: 16, pin: ['+3V3', 46, 32] }],
};

const POWER = {
    paper: 'A5',
    boxes: [[11, 11, 79, 76, 'USB-C input'], [83, 11, 153, 76, '3.3 V regulator']],
    parts: [
        ['J1', 'Connector:USB_C_Power', 30, 42, 0, [-8, -11, 'left'], [-8, -9.2, 'left']],
        ['R5', 'Device:R', 66, 52, 0, [2, -1, 'left'], [2, 1, 'left']],
        ['R6', 'Device:R', 54, 52, 0, [2, -1, 'left'], [2, 1, 'left']],
        ['C1', 'Device:C', 90, 35, 0, [2.5, -1, 'left'], [2.5, 1, 'left']],
        ['U2', 'Regulator_Linear:AP2112K-3.3', 114, 32, 0, [-6, -7, 'left'], [-6, -5.2, 'left']],
        ['C2', 'Device:C', 132, 35, 0, [2.5, -1, 'left'], [2.5, 1, 'left']],
    ],
    power: [['VBUS', 52, 28], ['PWR_FLAG', 66, 28], ['PWR_FLAG', 40, 56], ['GND', 30, 60], ['GND', 54, 56], ['GND', 66, 56], ['GND', 90, 39], ['GND', 114, 39], ['GND', 132, 39]],
    wires: [
        [42, 36, 46, 36, 46, 30, 52, 30], [52, 30, 66, 30], [66, 30, 90, 30], [90, 30, 102, 30], [102, 30, 106, 30],
        [52, 30, 52, 28], [66, 30, 66, 28], [90, 30, 90, 32], [102, 30, 102, 34, 106, 34], [90, 38, 90, 39], [114, 38, 114, 39], [132, 38, 132, 39],
        [42, 40, 66, 40, 66, 49], [42, 42, 54, 42, 54, 49], [54, 55, 54, 56], [66, 55, 66, 56],
        [30, 53, 30, 57], [26, 53, 26, 57, 30, 57], [30, 57, 40, 57, 40, 56], [30, 57, 30, 60],
        [122, 30, 132, 30], [132, 30, 144, 30], [132, 30, 132, 32],
    ],
    junctions: [[52, 30], [66, 30], [90, 30], [102, 30], [30, 57], [132, 30]],
    noConnects: [[122, 34]],
    outputs: [['+3V3', 144, 30]],
    notes: [['5.1k from each CC pin to ground\nasks the charger for 5 V.', 42, 66], ['U2 can give 600 mA, far more than the four LEDs take.\nC1 and C2 go right beside it.', 90, 52]],
};

// One resistor and one LED, for the smallest sheets.
const SMALL = {
    paper: 'A5',
    parts: [['R1', 'Device:R', 66, 50, 90, [0, -2.2], [0, 2.2]], ['D1', 'Device:LED', 82, 50, 180, [0, -2.7], [0, 4.4]]],
    power: [['+3V3', 54, 46], ['GND', 94, 54]],
    wires: [[54, 46, 54, 50, 63, 50], [69, 50, 79, 50], [85, 50, 94, 50, 94, 54]],
};

const ON_POWER = new Set(POWER.parts.map(([ref]) => ref));

function titleBlock(title) {
    return `(title_block (title ${str(title)}) (date "${DATE}") (rev "${REV}") (company "Made up for caca's tests"))`;
}

function kicadSymbol(name) {
    const symbol = SYMBOLS[name];
    const [, short] = name.split(':');
    const line = `(stroke (width ${symbol.thick ?? 0.254}) (type default))`;
    const points = (flat) => pairs(flat).map((point) => `(xy ${onSheet(...point)})`).join(' ');
    const pin = ([number, label, type, x, y, turn, length, hidden]) =>
        `(pin ${type} line (at ${onSheet(x, y)} ${turn}) (length ${onSheet(length)})${hidden ? ' hide' : ''} (name ${str(label)} ${effects(1.27, 0)}) (number ${str(number)} ${effects(1.27, 0)}))`;
    const power = symbol.power && [['1', short, symbol.power, 0, 0, symbol.down ? 270 : 90, 0]];
    const names = symbol.power || symbol.noNames || symbol.bare ? ' hide' : '';
    return `(symbol ${str(name)}${symbol.power ? ' (power)' : ''}${symbol.power || symbol.bare ? ' (pin_numbers hide)' : ''} (pin_names (offset 1.016)${names}) (exclude_from_sim no) (in_bom yes) (on_board yes)
        (property "Reference" "${symbol.power ? '#PWR' : short[0]}" (at 0 0 0) ${effects(1.27, 0, symbol.power ? ' (hide yes)' : '')})
        (property "Value" ${str(short)} (at 0 0 0) ${effects(1.27, 0)})
        (symbol "${short}_0_1"
            ${[
        ...(symbol.rects ?? []).map(([a, b, c, d, fill]) => `(rectangle (start ${onSheet(a, b)}) (end ${onSheet(c, d)}) ${line} (fill (type ${fill})))`),
        ...(symbol.lines ?? []).map((flat) => `(polyline (pts ${points(flat)}) ${line} (fill (type none)))`),
        ...(symbol.circles ?? []).map(([x, y, r]) => `(circle (center ${onSheet(x, y)}) (radius ${onSheet(r)}) ${line} (fill (type none)))`),
        ...(symbol.arcs ?? []).map((arc) => `(arc (start ${onSheet(...arc.slice(0, 2))}) (mid ${onSheet(...arc.slice(2, 4))}) (end ${onSheet(...arc.slice(4))}) ${line} (fill (type none)))`),
    ].join('\n            ')}
        )
        (symbol "${short}_1_1" ${(power ?? symbol.pins).map(pin).join('\n            ')})
    )`;
}

// `path` is the sheet's own, which its symbols keep their references under.
function kicadSheet(sheet, { project, title, key, path, root = true }) {
    let count = 0;
    const next = () => id(`${key}/${count++}`);
    const [flags, first] = [{}, root ? 1 : 20];
    const symbol = ([ref, name, x, y, turn, refAt, valueAt]) => {
        const power = SYMBOLS[name].power;
        const part = PARTS.find((one) => one.ref === ref) ?? { value: name.split(':')[1], footprint: '' };
        // Text turns with its symbol, so that it is turned back here.
        const text = ([dx, dy, side], hide) => `(at ${onSheet(x + dx, y + dy)} ${turn % 180}) ${effects(1.27, 0, (side ? ` (justify ${side})` : '') + (hide ? ' (hide yes)' : ''))}`;
        const pins = power ? [['1']] : SYMBOLS[name].pins;
        return `(symbol (lib_id ${str(name)}) (at ${onSheet(x, y)} ${turn}) (unit 1) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) ${id(`sch/${ref}`)}
    (property "Reference" "${ref}" ${text(refAt, power)})
    (property "Value" ${str(part.value)} ${text(valueAt)})
    (property "Footprint" ${str(part.footprint)} ${text([0, 0], true)})
    ${pins.map(([number]) => `(pin "${number}" ${id(`sch/${ref}/${number}`)})`).join(' ')}
    (instances (project ${str(project)} (path "${path}" (reference "${ref}") (unit 1)))))`;
    };
    const powers = (sheet.power ?? []).map(([name, x, y]) => {
        const kind = name === 'PWR_FLAG' ? 'FLG' : 'PWR';
        flags[kind] = (flags[kind] ?? first - 1) + 1;
        return [`#${kind}0${flags[kind]}`, `power:${name}`, x, y, 0, [0, 0], [0, SYMBOLS[`power:${name}`].down ? 3.2 : -2.8]];
    });
    const parts = [...sheet.parts, ...powers];
    const plain = effects(1.27, 0, ' (justify left bottom)');
    const { children = [] } = sheet;
    return `(kicad_sch (version 20231120) (generator "eeschema") (generator_version "8.0") ${id(key)} (paper "${sheet.paper}")
${titleBlock(title)}
(lib_symbols
    ${[...new Set(parts.map(([, name]) => name))].map(kicadSymbol).join('\n    ')}
)
${[
        ...(sheet.boxes ?? []).flatMap(([x1, y1, x2, y2, name]) => [
            `(rectangle (start ${onSheet(x1, y1)}) (end ${onSheet(x2, y2)}) (stroke (width 0) (type dash)) (fill (type none)) ${next()})`,
            `(text ${str(name)} (exclude_from_sim no) (at ${onSheet(x1 + 2, y1 + 4)} 0) ${effects(2, 0.4, ' (justify left bottom)')} ${next()})`,
        ]),
        ...(sheet.notes ?? []).map(([text, x, y]) => `(text ${str(text)} (exclude_from_sim no) (at ${onSheet(x, y)} 0) ${effects(1.27, 0, ' (justify left top)')} ${next()})`),
        ...(sheet.junctions ?? []).map((at) => `(junction (at ${onSheet(...at)}) (diameter 0) (color 0 0 0 0) ${next()})`),
        ...(sheet.noConnects ?? []).map((at) => `(no_connect (at ${onSheet(...at)}) ${next()})`),
        ...sheet.wires.flatMap((wire) => segments(pairs(wire))).map(([a, b]) => `(wire (pts (xy ${onSheet(...a)}) (xy ${onSheet(...b)})) (stroke (width 0) (type default)) ${next()})`),
        ...(sheet.labels ?? []).map(([name, x, y]) => `(label "${name}" (at ${onSheet(x, y)} 0) (fields_autoplaced yes) ${plain} ${next()})`),
        ...(sheet.outputs ?? []).map(([name, x, y]) => `(hierarchical_label "${name}" (shape output) (at ${onSheet(x, y)} 0) (fields_autoplaced yes) ${effects(1.27, 0, ' (justify left)')} ${next()})`),
        ...parts.map(symbol),
        ...children.map((child, k) => `(sheet (at ${onSheet(child.x, child.y)}) (size ${onSheet(child.width, child.height)}) (fields_autoplaced yes) (stroke (width 0.1524) (type solid)) (fill (color 0 0 0 0)) ${id(`sheet/${child.name}`)}
    (property "Sheetname" "${child.name}" (at ${onSheet(child.x, child.y - 0.6)} 0) ${plain})
    (property "Sheetfile" "${child.file}" (at ${onSheet(child.x, child.y + child.height + 0.5)} 0) ${effects(1.27, 0, ' (justify left top)')})
    ${child.pin ? `(pin "${child.pin[0]}" output (at ${onSheet(child.pin[1], child.pin[2])} 0) ${effects(1.27, 0, ' (justify right)')} ${next()})` : ''}
    (instances (project ${str(project)} (path "${path}" (page "${k + 2}")))))`),
    ].join('\n')}
${root ? '(sheet_instances (path "/" (page "1")))\n' : ''})
`;
}

export function kicadProject() {
    const root = `/${uuid('sheet')}`;
    const settings = {
        board: { design_settings: { defaults: { board_outline_line_width: 0.1, silk_line_width: 0.12, silk_text_size_h: 0.8, silk_text_size_v: 0.8 }, rules: { min_clearance: 0.2, min_track_width: 0.2, min_via_diameter: 0.6 } } },
        meta: { filename: `${TITLE}.kicad_pro`, version: 1 },
        net_settings: { classes: [{ name: 'Default', clearance: 0.2, track_width: 0.25, via_diameter: VIA.size, via_drill: VIA.drill }], meta: { version: 3 } },
        schematic: { legacy_lib_dir: '', legacy_lib_list: [] },
        sheets: [[uuid('sheet'), 'Root'], [uuid('sheet/Power'), 'Power']],
        text_variables: {},
    };
    return {
        'blinky/blinky.kicad_pro': `${JSON.stringify(settings, null, 2)}\n`,
        'blinky/blinky.kicad_pcb': kicadBoard(),
        'blinky/blinky.kicad_sch': kicadSheet(MAIN, { project: TITLE, title: 'USB-C blinker', key: 'sheet', path: root }),
        'blinky/power.kicad_sch': kicadSheet(POWER, { project: TITLE, title: 'USB-C blinker: power', key: 'power', path: `${root}/${uuid('sheet/Power')}`, root: false }),
    };
}

export function oneSheet() {
    return kicadSheet(SMALL, { project: 'one', title: 'One LED', key: 'one', path: `/${uuid('one')}` });
}

// A schematic several sheets deep: each of these names a sheet with the ones on it.
// The outputs are one file, used three times.
const DEEP = {
    Power: { 'USB input': {}, Regulators: { Digital: {}, Analogue: {} } },
    Controller: {},
    Outputs: { 'Output 1': {}, 'Output 2': {}, 'Output 3': {} },
};
export function deepSchematic() {
    const files = { 'mixer.kicad_pro': '{}\n' };
    const fileOf = (name) => `${name.replace(/ \d$/, '').toLowerCase().replaceAll(' ', '-')}.kicad_sch`;
    const add = (name, under, path, root) => {
        const children = Object.keys(under).map((child, k) => ({ name: child, file: fileOf(child), x: 20 + 40 * (k % 4), y: 70 + 26 * Math.floor(k / 4), width: 30, height: 16 }));
        files[fileOf(name)] = kicadSheet({ ...SMALL, children }, { project: 'mixer', title: name, key: `deep/${name}`, path, root });
        for (const [child, more] of Object.entries(under)) add(child, more, `${path}/${uuid(`sheet/${child}`)}`, false);
    };
    add('Mixer', DEEP, `/${uuid('deep/Mixer')}`, true);
    return files;
}

// The same small circuit as KiCad 5 wrote it, in thousandths of an inch.
export function oldSchematic() {
    const mil = (...values) => values.map((v) => Math.round(v * 50)).join(' ');
    const parts = [...SMALL.parts, ...SMALL.power.map(([name, x, y], i) => [`#PWR0${i + 1}`, `power:${name}`, x, y, 0, [0, 0], [0, name === 'GND' ? 3.2 : -2.8]])];
    const matrix = { 0: '1    0    0    -1', 90: '0    -1   -1   0', 180: '-1   0    0    1' };
    const comps = parts.map(([ref, name, x, y, turn, refAt, valueAt], i) => {
        const { value, footprint } = PARTS.find((part) => part.ref === ref) ?? { value: name.split(':')[1], footprint: '' };
        const field = (n, text, [dx, dy], hide) => `F ${n} "${text}" ${turn === 90 ? 'V' : 'H'} ${mil(x + dx, y + dy)} 50  000${hide ? 1 : 0} C CNN`;
        return `$Comp\nL ${name} ${ref}\nU 1 1 5F00000${i + 1}\nP ${mil(x, y)}\n${field(0, ref, refAt, ref[0] === '#')}\n${field(1, value, valueAt)}\n${field(2, footprint, [0, 0], true)}\n${field(3, '~', [0, 0], true)}\n\t1    ${mil(x, y)}\n\t${matrix[turn]}\n$EndComp`;
    });
    const lib = parts.map(([, name]) => {
        const { pins, rects = [], lines = [], power, down, thick = 0.254 } = SYMBOLS[name];
        const [, short] = name.split(':');
        const width = Math.round(thick / 0.0254);
        const way = { 0: 'R', 90: 'U', 180: 'L', 270: 'D' };
        return `#\n# ${name.replace(':', '_')}\n#\nDEF ${name.replace(':', '_')} ${power ? '#PWR' : short[0]} 0 0 N N 1 F ${power ? 'P' : 'N'}
F0 "${power ? '#PWR' : short[0]}" 0 150 50 H ${power ? 'I' : 'V'} C CNN\nF1 "${name.replace(':', '_')}" 0 -150 50 H V C CNN\nF2 "" 0 0 50 H I C CNN\nF3 "" 0 0 50 H I C CNN\nDRAW
${[
            ...rects.map(([a, b, c, d]) => `S ${mil(a, b, c, d)} 0 1 ${width} N`),
            ...lines.map((flat) => `P ${flat.length / 2} 0 1 ${width} ${mil(...flat)} N`),
            ...(power ? [['1', short, '', 0, 0, down ? 270 : 90, 0]] : pins).map(([number, label, , x, y, turn, length]) => `X ${label} ${number} ${mil(x, y, length)} ${way[turn]} 50 50 1 1 ${power ? 'W N' : 'P'}`),
        ].join('\n')}
ENDDRAW\nENDDEF`;
    });
    return {
        'old.sch': `EESchema Schematic File Version 4\nEELAYER 30 0\nEELAYER END\n$Descr A5 8268 5827\nencoding utf-8\nSheet 1 1\nTitle "One LED"\nDate "${DATE}"\nRev "${REV}"\nComp ""\nComment1 ""\nComment2 ""\nComment3 ""\nComment4 ""\n$EndDescr
${comps.join('\n')}\n${SMALL.wires.flatMap((wire) => segments(pairs(wire))).map(([a, b]) => `Wire Wire Line\n\t${mil(...a, ...b)}`).join('\n')}\n$EndSCHEMATC\n`,
        'old-cache.lib': `EESchema-LIBRARY Version 2.4\n#encoding utf-8\n${lib.join('\n')}\n#\n#End Library\n`,
    };
}

// The board as the page Interactive HTML BOM writes, less its scripts: in their
// place is one that would say so if the page were ever run.
export function ibomPage({ packed = null } = {}) {
    const at = ([x, y]) => [BOARD.x + x, BOARD.y + y];
    const line = (points, width) => segments(points).map(([start, end]) => ({ type: 'segment', start: at(start), end: at(end), width }));
    const footprints = PARTS.map((part) => {
        const side = part.back ? 'B' : 'F';
        const { pads: own, courtyard: [ax, ay, bx, by] } = FOOTPRINTS[part.footprint];
        return {
            ref: part.ref,
            layer: side,
            center: at([part.x, part.y]),
            bbox: { pos: at([part.x, part.y]), relpos: [ax, ay], size: [bx - ax, by - ay], angle: part.turn },
            drawings: [],
            pads: own.map(([number, shape, px, py, w, h, dw = 0, dh = 0]) => ({
                layers: dw ? ['F', 'B'] : [side],
                pos: at(place(part, px, py)),
                size: [w, h],
                angle: part.turn,
                shape: { rr: 'roundrect', rect: 'rect' }[shape] ?? (w === h ? 'circle' : 'oval'),
                radius: Math.min(w, h) / 4,
                ...(dw ? { type: 'th', drillshape: dw === dh ? 'circle' : 'oblong', drillsize: [dw, dh] } : { type: 'smd' }),
                ...(part.nets[number] && { net: part.nets[number] }),
                ...(number === '1' && { pin1: 1 }),
            })),
        };
    });
    const groups = new Map();
    PARTS.forEach((part, k) => {
        if (part.footprint === HOLE) return;
        const key = `${part.value}/${part.footprint}`;
        groups.set(key, [...(groups.get(key) ?? []), [part.ref, k]]);
    });
    const silk = (side) => PARTS.filter(({ back }) => (back ? 'B' : 'F') === side)
        .flatMap((part) => FOOTPRINTS[part.footprint].silk.flatMap((flat) => line(pairs(flat).map(([x, y]) => place(part, x, y)), 0.12)));
    const data = {
        ibom_version: 'v2.9.0',
        edges_bbox: { minx: BOARD.x, miny: BOARD.y, maxx: BOARD.x + BOARD.width, maxy: BOARD.y + BOARD.height },
        edges: outline().flatMap(([from, to, , , centre], k) => [
            ...line([from, to], 0.1),
            { type: 'arc', start: at(centre), radius: BOARD.corner, startangle: 90 * k - 90, endangle: 90 * k, width: 0.1 },
        ]),
        drawings: { silkscreen: { F: silk('F'), B: silk('B') }, fabrication: { F: [], B: [] } },
        footprints,
        metadata: { title: TITLE, revision: REV, company: '', date: DATE },
        bom: {
            both: [...groups.values()], F: [], B: [],
            skipped: PARTS.flatMap((part, k) => (part.footprint === HOLE ? [k] : [])),
            fields: Object.fromEntries(PARTS.map((part, k) => [k, [part.value, part.footprint.split(':')[1]]])),
        },
        tracks: Object.fromEntries(['F', 'B'].map((side) => [side, [
            ...TRACKS.filter(([, on]) => on === side).flatMap(([net, , width, flat]) => segments(pairs(flat)).map(([start, end]) => ({ start: at(start), end: at(end), width, net }))),
            ...VIAS.map(([net, x, y]) => ({ start: at([x, y]), end: at([x, y]), width: VIA.size, net, drillsize: VIA.drill })),
        ]])),
        nets: ['', ...new Set(PARTS.flatMap((part) => Object.values(part.nets)))],
    };
    const written = packed ? `JSON.parse(LZString.decompressFromBase64("${packed(JSON.stringify(data))}"))` : JSON.stringify(data);
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Interactive BOM for KiCAD</title>
<script>
var config = {"fields": ["Value", "Footprint"], "highlight_pin1": "none"}
var pcbdata = ${written}
parent.ibomRan = window.ibomRan = true; document.title = 'The page ran';
</script></head>
<body><div id="topmostdiv">Interactive BOM</div></body>
</html>
`;
}

// ---- The parts' 3D models

/** The project with 3D models named for some of its parts: `models` are footprint names and the text of what names them. */
export function withModels(project, models, after = '') {
    return Object.fromEntries(Object.entries(project).map(([path, text]) => {
        if (!path.endsWith('.kicad_pcb')) return [path, text];
        for (const [name, model] of Object.entries(models)) text = text.replaceAll(`(footprint ${str(name)} `, `(footprint ${str(name)} ${model} `);
        return [path, text.replace(/\)\s*$/, `${after})\n`)];
    }));
}
export const modelOf = (path, { offset = [0, 0, 0], scale = [1, 1, 1], rotate = [0, 0, 0], more = '' } = {}) => `(model ${str(path)} ${more} (offset (xyz ${nums(...offset)})) (scale (xyz ${nums(...scale)})) (rotate (xyz ${nums(...rotate)})))`;

// A box in tenths of an inch, as KiCad's VRML models are.
export const vrmlBox = ([x, y, z], [r, g, b]) => `#VRML V2.0 utf8
Shape {
  appearance Appearance { material Material { diffuseColor ${r} ${g} ${b} } }
  geometry IndexedFaceSet {
    coord Coordinate { point [ 0 0 0, ${x} 0 0, ${x} ${y} 0, 0 ${y} 0, 0 0 ${z}, ${x} 0 ${z}, ${x} ${y} ${z}, 0 ${y} ${z} ] }
    coordIndex [ 0 3 2 1 -1 4 5 6 7 -1 0 1 5 4 -1 1 2 6 5 -1 2 3 7 6 -1 3 0 4 7 -1 ]
  }
}
`;
