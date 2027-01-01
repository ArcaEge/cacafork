// From FART (see boards/NOTICES.md): the order a board's layers are drawn and listed
// in, and their names.

// A side's layers and the drawings', each from the lowest up.
const SIDE_ORDER = ['Fab', 'CrtYd', 'Adhes', 'Paste', 'SilkS', 'Mask', 'Cu'];
const DRAWN_LAST = ['Margin', 'Edge.Cuts', 'Eco2.User', 'Eco1.User', 'Cmts.User', 'Dwgs.User'];

function innerNumber(name) {
    return Number(/^In(\d+)\.Cu$/.exec(name)?.[1] ?? 0);
}

const sideOf = (layer) => /^([FB])\.(\w+)/.exec(layer?.name);

// The order to draw layers in, from the lowest up, as KiCad has it: the back, inner copper, the front with its copper
// on top, and the drawings over them. The active layer, `top`, comes up over them all and brings the rest of its side
// with it. Turning the board over changes none of it.
export function drawOrder(layers, top = -1) {
    const active = layers[top];
    const raised = sideOf(active)?.[1];
    const rank = (layer, index) => {
        const [, side, kind] = sideOf(layer) ?? [];
        const up = index === top ? (layer.kind === 'copper' ? 1000 : 2000) : side && side === raised ? 1000 : 0;
        if (side) return up + (side === 'F' ? 400 : 100) + SIDE_ORDER.indexOf(kind);
        if (layer.kind === 'copper') return up + 300 - innerNumber(layer.name);
        const last = DRAWN_LAST.indexOf(layer.name);
        if (last >= 0) return up + 600 + last;
        return up + 599 - Number(/^User\.(\d+)$/.exec(layer.name)?.[1] ?? 50);
    };
    return layers
        .map((layer, index) => ({ index, rank: rank(layer, index) }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map(({ index }) => index);
}

const UI_KIND_ORDER = ['copper', 'mask', 'paste', 'silk', 'adhesive', 'fab', 'courtyard', 'edge', 'margin', 'user'];

const STACK = [
    'F.SilkS',
    'F.Paste',
    'F.Mask',
    'F.Cu',
    'B.Cu',
    'B.Mask',
    'B.Paste',
    'B.SilkS',
    'Edge.Cuts',
    'F.Fab',
    'B.Fab',
    'F.CrtYd',
    'B.CrtYd',
    'F.Adhes',
    'B.Adhes',
    'Margin',
    'Dwgs.User',
    'Cmts.User',
    'Eco1.User',
    'Eco2.User',
];

// The layer list's order: the board's stack from the top silkscreen down to the bottom one, then the outline and the
// drawing-only layers.
export function listOrder(layers) {
    const sideRank = { top: 0, inner: 1, bottom: 2, none: 3 };
    const rank = (layer) => {
        if (layer.kind === 'copper' && layer.side === 'inner') return STACK.indexOf('F.Cu') + innerNumber(layer.name) / 1000;
        const i = STACK.indexOf(layer.name);
        if (i >= 0) return i;
        const user = /^User\.(\d+)$/.exec(layer.name);
        if (user) return 100 + Number(user[1]);
        return 1000 + UI_KIND_ORDER.indexOf(layer.kind) * 10 + sideRank[layer.side];
    };
    return layers
        .map((layer, index) => ({ index, rank: rank(layer) }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map(({ index }) => index);
}

const TITLES = {
    'F.Cu': 'Top copper',
    'B.Cu': 'Bottom copper',
    'F.Mask': 'Top solder mask',
    'B.Mask': 'Bottom solder mask',
    'F.Paste': 'Top paste',
    'B.Paste': 'Bottom paste',
    'F.SilkS': 'Top silkscreen',
    'B.SilkS': 'Bottom silkscreen',
    'F.Adhes': 'Top adhesive',
    'B.Adhes': 'Bottom adhesive',
    'F.Fab': 'Top fabrication',
    'B.Fab': 'Bottom fabrication',
    'F.CrtYd': 'Top courtyard',
    'B.CrtYd': 'Bottom courtyard',
    'Edge.Cuts': 'Board outline',
    'Dwgs.User': 'Drawings',
    'Cmts.User': 'Comments',
    'Eco1.User': 'Eco 1',
    'Eco2.User': 'Eco 2',
};

// A layer's name in plain words, such as Top copper for F.Cu or Inner 2 for In2.Cu.
export function layerTitle(layer) {
    const inner = /^In(\d+)\.Cu$/.exec(layer.name);
    if (inner) return `Inner ${inner[1]}`;
    return TITLES[layer.name] ?? layer.name;
}

// The copper layer after `top` in the list, or with `by` -1 the one before, round and round past those that don't
// count (`counts(k)`). From any other layer it is the board's far side, or its near one. Gives `top` where there is none.
export function nextCopper(layers, top, by, counts = () => true) {
    const copper = listOrder(layers).filter((k) => layers[k].kind === 'copper' && (k === top || counts(k)));
    if (!copper.length) return top;
    const at = copper.indexOf(top);
    if (at < 0) return copper.at(by > 0 ? -1 : 0);
    return copper[(at + by + copper.length) % copper.length];
}
