// Reads a CSV, and works out how to lay it out. Nothing here touches the page,
// so the tests can run it by itself; table.js draws what it finds.
//
// The rows are not all kept: a table remembers where each one starts in the
// text and reads it again when it is shown, so that a long file costs little.

const QUOTE = 34;
const LF = 10;
const CR = 13;
const SEPARATORS = [',', ';', '\t', '|'];
// How much of a file is read to tell what separates its cells.
const SAMPLE = 65_536;
const SAMPLE_ROWS = 50;
// How much is read before the page gets a turn.
const SLICE = 4_000_000;

// Reads one row at a time from anywhere a row starts. `read(at, cells)` adds its
// cells to `cells`, when that is given, and leaves how many there were in
// `count` and where the next row starts in `next`.
export function rowReader(text, separator) {
    const mark = separator.charCodeAt(0);
    const { length } = text;
    // A quote that is never closed is only a character, or the rest of the file
    // would be one cell. There can be only one: all the quotes after it are in
    // pairs. Remembering it saves looking to the end again.
    let unclosed = -1;
    const closing = (from) => {
        let at = text.indexOf('"', from);
        while (at >= 0 && text.charCodeAt(at + 1) === QUOTE) at = text.indexOf('"', at + 2);
        return at;
    };
    const reader = {
        next: 0,
        count: 0,
        read(at, cells = null) {
            let i = at;
            reader.count = 0;
            for (;;) {
                let value = '';
                let from = i;
                if (i < length && text.charCodeAt(i) === QUOTE && i !== unclosed) {
                    const close = closing(i + 1);
                    if (close < 0) unclosed = i;
                    else {
                        if (cells) value = text.slice(i + 1, close).replaceAll('""', '"');
                        i = close + 1;
                        from = i;
                    }
                }
                let code = 0;
                while (i < length) {
                    code = text.charCodeAt(i);
                    if (code === mark || code === LF || code === CR) break;
                    i++;
                }
                cells?.push(i === from ? value : value + text.slice(from, i));
                reader.count++;
                if (i < length && code === mark) {
                    i++;
                    continue;
                }
                if (i < length) i += code === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
                reader.next = i;
                return;
            }
        },
    };
    return reader;
}

const DECIMAL_COMMA = /^[-+]?\d+,\d+$/;

// What separates the cells: whichever splits the most of the first rows into
// the same number of them.
export function separatorOf(text) {
    const sample = text.slice(0, SAMPLE);
    const found = SEPARATORS.map((separator) => {
        const reader = rowReader(sample, separator);
        const rows = [];
        for (let at = 0; at < sample.length && rows.length < SAMPLE_ROWS; at = reader.next) {
            const cells = [];
            reader.read(at, cells);
            // (The last row of a longer file can be cut short.)
            if (reader.next === sample.length && sample.length < text.length && rows.length) break;
            if (cells.length > 1 || cells[0]) rows.push(cells);
        }
        const counts = new Map();
        for (const { length } of rows) if (length > 1) counts.set(length, (counts.get(length) || 0) + 1);
        const [columns, alike] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] || [1, 0];
        return { separator, columns, share: alike / rows.length, rows };
    }).filter(({ columns }) => columns > 1).sort((a, b) => b.share - a.share || b.columns - a.columns);
    const best = found[0];
    if (best?.separator === ',') {
        // Where a comma is the decimal point, it can be as regular as the
        // semicolon between the cells.
        const other = found.find(({ separator, share, rows }) => separator !== ',' && share === best.share && rows.some((cells) => cells.some((cell) => DECIMAL_COMMA.test(cell))));
        if (other) return other.separator;
    }
    return best?.separator ?? ',';
}

// Finds the rows of a CSV, or of a TSV with `separator` given. Gives how many
// there are, the most cells any of them has, and `row(k)`, the cells of one.
export async function readTable(text, separator = null) {
    let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
    // Excel's way to say what the separator is, on a line of its own.
    const told = text.slice(at, at + 12).match(/^"?sep=([^"\r\n])"?(\r\n|\r|\n|$)/i);
    if (told) at += told[0].length;
    const mark = told?.[1] ?? separator ?? separatorOf(at ? text.slice(at, at + SAMPLE + 1) : text);
    const reader = rowReader(text, mark);
    let starts = new Uint32Array(1024);
    let count = 0;
    let columns = 0;
    let turn = at + SLICE;
    while (at < text.length) {
        if (count === starts.length) {
            const more = new Uint32Array(count * 2);
            more.set(starts);
            starts = more;
        }
        starts[count++] = at;
        reader.read(at);
        columns = Math.max(columns, reader.count);
        at = reader.next;
        if (at > turn) {
            turn = at + SLICE;
            await new Promise((resolve) => { setTimeout(resolve); });
        }
    }
    return {
        separator: mark,
        count,
        columns,
        row(k) {
            const cells = [];
            reader.read(starts[k], cells);
            return cells;
        },
    };
}

// ---- how a table looks ----

const NUMBER = /^[-+−]?[$€£¥]?\s?(?=[.,]?\d)(?:\d+|\d{1,3}(?:[ ,.'\u00a0\u202f]\d{3})+)?(?:[.,]\d+)?(?:e[-+]?\d+)?\s?[%$€£¥]?$/i;
const NOTHING = /^(?:|-|–|—|n\/?a|nan|null|none)$/i;
const YEAR = /^(?:19|20)\d\d$/;
export const isNumber = (text) => text.length < 40 && /\d/.test(text) && NUMBER.test(text.trim());

// Rows looked at from the top, and as many again from all through the rest.
const LOOKED = 300;
// The narrowest and widest a column can be, in the width of a figure.
const NARROW = 4;
const WIDE = 48;

// About how wide some text is, in the width of a figure.
export function widthOf(text) {
    let width = 0;
    for (const letter of text) {
        if (width >= WIDE) return WIDE;
        width += letter >= '\u2e80' ? 2 : letter >= 'A' && letter <= 'Z' ? 1.25 : 1;
    }
    return width;
}

// Whether a table's first row names its columns, and how wide each of the first
// `most` columns is and whether it holds numbers, by a look at some of the rows.
export function layoutOf(table, most) {
    const columns = Math.min(table.columns, most);
    const step = Math.max(1, (table.count - LOOKED) / LOOKED);
    const looked = [];
    for (let k = 1; k < table.count; k = k < LOOKED ? k + 1 : k + step) looked.push(table.row(Math.floor(k)));
    const top = table.count ? table.row(0) : [];

    const kinds = Array.from({ length: columns }, (_, k) => {
        const filled = looked.map((cells) => cells[k]?.trim() ?? '').filter((cell) => !NOTHING.test(cell));
        return { numbers: filled.length > 0 && filled.every(isNumber), width: Math.max(NARROW, ...looked.map((cells) => widthOf(cells[k] ?? ''))) };
    });
    const names = top.slice(0, columns).map((cell) => cell.trim());
    const isName = (cell) => cell !== '' && (!isNumber(cell) || YEAR.test(cell)) && !/^https?:/i.test(cell);
    const header = table.count > 1 && names.filter(Boolean).length * 2 >= columns
        && (names.every((cell) => !cell || isName(cell)) || kinds.some(({ numbers }, k) => numbers && names[k] && !isNumber(names[k])));
    kinds.forEach((kind, k) => {
        // A name is in a heavier letter than what is under it.
        kind.width = Math.min(WIDE, Math.ceil(Math.max(kind.width, widthOf(top[k] ?? '') * (header ? 1.1 : 1))) + 1);
        const cell = names[k] ?? '';
        if (!header && !NOTHING.test(cell)) kind.numbers = isNumber(cell) && (kind.numbers || table.count === 1);
    });
    return { header, columns: kinds };
}

// ---- which rows to draw ----

export const ROW = 31;
// Rows drawn past each end of what is in view.
const SPARE = 15;
// No browser can lay out a taller page than some millions of pixels.
const TALLEST = 15_000_000;

// The rows to draw, from `first` to before `last`, and the space to leave before
// and after them, for `count` rows scrolled `top` down a view of height `view`.
export function windowOf(count, top, view) {
    const full = count * ROW;
    const fits = Math.ceil(view / ROW) + 1;
    if (full <= TALLEST) {
        const at = Math.min(Math.max(0, Math.floor(top / ROW)), Math.max(0, count - 1));
        const first = Math.max(0, at - SPARE);
        const last = Math.min(count, at + fits + SPARE);
        return { first, last, before: first * ROW, after: (count - last) * ROW };
    }
    // Past that, scrolling goes over the rows faster than they are tall, so
    // the row at the top is drawn where the view is. The spare ones are only
    // those there is room for, or the page would grow as it is scrolled.
    const room = TALLEST - view;
    const down = Math.min(Math.max(0, top), room);
    const inView = Math.floor(view / ROW);
    const at = Math.floor((down / room) * (count - inView));
    const first = at - Math.min(SPARE, Math.floor(down / ROW), at);
    const last = Math.min(count, at + inView + Math.min(SPARE, Math.floor((room - down) / ROW)));
    const before = down - (at - first) * ROW;
    return { first, last, before, after: Math.max(0, TALLEST - before - (last - first) * ROW) };
}

// ---- links ----

// A web address in some text: up to a space, a quote, or the next address in a
// list of them.
const ADDRESS = /\bhttps?:\/\/(?:(?!'[,;)\]]|[',;|]https?:\/\/)[^\s<>"`\u200b-\u200f\u2018-\u201f\u202a-\u202e\u2066-\u2069\u3000-\u303f\uff08\uff09\uff0c])+/gi;
const OPENING = { ')': '(', ']': '[', '}': '{' };

// Where an address ends, without the full stop or bracket of the sentence it is
// in. A bracket that was opened within the address belongs to it.
function endOf(address) {
    const over = { ')': 0, ']': 0, '}': 0 };
    for (const letter of address) {
        for (const close in OPENING) {
            if (letter === close) over[close]++;
            else if (letter === OPENING[close]) over[close]--;
        }
    }
    let end = address.length;
    for (; end > 0; end--) {
        const last = address[end - 1];
        if (over[last] > 0) over[last]--;
        else if (!'.,;:!?\''.includes(last)) break;
    }
    return end;
}

// Splits text into plain pieces and web addresses: { text, href }, with no href
// for plain text. A file can be anyone's, so only http and https are links.
// `part` is for the start of a longer text: an address that may go on after it
// would lead somewhere else, so it isn't a link.
export function linksIn(text, part = false) {
    const pieces = [];
    let whole = text.length;
    if (part) while (whole > 0 && !/\s/.test(text[whole - 1])) whole--;
    let done = 0;
    for (const { 0: match, index } of text.matchAll(ADDRESS)) {
        if (index >= whole) break;
        const address = match.slice(0, endOf(match));
        let url;
        try { url = new URL(address); } catch { continue; }
        if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
        if (index > done) pieces.push({ text: text.slice(done, index) });
        pieces.push({ text: address, href: url.href });
        done = index + address.length;
    }
    if (done < text.length) pieces.push({ text: text.slice(done) });
    return pieces;
}
