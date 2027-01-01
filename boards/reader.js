import { decompress } from 'fzstd';
import { extractKiCad } from './kicanvas/extract';
import { readGerbers } from './gerber.js';
import { decodeBomHtml } from './ibom/decode.js';
import { ibomBoard } from './ibom/board.js';
import { isLegacyLibrary, isLegacySchematic, readLegacySchematic } from './kicadLegacy.js';
import { frameFile } from '../viewer/src/boards/files.js';
import { fillSheetNets } from '../viewer/src/boards/sheetNets.js';

// Reads a circuit board's files, or an interactive BOM's page, into the shapes model.ts describes, which the
// viewer draws. build.js makes one file of this, viewer/src/boards/reader.js,
// for the viewer's worker.

const decoder = new TextDecoder();
// A file kept inside a KiCad one: base64 of zstd between two bars. They are long,
// so they are taken out before the rest is read, and a number left in their place.
const KEPT = /\(data\s+\|([^|]*)\|\s*\)/g;
const HAS_BOARD = /\((footprint|module|segment|arc|via|zone|gr_\w+)\s/;

// Files that turn out to be some other program's, with an ending they share.
const other = (message) => Object.assign(new Error(message), { otherKind: true });

const unpack = (data) => decompress(Uint8Array.from(atob(data.replace(/\s+/g, '')), (c) => c.charCodeAt(0)));
// The files kept in a board, as bytes. One that can't be unpacked is left out.
function unpacked(files, kept) {
    const all = new Map();
    for (const { name, data } of files) {
        if (all.has(name) || !kept[data]) continue;
        try {
            all.set(name, unpack(kept[data]));
        } catch { /* its part is then drawn as if it had none */ }
    }
    return [...all].map(([name, data]) => ({ name, data }));
}

// What a project says of its drawings: the page borders it has in place of KiCad's own, as FrameOf in extract.ts gives
// them, and its text variables.
function projectOf(sources, kept) {
    const project = sources.find(({ name }) => /\.kicad_pro$/i.test(name));
    let settings = {};
    try { settings = JSON.parse(project?.text || '{}') ?? {}; } catch { /* it is drawn without them */ }
    const frameOf = (what, embedded) => {
        const path = frameFile(settings, what);
        const name = path.split('/').pop();
        if (!name) return null;
        if (!path.startsWith('kicad-embed://')) return sources.find((source) => source.name === name)?.text ?? null;
        const inside = embedded.find((file) => file.name === name && kept[file.data]);
        try { return inside ? decoder.decode(unpack(kept[inside.data])) : null; } catch { return null; }
    };
    const variables = Object.entries(settings.text_variables ?? {}).filter(([, value]) => typeof value === 'string');
    return { frameOf, variables: Object.fromEntries(variables) };
}

// `files` are { name, bytes }: a board, a schematic and its sheets, by the
// names they have for each other. The first is the one that was opened.
export async function readKiCad(files) {
    const kept = [];
    const sources = files.map(({ name, bytes }) => ({ name, text: decoder.decode(bytes).replace(KEPT, (all, data) => `(data "${kept.push(data) - 1}")`) }));
    const [opened] = sources;
    if (!opened.text.trim()) throw new Error('the file is empty');
    const legacy = sources.filter(({ text }) => isLegacySchematic(text) || isLegacyLibrary(text));
    const modern = sources.filter((source) => /\.kicad_(sch|pcb)$/i.test(source.name) && source.text.trimStart().startsWith('(kicad_') && source.text.length > 40);
    // (An empty board beside a schematic is what KiCad makes with a new project.)
    const drawn = modern.filter(({ name, text }) => !/\.kicad_pcb$/i.test(name) || HAS_BOARD.test(text));
    if (!drawn.length && !legacy.some(({ text }) => isLegacySchematic(text))) {
        if (modern.length) throw new Error('this board has nothing on it yet');
        throw /\.sch$/i.test(opened.name) ? other("it isn't a KiCad schematic") : new Error("it isn't a KiCad file this preview can read");
    }
    const { frameOf, variables } = projectOf(sources, kept);
    const design = drawn.length ? await extractKiCad(drawn, frameOf, variables) : { board: null, schematic: null };
    if (design.board?.embedded) design.board.embedded = unpacked(design.board.embedded, kept);
    if (!design.schematic && legacy.some(({ text }) => isLegacySchematic(text))) {
        design.schematic = readLegacySchematic(legacy, opened.name.replace(/\.[^.]+$/, ''));
    }
    if (design.schematic) fillSheetNets(design.schematic);
    return design;
}

// `files` are { name, bytes }: the layers and drill files of one board.
export async function readGerber(files) {
    const board = readGerbers(files, '');
    if (!board.items.length && !board.holes.length) {
        throw other(files.length > 1 ? 'these files draw nothing' : "it isn't a Gerber or drill file, or it draws nothing");
    }
    return { board, schematic: null };
}

// `files` is one { name, bytes }: the page an interactive BOM is. Its data is read
// out of the page, and none of its scripts are run. `bom` is its table: `rows` of
// { ids, values }, with the ids of the board's parts.
export async function readIbom([file]) {
    const doc = decodeBomHtml(decoder.decode(file.bytes));
    const { columns, rows } = doc;
    const value = columns.findIndex((column) => /^value$/i.test(column));
    const footprint = columns.findIndex((column) => /^footprint$/i.test(column));
    const rowOf = new Map(rows.flatMap((row) => row.ids.map((id) => [id, row])));
    const board = ibomBoard(doc, (id) => rowOf.get(id)?.values[value]);
    for (const [id, row] of rowOf) board.parts[id].footprint = row.values[footprint];
    const left = doc.footprints.flatMap((part, id) => (part.ref && (part.excluded || !rowOf.has(id)) ? [part.ref] : []));
    return { board, schematic: null, bom: { columns, rows, left, leftLabel: doc.excludedLabel, about: doc.metadata, generator: doc.generator } };
}
