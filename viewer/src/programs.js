import { BOARD_KINDS } from './boards/files.js';
import { el } from './dom.js';

// What the viewer says about each kind of file, by the program it comes from:
//
//   name         the program
//   properties   whether bodies have a Properties panel (volume, area, mass)
//   pane, up, timeline   the parts list's heading, the up button's tooltip and
//                the history bar's name
//   hiddenNote(label)    why a body the file names isn't drawn
//   history(count)       the history in the summary line
//   featureNote(step)    under a step's settings
//   bodiesLabel, bodyWords, componentWord, noSketches, rollbackNote: optional

const features = (count) => (count ? `${count} feature${count === 1 ? '' : 's'}` : 'no features');

export const FUSION = {
    name: 'Fusion',
    properties: true,
    pane: 'Browser',
    up: "Which axis points up (read from the design, Z up if it doesn't say)",
    timeline: 'Timeline',
    // Fusion only saves display meshes for what was shown when the file was
    // saved.
    hiddenNote: (label) => `${label} was hidden when saved.`,
    history: (count) => (count ? `${count} timeline steps` : 'no timeline'),
    featureNote: () => 'Read-only, as saved.',
};

export const FREECAD = {
    name: 'FreeCAD',
    properties: true,
    pane: 'Model',
    up: 'Which axis points up (FreeCAD designs are Z up)',
    timeline: 'Features',
    // FreeCAD saves every shape exactly, so all of it can be drawn; only a
    // body left out to save time, or saved in binary, has no preview.
    hiddenNote: (label) => `${label}: hidden when saved, or too large to preview.`,
    history: features,
    featureNote: () => 'Read-only, as saved in the file.',
};

// What each feature's dialog holds is in SolidWorks' own closed records, so
// its history shows names and dimensions only.
export const SOLIDWORKS = {
    name: 'SolidWorks',
    properties: true,
    pane: 'Model',
    up: 'Which axis points up (Z up to start; SolidWorks itself shows designs Y up)',
    timeline: 'Features',
    hiddenNote: (label) => `${label}: not in the file's display data.`,
    history: features,
    featureNote: () => 'Names and dimensions, as saved.',
};

// Files with no history or sketches of their own.
const plain = (name, more = {}) => ({
    name,
    // Volume, area and size from the mesh (no material, so no mass).
    properties: true,
    pane: 'Browser',
    up: 'Which axis points up (Z unless you switch it)',
    timeline: 'History',
    // A STEP assembly's top holds nothing of its own, so it isn't counted.
    componentWord: 'components',
    hiddenNote: (label) => `${label} isn't in the file's display data.`,
    history: () => 'no history',
    featureNote: () => 'Read-only, as saved in the file.',
    ...more,
});
const EXCHANGE = plain('a CAD program');
const guessed = (format) => plain('a CAD program', { up: `Which axis points up (a guess, as ${format} files don't say)` });
const STEP = guessed('STEP');
const PARASOLID = guessed('Parasolid');
// The files of other CAD programs, which unc reads for their finished shapes.
const program = (name) => plain(name, { up: `Which axis points up (a guess, where the ${name} file doesn't say)` });
const INVENTOR = program('Inventor');
const CATIA = program('CATIA');
const SOLID_EDGE = program('Solid Edge');
const ALIBRE = program('Alibre Design');
const SOLIDCRAFT = program('SolidCraft');
const EDRAWINGS = program('eDrawings');
const ZW3D = program('ZW3D');
const SKETCHUP = program('SketchUp');
const REVIT = program('Revit');
const ACIS = guessed('ACIS');
const USD = plain('a 3D program');

const photo = (mime) => ({ label: 'Image', picture: mime });
const text = (label = 'Text') => ({ label, text: true });
const sound = (mime) => ({ label: 'Audio', media: mime });
const film = (mime) => ({ label: 'Video', media: mime });
// Kinds that no browser plays, and what to say about them.
const noSound = (name) => ({ label: 'Audio', cannot: `Browsers can't play ${name}. Convert it to MP3 to play it here.` });
const noFilm = (name) => ({ label: 'Video', cannot: `Browsers can't play ${name}. Convert it to MP4 to play it here.` });

// How each kind of file is previewed, by its ending: `app` for a design,
// `board` for a circuit board, `text` (and `table` for rows and columns of it),
// `media` (a sound's or a video's type) or `picture` (a photo's type, or for the
// picture inside a file, 'saved' for a SolidWorks drawing's and 'krita').
// `cannot` says why there is no preview, and `orText` that such a file is as
// often text (assembly code is .asm too). `beta` is for those that are newly
// read and may be drawn wrong or not at all, which the viewer says beside the
// name. A design's label is unc's.
const beta = (app, more = {}) => ({ app, beta: true, ...more });
export const KINDS = {
    '.f3d': { app: FUSION },
    '.f3z': { app: FUSION },
    '.fcstd': { app: FREECAD },
    '.sldprt': { app: SOLIDWORKS },
    '.sldasm': { app: SOLIDWORKS },
    '.slddrw': { picture: 'saved' },
    '.step': { app: STEP },
    '.stp': { app: STEP },
    '.igs': { app: EXCHANGE },
    '.iges': { app: EXCHANGE },
    '.brep': { app: EXCHANGE },
    '.brp': { app: EXCHANGE },
    '.x_t': beta(PARASOLID),
    '.x_b': beta(PARASOLID),
    '.xmt_txt': beta(PARASOLID),
    '.xmt_bin': beta(PARASOLID),
    '.ipt': beta(INVENTOR),
    '.iam': beta(INVENTOR),
    '.catpart': beta(CATIA),
    '.catproduct': beta(CATIA),
    '.prt': beta(program('NX or Creo'), { orText: true }),
    '.par': beta(SOLID_EDGE, { orText: true }),
    '.psm': beta(SOLID_EDGE, { orText: true }),
    '.asm': beta(program('Solid Edge or Creo'), { orText: true }),
    '.dft': beta(SOLID_EDGE, { orText: true }),
    '.3dm': beta(program('Rhino')),
    '.skp': beta(SKETCHUP),
    '.skb': beta(SKETCHUP),
    '.ics': beta(program('IronCAD'), { orText: true }),
    '.ad_prt': beta(ALIBRE),
    '.ad_asm': beta(ALIBRE),
    '.shapr': beta(program('Shapr3D')),
    '.sc': beta(SOLIDCRAFT, { orText: true }),
    '.solidcraft': beta(SOLIDCRAFT),
    '.onshape-bundle': beta(program('Onshape')),
    '.sat': beta(ACIS),
    '.sab': beta(ACIS),
    '.smt': beta(ACIS),
    '.smb': beta(ACIS),
    '.stpz': beta(STEP),
    '.stpa': beta(STEP),
    '.pvz': beta(program('Creo View')),
    '.eprt': beta(EDRAWINGS),
    '.easm': beta(EDRAWINGS),
    '.edrw': beta(EDRAWINGS),
    '.jt': beta(guessed('JT')),
    '.usd': beta(USD),
    '.usda': beta(USD),
    '.usdc': beta(USD),
    '.usdz': beta(USD),
    '.3dxml': beta(program('3DXML')),
    // unc can tell these and show the picture saved in them, but not yet read
    // the shapes in them.
    '.dwg': beta(program('AutoCAD')),
    '.rvt': beta(REVIT),
    '.rfa': beta(REVIT),
    '.vwx': beta(program('Vectorworks')),
    '.z3': beta(ZW3D),
    '.z3prt': beta(ZW3D),
    '.z3asm': beta(ZW3D),
    '.prc': beta(program('PRC')),
    '.stl': { app: plain('a slicer or CAD program') },
    '.3mf': { app: plain('a slicer or CAD program', { componentWord: 'plates' }) },
    '.obj': { app: plain('a CAD program') },
    '.ply': { app: plain('a scanner or CAD program') },
    '.glb': { app: plain('a 3D program', { up: 'Which axis points up (Y, as glTF files are made)' }) },
    '.dxf': { app: plain('a CAD program', { noSketches: true }) },
    '.gcode': { app: plain('a slicer', { noSketches: true }) },
    '.txt': text(),
    // A project's notes and its code-made CAD (OpenSCAD, CadQuery) as text.
    '.md': text('Markdown'),
    '.markdown': text('Markdown'),
    '.scad': text('OpenSCAD'),
    '.py': text('Python'),
    // Handed whole to the page to lay out, however long (see files.js).
    '.csv': { ...text('CSV'), table: true },
    '.tsv': { ...text('TSV'), table: true },
    '.json': text('JSON'),
    // Its firmware and scripts.
    '.ino': text('Arduino'),
    '.c': text('C'),
    '.h': text('C header'),
    '.cc': text('C++'),
    '.cpp': text('C++'),
    '.hpp': text('C++ header'),
    '.cs': text('C#'),
    '.java': text('Java'),
    '.js': text('JavaScript'),
    '.mjs': text('JavaScript'),
    '.jsx': text('JavaScript'),
    '.ts': text('TypeScript'),
    '.tsx': text('TypeScript'),
    '.rs': text('Rust'),
    '.go': text('Go'),
    '.lua': text('Lua'),
    '.sh': text('Shell'),
    '.sql': text('SQL'),
    '.yaml': text('YAML'),
    '.yml': text('YAML'),
    '.toml': text('TOML'),
    '.ini': text('INI'),
    '.cfg': text('Settings'),
    '.xml': text('XML'),
    '.css': text('CSS'),
    '.png': photo('image/png'),
    '.jpg': photo('image/jpeg'),
    '.jpeg': photo('image/jpeg'),
    '.gif': photo('image/gif'),
    '.webp': photo('image/webp'),
    // A laser-cut or drawing's SVG, shown as a picture (an <img> runs none
    // of its scripts).
    '.svg': { label: 'SVG', picture: 'image/svg+xml' },
    '.kra': { label: 'Krita', picture: 'krita' },
    '.krz': { label: 'Krita', picture: 'krita' },
    '.mp3': sound('audio/mpeg'),
    '.wav': sound('audio/wav'),
    '.m4a': sound('audio/mp4'),
    '.m4b': sound('audio/mp4'),
    '.aac': sound('audio/aac'),
    '.flac': sound('audio/flac'),
    '.ogg': sound('audio/ogg'),
    '.oga': sound('audio/ogg'),
    '.opus': sound('audio/ogg'),
    '.weba': sound('audio/webm'),
    // (Only Safari plays these.)
    '.aif': sound('audio/aiff'),
    '.aiff': sound('audio/aiff'),
    '.wma': noSound('WMA'),
    '.mp4': film('video/mp4'),
    '.m4v': film('video/mp4'),
    // A MOV is all but an MP4, and browsers that refuse it by its own type
    // play it as one.
    '.mov': film('video/mp4'),
    '.3gp': film('video/3gpp'),
    '.webm': film('video/webm'),
    '.mkv': film('video/x-matroska'),
    '.ogv': film('video/ogg'),
    '.avi': noFilm('AVI'),
    '.wmv': noFilm('WMV'),
    '.flv': noFilm('FLV'),
    '.mpg': noFilm('MPG'),
    '.mpeg': noFilm('MPEG'),
    // Circuit boards, drawn by boards/.
    ...BOARD_KINDS,
};

// (Creo saves each version of a part as a file with a number after its ending.)
const ending = (name) => (String(name).replace(/(\.(?:prt|asm))\.\d+$/i, '$1').match(/\.[^./]+$/)?.[0] || '').toLowerCase();

/** How a file of this name is previewed, or null when it can't be. */
export const kindOf = (name) => KINDS[ending(name)] || null;

/** The label for a kind of file that is only newly read. */
export function betaTag(className) {
    const tag = el('span', className, 'beta');
    tag.title = 'New here, so it may be drawn wrong or not open';
    return tag;
}
