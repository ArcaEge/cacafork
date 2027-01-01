// The colours of boards and schematics. Each is a CSS variable, like the 3D
// view's in ../theme.js, so a page's theme covers these too. docs/theming.md
// lists them.

const INNER = ['#5fb85f', '#c9922e', '#4fcbcb', '#db628b', '#a7a5c6', '#e8b2a7', '#ed7c33', '#5bc3eb'];

const VARIABLES = {
    backdrop: ['--cad-board-backdrop', '#101418'],
    top: ['--cad-board-top', '#d4473f'],
    bottom: ['--cad-board-bottom', '#4a7fd0'],
    ...Object.fromEntries(INNER.map((colour, k) => [`inner${k}`, [`--cad-board-inner-${k + 1}`, colour]])),
    topSilk: ['--cad-board-top-silk', '#f2eecb'],
    bottomSilk: ['--cad-board-bottom-silk', '#e3b7aa'],
    topMask: ['--cad-board-top-mask', '#c060f0'],
    bottomMask: ['--cad-board-bottom-mask', '#20d0c0'],
    topPaste: ['--cad-board-top-paste', '#b8b0b0'],
    bottomPaste: ['--cad-board-bottom-paste', '#a8b0b8'],
    outline: ['--cad-board-outline', '#ffcc00'],
    // Every other layer. Those with a colour of their own take this one where a theme
    // gives it and not theirs.
    drawing: ['--cad-board-drawing', '#9a9a9a'],
    topFab: ['--cad-board-top-fab', 'var(--cad-board-drawing, #afafaf)'],
    bottomFab: ['--cad-board-bottom-fab', 'var(--cad-board-drawing, #585d84)'],
    topCourtyard: ['--cad-board-top-courtyard', 'var(--cad-board-drawing, #ff26e2)'],
    bottomCourtyard: ['--cad-board-bottom-courtyard', 'var(--cad-board-drawing, #26e9ff)'],
    topAdhesive: ['--cad-board-top-adhesive', 'var(--cad-board-drawing, #840084)'],
    bottomAdhesive: ['--cad-board-bottom-adhesive', 'var(--cad-board-drawing, #000084)'],
    comments: ['--cad-board-comments', 'var(--cad-board-drawing, #5994dc)'],
    eco1: ['--cad-board-eco-1', 'var(--cad-board-drawing, #b4dbd2)'],
    eco2: ['--cad-board-eco-2', 'var(--cad-board-drawing, #d8c852)'],
    margin: ['--cad-board-margin', 'var(--cad-board-drawing, #ff26e2)'],
    // The grid and the edge of the page, and the page's border and title block.
    grid: ['--cad-board-grid', '#848484'],
    page: ['--cad-board-page', '#c872ab'],
    // What is selected on a board, and the measuring line.
    picked: ['--cad-board-picked', '#ffffff'],
    measured: ['--cad-board-measured', '#ffcc00'],

    // The paper, and what is around it.
    paper: ['--cad-sheet-paper', '#20262c'],
    desk: ['--cad-sheet-desk', '#15191d'],
    wire: ['--cad-sheet-wire', '#62c370'],
    bus: ['--cad-sheet-bus', '#8aa4ff'],
    label: ['--cad-sheet-label', '#e8ebee'],
    symbol: ['--cad-sheet-symbol', '#e58d7d'],
    symbolFill: ['--cad-sheet-symbol-fill', '#2e2c27'],
    name: ['--cad-sheet-name', '#62c6c6'],
    field: ['--cad-sheet-field', '#c993e2'],
    number: ['--cad-sheet-number', '#d98374'],
    sheet: ['--cad-sheet-sheet', '#d2b45c'],
    note: ['--cad-sheet-note', '#93abff'],
    frame: ['--cad-sheet-frame', '#6e7a84'],
    // (As strong on the paper as KiCad's is on its own.)
    sheetGrid: ['--cad-sheet-grid', 'color-mix(in srgb, var(--cad-sheet-paper, #20262c) 78%, var(--cad-sheet-label, #e8ebee))'],
    sheetPicked: ['--cad-sheet-picked', '#ff7a45'],
};

// (Worked out by the browser on an element of its own, so that a colour can be
// anything CSS takes, light-dark() and color-mix() among them.)
function read(probe) {
    return Object.fromEntries(Object.entries(VARIABLES).map(([name, [variable, otherwise]]) => {
        probe.style.color = `var(${variable}, ${otherwise})`;
        return [name, getComputedStyle(probe).color];
    }));
}

// The colours at `element`, kept up with the page: `changed()` is called when its
// theme changes.
export function coloursOf(element, changed, signal) {
    const probe = element.appendChild(Object.assign(document.createElement('i'), { hidden: true }));
    const colours = read(probe);
    const check = () => {
        const now = read(probe);
        if (Object.keys(now).every((name) => now[name] === colours[name])) return;
        Object.assign(colours, now);
        changed();
    };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', check, { signal });
    const observer = new MutationObserver(check);
    for (let node = element; node?.nodeType === 1; node = node.parentElement) observer.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    signal.addEventListener('abort', () => observer.disconnect());
    return colours;
}

// How a layer is drawn: the name of its colour, and how solid it is, as KiCad has them. A solid one is also quicker:
// one that isn't is drawn on a canvas of its own first.
const NAMED = {
    'F.Cu': ['top', 1],
    'B.Cu': ['bottom', 1],
    'F.Mask': ['topMask', 0.4],
    'B.Mask': ['bottomMask', 0.4],
    'F.Paste': ['topPaste', 1],
    'B.Paste': ['bottomPaste', 1],
    'F.SilkS': ['topSilk', 1],
    'B.SilkS': ['bottomSilk', 1],
    'Edge.Cuts': ['outline', 1],
    'F.Fab': ['topFab', 1],
    'B.Fab': ['bottomFab', 1],
    'F.CrtYd': ['topCourtyard', 1],
    'B.CrtYd': ['bottomCourtyard', 1],
    'F.Adhes': ['topAdhesive', 1],
    'B.Adhes': ['bottomAdhesive', 1],
    'Cmts.User': ['comments', 1],
    'Eco1.User': ['eco1', 1],
    'Eco2.User': ['eco2', 1],
    'Margin': ['margin', 1],
};
export function layerColour(layer, colours) {
    const inner = /^In(\d+)\.Cu$/.exec(layer.name);
    const [name, alpha] = inner ? [`inner${(Number(inner[1]) - 1) % INNER.length}`, 1] : NAMED[layer.name] ?? ['drawing', 1];
    return { colour: colours[name], alpha };
}

// KiCad's own colours for the parts of a schematic, by value: the reader gives
// each shape the one KiCad draws it in. A colour that isn't here is one its
// maker chose, and stays.
const KICAD = {
    '0,150,0': 'wire',
    '0,0,132': 'bus',
    '15,15,15': 'label',
    '132,0,0': 'symbol',
    '255,255,194': 'symbolFill',
    '0,100,100': 'name',
    '132,0,132': 'field',
    '169,0,0': 'number',
    '114,86,0': 'sheet',
    '0,0,194': 'note',
};
const names = new Map();
export function inkOf(colour) {
    if (!names.has(colour)) {
        const hex = /^#([0-9a-f]{6})$/i.exec(colour);
        const rgb = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : /(\d+),\s*(\d+),\s*(\d+)/.exec(colour)?.slice(1);
        names.set(colour, KICAD[rgb?.map(Number).join(',')] ?? colour);
    }
    return names.get(colour);
}
