import { gerberBoards } from './sets.js';

// Which files a circuit board is made of, and which of them go together. An
// entry is one of unc's collection entries (see ../files.js).

// Gerber layers by the ending each program gives them: KiCad's and most others',
// then Protel's, Eagle's and Altium's own.
const LAYERS = 'gbr ger gtl gbl gts gbs gto gbo gtp gbp gko gml gm gm1 gm2 gm3 gm4 gm13 gp1 gp2 g1 g2 g3 g4 pho art cmp sol stc sts plc pls crc crs gta gba gdl gdd';
const DRILLS = 'drl xln exc';
const gerber = (label) => ({ label, board: 'gerber', view: 'board', text: true });

// `text` is for an ending other programs use too: such a file is looked at first
// (`isBoardFile`), and shown as text if it is one of theirs.
export const BOARD_KINDS = {
    '.kicad_pcb': { label: 'KiCad board', board: 'kicad', view: 'board' },
    '.kicad_sch': { label: 'KiCad schematic', board: 'kicad', view: 'schematic' },
    '.kicad_pro': { label: 'KiCad project', board: 'kicad', view: 'board' },
    '.sch': { label: 'Schematic', board: 'kicad', view: 'schematic', text: true },
    '.html': { label: 'HTML', board: 'ibom', view: 'board', text: true },
    '.htm': { label: 'HTML', board: 'ibom', view: 'board', text: true },
    ...Object.fromEntries(LAYERS.split(' ').map((ending) => [`.${ending}`, gerber('Gerber')])),
    ...Object.fromEntries(DRILLS.split(' ').map((ending) => [`.${ending}`, gerber('Drill file')])),
};

const endingOf = (name) => (/\.([^./]+)$/.exec(name)?.[1] ?? '').toLowerCase();
const folderOf = (path) => path.slice(0, path.lastIndexOf('/') + 1);

// ---- looking inside ----

const HEAD = 256 * 1024;
const IBOM = /var pcbdata = (JSON\.parse\(LZString\.decompressFromBase64\(|\{)/;
export const EASYEDA_MARKER = 'window.files = ';

// Which program made an interactive BOM, from the start of its page, or null for
// any other page.
export function sniffBomHtml(head) {
    if (IBOM.test(head)) return 'kicad';
    return head.includes(EASYEDA_MARKER) && head.includes('bom_merge') ? 'easyeda' : null;
}

/** Whether a file is what the board reader reads, for an ending that doesn't say. */
export function isBoardFile(kind, bytes) {
    const start = new TextDecoder('latin1').decode(bytes.subarray(0, HEAD));
    if (kind.board === 'ibom') return sniffBomHtml(start) !== null;
    if (kind.board === 'kicad') return start.trimStart().startsWith('EESchema Schematic File');
    // Gerber's commands end in *, and a drill file's header starts with M48.
    return /^\s*(%[A-Z]|G\d|D\d+\*|M48|;|X-?\d)/.test(start) && (/\*\s*[\r\n%]/.test(start) || /^M48/m.test(start) || /^T\d+C/m.test(start));
}

// ---- what goes together ----

const known = new WeakMap();
// The entries as sets.js knows files.
function filesOf(entries) {
    if (!known.has(entries)) {
        known.set(entries, entries.filter((entry) => !entry.encrypted).map((entry) => {
            const ext = endingOf(entry.name);
            const kind = BOARD_KINDS[`.${ext}`]?.board === 'gerber' ? 'gerber' : 'other';
            return { entry, name: entry.name, ext, kind, dir: folderOf(entry.path).replace(/\/$/, ''), size: entry.size ?? 0 };
        }));
    }
    return known.get(entries);
}

// The path a sheet's own `file` points at, from the folder it is in.
function beside(folder, file) {
    const parts = folder.split('/').filter(Boolean);
    for (const part of file.replace(/\\/g, '/').split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
}

// The page border a project's settings name for its board or its schematic, in place of KiCad's own, or ''. It can be
// kept inside the board or schematic, as kicad-embed://name.
export function frameFile(settings, what) {
    const path = settings?.[what === 'board' ? 'pcbnew' : 'schematic']?.page_layout_descr_file;
    return typeof path === 'string' ? path.replace(/\\/g, '/') : '';
}

const SHEETS = /\(property\s+"Sheet\s?file"\s+"([^"]+)"/g;
const OLD_SHEETS = /^F1\s+"([^"]+)"/gm;
const decoder = new TextDecoder();

// A KiCad file with the board and schematic of the same name, and every sheet
// they lead to. Their names are as KiCad's sheets call them.
async function kicadFiles(entry, entries, read) {
    const folder = folderOf(entry.path);
    const byPath = new Map(entries.filter((other) => !other.encrypted).map((other) => [other.path.replace(/^\//, ''), other]));
    const files = new Map();
    const add = async (found, name) => {
        const bytes = await read(found);
        files.set(name, { name, bytes });
        const sheets = decoder.decode(bytes).matchAll(name.toLowerCase().endsWith('.sch') ? OLD_SHEETS : SHEETS);
        await Promise.all([...new Set([...sheets].map(([, file]) => file))].map((file) => {
            const sheet = byPath.get(beside(folder, file));
            // (Marked as had before it is read, for sheets that share one.)
            if (!sheet || files.has(file) || !/\.(kicad_)?sch$/i.test(file)) return null;
            files.set(file, null);
            return add(sheet, file);
        }));
    };
    await add(entry, entry.name);
    const stem = entry.path.replace(/\.[^./]+$/, '').replace(/^\//, '');
    const old = entry.name.toLowerCase().endsWith('.sch');
    const others = old ? ['kicad_pcb'] : ['kicad_pcb', 'kicad_sch', 'kicad_pro'];
    for (const ending of others) {
        const other = byPath.get(`${stem}.${ending}`);
        if (other && !files.has(other.name)) await add(other, other.name);
    }
    if (!old && !files.has(`${stem.split('/').pop()}.kicad_sch`) && byPath.has(`${stem}.sch`)) {
        const other = byPath.get(`${stem}.sch`);
        await add(other, other.name);
    }
    // A page border of its own, wherever its maker keeps it.
    const project = [...files.values()].find((file) => file?.name.endsWith('.kicad_pro'));
    if (project) {
        let settings = null;
        try { settings = JSON.parse(decoder.decode(project.bytes)); } catch { /* it has KiCad's own */ }
        for (const path of new Set(['board', 'schematic'].map((what) => frameFile(settings, what)))) {
            const name = path.split('/').pop();
            if (!name || path.startsWith('kicad-embed://') || files.has(name)) continue;
            const frame = byPath.get(beside(folder, path.replace(/^\$[{(]\w+[)}]\/*/, ''))) ?? entries.find((other) => other.name === name && !other.encrypted);
            if (frame) files.set(name, { name, bytes: await read(frame) });
        }
    }
    // KiCad 5 draws its symbols from a library saved beside the schematic.
    if ([...files.keys()].some((name) => name.toLowerCase().endsWith('.sch'))) {
        const cache = byPath.get(`${stem}-cache.lib`) ?? entries.find((other) => folderOf(other.path) === folder && other.name.endsWith('-cache.lib'));
        if (cache) files.set(cache.name, { name: cache.name, bytes: await read(cache) });
    }
    return [...files.values()].filter(Boolean);
}

// ---- the parts' 3D models ----

const MODEL = /\.(step|stp|stpz|step\.gz|stp\.gz|wrl|wrz|igs|iges|brep|brp)$/i;
const plainPath = (path) => path.replace(/\\/g, '/').replace(/^\/+/, '');

// Finds the 3D models a KiCad board names, among the files it came with: gives a
// function from a path in the board to an entry, or null. A path can start at the
// project's folder, or anywhere on its maker's computer, so one that isn't there
// is looked for by name, in the folder most like its own. A model can be saved as
// both VRML and STEP, and either will do.
export function modelFinder(entry, entries) {
    const folder = folderOf(plainPath(entry.path));
    const byPath = new Map();
    const byStem = new Map();
    for (const other of entries) {
        if (other.encrypted || !MODEL.test(other.name)) continue;
        const path = plainPath(other.path).toLowerCase();
        byPath.set(path, other);
        const stem = other.name.replace(MODEL, '').toLowerCase();
        if (!byStem.has(stem)) byStem.set(stem, []);
        byStem.get(stem).push({ entry: other, path });
    }
    return (named) => {
        const path = plainPath(named).replace(/^\$[{(]\w+[)}]\/*/, '');
        const own = byPath.get(beside(folder, path).toLowerCase());
        if (own) return own;
        const wanted = path.toLowerCase().split('/').reverse();
        const likeness = (found) => {
            const parts = found.split('/').reverse();
            let same = 1;
            while (same < parts.length && parts[same] === wanted[same]) same++;
            return same * 2 + (parts[0] === wanted[0] ? 1 : 0);
        };
        const all = byStem.get(wanted[0].replace(MODEL, '')) ?? [];
        return all.reduce((best, one) => (!best || likeness(one.path) > likeness(best.path) ? one : best), null)?.entry ?? null;
    };
}

// A model in the library that comes with KiCad, as { name, version }: its folder and
// file there, and which KiCad's, or null for any other path. Only a path that says it
// is KiCad's own counts, as a page may ask for it by that name.
const LIBRARY = /^(?:\$[{(](?:KICAD(\d*)_3DMODEL_DIR|KISYS3DMOD)[)}]|.*\/kicad[^/]*(?:\/.*)?\/(?:3dmodels|packages3d))\/+([^/]+\.3dshapes\/[^/]+)\.(?:step|stp|wrl)$/i;
export function libraryModel(path) {
    const [, version, name] = LIBRARY.exec(path.replace(/\\/g, '/')) ?? [];
    return name ? { name: `${name}.step`, version: Number(version) || null } : null;
}

// What to give the reader for one file, with the ones it needs beside it: a
// board's other layers, or a schematic's sheets. `read(entry)` gives bytes.
export async function boardFiles(entry, entries, kind, read) {
    const all = entries.includes(entry) ? entries : [entry];
    if (kind.board === 'kicad') return kicadFiles(entry, all, read);
    if (kind.board === 'ibom') return [{ name: entry.name, bytes: await read(entry) }];
    const set = gerberBoards(filesOf(all)).find((board) => board.files.some((file) => file.entry === entry));
    const layers = set ? set.files.map((file) => file.entry) : [entry];
    return Promise.all(layers.map(async (layer) => ({ name: layer.name, bytes: await read(layer) })));
}

// The one circuit board some files are for, as the entry to open: a KiCad
// project's, else a set of Gerbers', else an interactive BOM. Null where there is
// none, or more than one.
export function boardOf(entries) {
    const files = filesOf(entries);
    const only = (list) => (list.length === 1 ? list[0].entry : null);
    // (KiCad's own backups, and libraries that came with a project, are neither.)
    const usual = files.filter(({ entry, name }) => !/(^|\/)([^/]*-backups|[^/]+\.pretty|node_modules|\.git)\//i.test(entry.path) && !name.startsWith('_autosave-'));
    const of = (ending) => usual.filter(({ ext }) => ext === ending);
    const boards = of('kicad_pcb');
    const project = only(of('kicad_pro'));
    if (project) {
        const stem = project.path.replace(/\.[^./]+$/, '.');
        const own = usual.filter(({ entry }) => entry.path === `${stem}kicad_pcb` || entry.path === `${stem}kicad_sch`);
        if (own.length) return (own.find(({ ext }) => ext === 'kicad_pcb') ?? own[0]).entry;
    }
    if (boards.length) return only(boards);
    const sheets = of('kicad_sch');
    if (sheets.length) return only(sheets);
    // (A .sch can be another program's: one of KiCad's has its library beside it.)
    if (files.some(({ name }) => name.endsWith('-cache.lib')) && of('sch').length) return only(of('sch'));
    const sets = gerberBoards(files).filter((board) => board.files.length > 1);
    if (sets.length) return sets.length === 1 ? (sets[0].files.find(({ ext, name }) => ext === 'gtl' || /F[_.]Cu/i.test(name)) ?? sets[0].files[0]).entry : null;
    return only(usual.filter(({ ext, name }) => /^html?$/.test(ext) && /ibom|interactive.?(html)?.?bom/i.test(name)));
}
