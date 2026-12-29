/*! @license
How the key files are picked follows Hack Club's fart, https://github.com/hackclub/fart
(src/hurt/core/classify.ts and src/hurt/viewers/gerber/sets.ts), under this licence:

MIT License

Copyright (c) 2026 Hack Club

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// Which of a project's files matter, by their names, folders and sizes alone:
// its readme, designs, boards, parts lists, drawings and firmware. A file needs
// no preview to be one of them.

const set = (words) => new Set(words.split(' '));
const SOLID = set('step stp stpz stpa iges igs brep brp x_t x_b xmt_txt xmt_bin sat sab smt smb jt pvz');
const ASSEMBLY = set('fcstd f3d f3z sldasm iam ad_asm easm catproduct prt par psm 3dm ics shapr solidcraft onshape-bundle');
const PART_OF = { sldprt: 'sldasm', ipt: 'iam', ad_prt: 'ad_asm', eprt: 'easm', catpart: 'catproduct' };
// (And designs whose shapes can't be read yet.)
const MESH = set('stl obj ply 3mf gltf glb usd usda usdc usdz dae fbx amf wrl 3ds blend skp skb rvt rfa vwx z3 z3prt z3asm 3dxml prc');
// Shapes too, but a project with any of the above is about those.
const MADE = set('gcode scad');
const BOARD = {
    kicad_pro: 0, epro: 0, epro2: 0, eprj: 0, prjpcb: 0, lpp: 0,
    kicad_sch: 1, schdoc: 1, fzz: 1, kicad_pcb: 2, pcbdoc: 2, lppz: 2, sch: 3, brd: 4, lbr: 5, elibz: 5, fzpz: 5,
};
const DRILL = set('drl xln exc');
const GERBER = set('gbr ger gtl gbl gts gbs gto gbo gtp gbp gko gml gm gm1 gm2 gm3 gm4 gm13 gp1 gp2 g1 g2 g3 g4 gta gba pho art cmp sol stc sts plc pls drl xln exc');
// What these are called means other things too, so one by itself says nothing.
const LOOSE = set('art cmp sol stc sts plc pls exc');
const TABLE = set('csv tsv xlsx xlsm xls ods');
const DRAWING = set('dxf dwg pdf slddrw idw dft edrw docx pptx');
const ARCHIVE = set('zip rar 7z tgz gz');
const CODE = set('ino pde c h cc cpp cxx hh hpp s asm ld py rs go zig js mjs ts cs java lua json jsonc yaml yml toml ini cfg conf cmake overlay keymap dts dtsi uf2 hex sh');

const LIBRARY = /(^|\/)([^/]+\.(pretty|3dshapes)|libraries|node_modules|\.git|[^/]*-?backups?|__pycache__|CMakeFiles|\.pio(envs)?|\.build|\.esphome|qmk_firmware|kmk_firmware[^/]*|adafruit-circuitpython-[^/]*)\//i;
const LEFTOVER = /(^|\/)(OldVersions\/|_autosave-|~\$|\._)|\.(c|cc|cpp|s)\.obj$/i;
const NOTES = /\.(md|markdown|mdx)$/i;
const README = /^readme(\.(md|markdown|mdx|txt|rst))?$/i;
const JOURNAL = /^journal(\.(md|markdown|mdx|txt))?$/i;
const PARTS = /bom(?!b)|bill[ _-]?of[ _-]?materials|parts?[ _-]?list/i;
const PARTS_PAGE = /(^|[^a-z])i?bom([^a-z].*)?\.html?$/i;
const GERBER_ZIP = /gerber|fab|manufactur|production|jlc|pcbway|(^|[^a-z])cam([^a-z]|$)/i;
const NOT_GERBER_ZIP = /odb|stl|step|stp|3mf|firmware|kmk|qmk|pnp|\.pos/i;
const SKETCH = /(^|\/)(main\.(c|cpp|py|rs)|code\.py|boot\.py|kb\.py|keymap\.(c|json)|[^/]+\.ino|[^/]+\.keymap)$/i;
const SETTINGS = /(^|\/)(keyboard\.json|platformio\.ini)$/i;
const FIRMWARE = /(^|\/)(firmware|software|fw)\//i;
const SOURCE = /^(src|code)\//i;
const COPY = /\s*\(\d+\)$|[ _-]*copy$/i;
const VERSION = /[ _-]*(v|ver|version|rev)[ _-]*(\d+)([._]\d+)*$/i;
const WHOLE = /assembl|(^|[^a-z])(asm|full|complete|whole)([^a-z]|$)/i;
const COMPONENTS = /3d|model|step|package|footprint|lib|component/i;

// How many of a group show before "Show more".
const SHOWN = 12;
// A solid this many times smaller than the largest is taken for one of its parts.
const PART = 4;

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
// (Creo saves each version of a part as a file with a number after its ending.)
const endingOf = (name) => name.replace(/(\.(?:prt|asm))\.\d+$/i, '$1').match(/\.([^./]+)$/)?.[1].toLowerCase() ?? '';

// The folders that everything is in, such as an archive's one folder, say
// nothing about any of it.
export function sharedFolder(entries) {
    let shared = entries[0]?.path.split('/').slice(0, -1) ?? [];
    for (const { path } of entries) {
        const parts = path.split('/').slice(0, -1);
        const differs = shared.findIndex((part, k) => part !== parts[k]);
        if (differs >= 0) shared = shared.slice(0, differs);
        if (!shared.length) break;
    }
    return shared.length ? `${shared.join('/')}/` : '';
}

const describe = (entry, base) => {
    const path = entry.path.slice(base.length);
    const cut = path.lastIndexOf('/');
    return { entry, path, name: path.slice(cut + 1), folder: cut < 0 ? '' : path.slice(0, cut), ending: endingOf(path), depth: path.split('/').length };
};
const byDepth = (a, b) => a.depth - b.depth || byName(a.path, b.path);

/** Markdown files that aren't a library's, the nearest to the top first. */
export function notesOf(entries) {
    const base = sharedFolder(entries);
    return entries.filter(({ path }) => NOTES.test(path)).map((entry) => describe(entry, base))
        .filter(({ path }) => !LIBRARY.test(path) && !LEFTOVER.test(path)).sort(byDepth).map(({ entry }) => entry);
}

/** What a file is, for its icon: a name in the `files` icons. */
export function iconOf(name) {
    const ending = endingOf(name);
    if (NOTES.test(name) || README.test(name)) return 'notes';
    if (SOLID.has(ending) || ASSEMBLY.has(ending) || ending in PART_OF || MESH.has(ending) || ending === 'gcode') return 'model';
    if (ending in BOARD) return 'board';
    if (GERBER.has(ending)) return 'gerber';
    if (TABLE.has(ending) || PARTS_PAGE.test(name)) return 'table';
    if (DRAWING.has(ending)) return 'document';
    if (ARCHIVE.has(ending)) return 'archive';
    if (/^(png|jpe?g|gif|webp|svg|bmp)$/.test(ending)) return 'picture';
    return CODE.has(ending) || /^(html?|css|scss|xml|scad|sql|tsx|jsx)$/.test(ending) ? 'code' : 'file';
}

const nearest = (files) => {
    const sorted = [...files].sort(byDepth);
    return sorted.map((file) => ({ file, hidden: file.depth !== sorted[0].depth }));
};

// The designs: the project's own before its board's, whole ones before their
// parts, the newest version of each, and meshes only where there is no more.
function designs(files, boards, suggested) {
    const versions = new Map(files.map((file) => {
        const creo = file.name.match(/\.(?:prt|asm)(\.\d+)$/i)?.[1] ?? '';
        const stem = file.name.slice(0, file.name.length - creo.length - file.ending.length - 1);
        const plain = stem.replace(COPY, '');
        const version = plain.match(VERSION);
        const kind = SOLID.has(file.ending) ? 'solid' : file.ending;
        const key = `${file.folder}/${(version ? plain.slice(0, version.index) : plain).toLowerCase()}.${kind}`;
        return [file, { key, rank: (creo ? Number(creo.slice(1)) : version ? Number(version[2]) : 0) * 2 + (COPY.test(stem) ? 0 : 1) }];
    }));
    const newest = new Map();
    for (const { key, rank } of versions.values()) newest.set(key, Math.max(rank, newest.get(key) ?? 0));
    const old = (file) => versions.get(file).rank < newest.get(versions.get(file).key);

    const boardFolders = [...new Set(boards.filter(({ ending }) => BOARD[ending] < 5).map(({ folder }) => folder))];
    const ofBoard = (file) => boardFolders.some((folder) => (folder
        ? file.folder === folder || file.folder.startsWith(`${folder}/`)
        : file.folder !== '' && COMPONENTS.test(file.folder.split('/')[0])));
    const isWhole = ({ ending }) => SOLID.has(ending) || ASSEMBLY.has(ending);
    const isSolid = (file) => isWhole(file) || file.ending in PART_OF;
    const tier = (file) => (isSolid(file) ? 0 : MESH.has(file.ending) ? 1 : 2);

    const current = files.filter((file) => !old(file));
    const designed = current.some((file) => isWhole(file) && !ofBoard(file));
    const best = Math.min(2, ...current.map(tier));
    const wholes = current.filter((file) => SOLID.has(file.ending) && WHOLE.test(file.name) && !ofBoard(file));
    const inWhole = (file) => !wholes.includes(file) && wholes.some(({ folder }) => (folder
        ? file.folder === folder || file.folder.startsWith(`${folder}/`)
        : !ofBoard(file)));
    const sizes = current.filter((file) => SOLID.has(file.ending) && !(designed && ofBoard(file)) && !inWhole(file)).map(({ entry }) => entry.size ?? 0);
    const largest = sizes.reduce((most, size) => Math.max(most, size), 0);
    const endings = new Set(files.map(({ ending }) => ending));
    const hidden = (file) => file.entry !== suggested && (old(file)
        || (designed && (ofBoard(file) || !isSolid(file)))
        || tier(file) > Math.max(best, 1)
        || (SOLID.has(file.ending) && (inWhole(file) || (file.entry.size !== null && file.entry.size * PART < largest)))
        || endings.has(PART_OF[file.ending]));
    // (A size that isn't known is a big file's, or every file's.)
    const size = ({ entry }) => entry.size ?? Number.MAX_SAFE_INTEGER;
    return files.map((file) => ({ file, hidden: hidden(file) }))
        .sort((a, b) => (b.file.entry === suggested) - (a.file.entry === suggested) || tier(a.file) - tier(b.file) || size(b.file) - size(a.file) || byDepth(a.file, b.file));
}

// A board's Gerber files are one row, by their folder. Drill files in a folder
// of their own go with the layers beside them.
function gerbers(files) {
    const folders = new Map();
    for (const file of files) {
        if (!GERBER.has(file.ending)) continue;
        if (!folders.has(file.folder)) folders.set(file.folder, []);
        folders.get(file.folder).push(file);
    }
    const above = (folder) => folder.slice(0, Math.max(0, folder.lastIndexOf('/')));
    for (const [folder, list] of [...folders]) {
        if (!list.every(({ ending }) => DRILL.has(ending))) continue;
        const near = [...folders.keys()].filter((other) => other !== folder && (other === above(folder) || above(other) === above(folder))
            && !folders.get(other).some(({ ending }) => DRILL.has(ending)));
        if (near.length !== 1) continue;
        folders.get(near[0]).push(...list);
        folders.delete(folder);
    }
    return [...folders].filter(([, list]) => !list.every(({ ending }) => LOOSE.has(ending))).sort(([a], [b]) => byName(a, b)).map(([folder, list]) => {
        // It opens at the top copper.
        const top = list.find(({ name }) => /\.gtl$|[-_.]F[_.]Cu\.|top[ _-]?(copper|layer)|copper[ _-]?top/i.test(name)) ?? list[0];
        return list.length === 1 ? { file: top } : { file: top, folder: folder || 'Gerber files', entries: list.map(({ entry }) => entry) };
    });
}

function firmwareRank({ entry, path, name, ending }) {
    if (SKETCH.test(path)) return 0;
    if (SETTINGS.test(path)) return 1;
    if (/^(uf2|hex)$/.test(ending)) return 2;
    if (!CODE.has(ending) && !/^(makefile|cmakelists\.txt)$/i.test(name)) return 5;
    return FIRMWARE.test(entry.path) ? 3 : SOURCE.test(path) ? 4 : 5;
}

/**
 * The key files in groups, in the order to list them. Each is { id, title,
 * rows }, and a row is { entry, hidden } with, for several files that are one
 * thing, `folder` and `entries`. Hidden rows come last and wait for "Show more";
 * a group never has only those. `suggested` is the entry they are all for.
 */
export function keyGroups(entries, suggested = null) {
    const base = sharedFolder(entries);
    const files = entries.map((entry) => describe(entry, base)).filter(({ path }) => !LIBRARY.test(path) && !LEFTOVER.test(path));
    const boards = files.filter(({ ending }) => ending in BOARD).sort((a, b) => BOARD[a.ending] - BOARD[b.ending] || byDepth(a, b));
    // The sheets within a schematic are reached from it.
    const projects = new Set(boards.filter(({ ending }) => ending === 'kicad_pro').map(({ path }) => path.replace(/kicad_pro$/i, 'kicad_sch')));
    const main = new Set(boards.filter(({ path }) => projects.has(path)).map(({ folder }) => folder));
    // (A folder of source code is a board's only beside a sketch or the like.)
    const ranks = files.map((file) => ({ file, rank: firmwareRank(file) }));
    const last = ranks.some(({ rank }) => rank < 4) ? 4 : 3;
    const firmware = ranks.filter(({ rank }) => rank <= last);
    const isParts = ({ name, folder }) => PARTS.test(name) || PARTS.test(folder.split('/').pop());

    const groups = [
        ['readme', 'Readme', nearest(files.filter(({ name }) => README.test(name)))],
        ['journal', 'Journal', nearest(files.filter(({ name }) => JOURNAL.test(name)))],
        ['3d', '3D', designs(files.filter(({ ending }) => SOLID.has(ending) || ASSEMBLY.has(ending) || ending in PART_OF || MESH.has(ending) || MADE.has(ending)), boards, suggested)],
        ['pcb', 'PCB', boards.map((file) => ({ file, hidden: BOARD[file.ending] === 5 || (file.ending === 'kicad_sch' && main.has(file.folder) && !projects.has(file.path)) }))],
        ['gerbers', 'Gerbers', [
            ...gerbers(files),
            ...files.filter(({ name, path, ending }) => ARCHIVE.has(ending) && GERBER_ZIP.test(path) && (/gerber/i.test(name) || !NOT_GERBER_ZIP.test(name))).sort(byDepth).map((file) => ({ file })),
        ]],
        ['parts', 'Parts list', files.filter((file) => (TABLE.has(file.ending) && (isParts(file) || !file.folder)) || PARTS_PAGE.test(file.name))
            .sort((a, b) => isParts(b) - isParts(a) || byDepth(a, b)).map((file) => ({ file }))],
        ['documents', 'Drawings and documents', files.filter(({ ending }) => DRAWING.has(ending)).sort(byDepth).map((file) => ({ file }))],
        ['firmware', 'Firmware', firmware.sort((a, b) => a.rank - b.rank || byDepth(a.file, b.file)).map(({ file, rank }) => ({ file, hidden: rank > 2 }))],
    ];
    return groups.filter(([, , rows]) => rows.length).map(([id, title, rows]) => {
        const first = rows.filter(({ hidden }) => !hidden);
        const shown = (first.length ? first : rows.slice(0, 1)).slice(0, SHOWN);
        const kept = new Set(shown);
        return {
            id,
            title,
            rows: [...shown, ...first.filter((row) => !kept.has(row)), ...rows.filter((row) => row.hidden && !kept.has(row))]
                .map((row) => ({ entry: row.file.entry, hidden: !kept.has(row), ...(row.entries && { folder: row.folder, entries: row.entries }) })),
        };
    });
}
