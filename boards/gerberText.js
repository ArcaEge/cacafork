import { CCW_ARC, CLEAR, createParser, CW_ARC, DARK, GERBER, GRAPHIC, INTERPOLATE_MODE, LINE, LOAD_POLARITY, MACRO_PRIMITIVE, MOVE, REGION_MODE, SEGMENT, SHAPE, TOOL_CHANGE, TOOL_MACRO } from '@tracespace/parser';

// Reads the text of a Gerber or drill file into tracespace's tree. tracespace looks at a command again from its start
// for every word in it, which takes a while for the coordinates a copper layer is nearly all made of, and seconds for
// each pad shape with a few thousand corners. So those are read here, and everything else is left to tracespace.

const CHUNK = 64 * 1024;
// What every Gerber file has to have, and no drill file does.
const FORMAT = /%FS[LTDAI]+[^*%]*X\d+Y\d+/;

// (A star by itself is a command with nothing in it.)
const BETWEEN = /[\s*]*/y;
const OPERATION = /(?:G0*([123]))?((?:[XYIJ][+-]?[\d.]+){1,4})(?:D0*([123]))?\*/y;
const BARE = /(?:G0*([123]))?D0*([123])\*/y;
const COORDINATE = /([XYIJ])([+-]?[\d.]+)/g;
const MODE = /G0*([123])\*/y;
const TOOL = /(?:G54)?D0*([1-9]\d+)\*/y;
const REGION = /G0*3([67])\*/y;
const POLARITY = /%LP([DC])\*%/y;
// What these say is drawn nowhere. (A comment can give the format.)
const COMMENT = /G0*4(?!\d)([^*]*)\*/y;
const ATTRIBUTE = /%T[AFOD][^*%]*\*%/y;
const GIVES_FORMAT = /format|suppress|zero/i;
const MACRO = /^%AM([a-zA-Z_.$][\w.-]*)\*/;
const OUTLINE = /^4(?:,(?:[+-]?[\d.]+|\$\d+))+$/;

const MODES = { 1: LINE, 2: CW_ARC, 3: CCW_ARC };
const GRAPHICS = { 1: SEGMENT, 2: MOVE, 3: SHAPE };

function readSlowly(text) {
    const parser = createParser();
    for (let i = 0; i < text.length; i += CHUNK) parser.feed(text.slice(i, i + CHUNK));
    return parser.result();
}

export function readGerberText(text) {
    if (!FORMAT.test(text)) return readSlowly(text);
    const children = [];
    let parser = null;
    const leave = (command) => {
        // (An empty comment first, so that it knows what kind of file it is.)
        parser ??= createParser().feed('G04*');
        const found = parser.result().children;
        found.length = 0;
        parser.feed(command);
        // It keeps what it makes nothing of to try again with what comes next, which is no use here.
        if (!found.length) parser = null;
        return found.slice();
    };
    // A macro's outlines are read here, and the rest of it in its place by tracespace.
    const macro = (command) => {
        const [head, name] = MACRO.exec(command) ?? [];
        // (KiCad breaks the line after every 20 corners, and tracespace would lose the pad.)
        const parts = head ? command.slice(head.length, -1).replace(/[\r\n]+/g, '').split('*') : [];
        if (!parts.some((part) => OUTLINE.test(part))) return leave(command);
        const primitives = parts.filter(Boolean).flatMap((part) => {
            if (!OUTLINE.test(part)) return leave(`${head}${part}*%`).flatMap((node) => node.children ?? []);
            const [code, ...parameters] = part.split(',');
            return { type: MACRO_PRIMITIVE, code, parameters: parameters.map((value) => (value[0] === '$' ? value : Number(value))) };
        });
        return [{ type: TOOL_MACRO, name, children: primitives }];
    };

    let at = 0;
    let match;
    const next = (pattern) => {
        pattern.lastIndex = at;
        match = pattern.exec(text);
        if (match) at = pattern.lastIndex;
        return match !== null;
    };
    while (next(BETWEEN) && at < text.length) {
        if (next(OPERATION)) {
            const [, mode, places, does] = match;
            if (mode) children.push({ type: INTERPOLATE_MODE, mode: MODES[mode] });
            const coordinates = {};
            for (const [, axis, value] of places.matchAll(COORDINATE)) coordinates[axis.toLowerCase()] = value;
            children.push({ type: GRAPHIC, graphic: GRAPHICS[does] ?? null, coordinates });
        } else if (next(BARE)) {
            if (match[1]) children.push({ type: INTERPOLATE_MODE, mode: MODES[match[1]] });
            children.push({ type: GRAPHIC, graphic: GRAPHICS[match[2]], coordinates: {} });
        } else if (next(TOOL)) children.push({ type: TOOL_CHANGE, code: match[1] });
        else if (next(MODE)) children.push({ type: INTERPOLATE_MODE, mode: MODES[match[1]] });
        else if (next(REGION)) children.push({ type: REGION_MODE, region: match[1] === '6' });
        else if (next(POLARITY)) children.push({ type: LOAD_POLARITY, polarity: match[1] === 'D' ? DARK : CLEAR });
        else if (next(ATTRIBUTE)) continue;
        else if (next(COMMENT)) {
            if (GIVES_FORMAT.test(match[1])) children.push(...leave(match[0]));
        } else {
            const long = text[at] === '%';
            const end = text.indexOf(long ? '%' : '*', at + 1);
            const command = text.slice(at, end < 0 ? text.length : end + 1);
            at += command.length;
            children.push(...(long && MACRO.test(command) ? macro(command) : leave(command)));
        }
    }
    return { type: 'root', filetype: GERBER, children };
}
