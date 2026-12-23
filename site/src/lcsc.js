import { amountIn, costColumns, MOST } from './cost.js';

// The LCSC parts in a parts list, and what they come to at LCSC's prices.
// Only `lookUp` asks anything of anyone, and it sends part numbers alone.

// LCSC's part numbers are a C and digits, just as capacitors are named on a
// board. So what a column is for decides how short a number is believed: any in
// one named after LCSC (or JLCPCB, which has the same numbers), four digits in
// one for a supplier's numbers, and five in others, if it is mostly those.
const REFERENCES = /\b(?:refs?|references?|ref ?des|designators?|designations?|positions?|locations?|comments?|descriptions?)\b/;
const LCSC = /\b(?:lcsc|szlcsc|jlc|jlcpcb)\b/;
const SUPPLIERS = /\b(?:(?:supplier|vendor|distributor|seller|store|shop|order|ordering|catalog|catalogue|stock) ?(?:part|pn|number|no|code|id|ref|reference|sku|#)|sku)\b/;
const SUPPLIER = /^(?:(?:supplier|vendor|distributor|seller|store|shop|source)(?: ?\d+)?(?: name)?)$/;
const NUMBER = /^C[1-9]\d*$/i;
const LINK = /\blcsc\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?product-detail\/(?:[^\s"'<>?#]*[_/-])?(C[1-9]\d+)(?:\.html)?(?![\w-])/i;
// "LCSC: C96446", in a column for anything.
const SAID = /\bLCSC\b[^\w]*(?:(?:part|pn|number|no|code)\b[^\w]*){0,2}(C[1-9]\d+)\b/i;

const plain = (name) => name.toLowerCase().replace(/[_./()[\]:-]+/g, ' ').replace(/\s+/g, ' ').trim();

// How many parts a cell of references names: C1,C2,C13 or R1-R4.
function countOf(text) {
    let count = 0;
    for (const one of text.split(/[\s,;]+/).filter(Boolean)) {
        const range = one.match(/^([A-Z]+)(\d+)[-–]\1?(\d+)$/i);
        count += range && Number(range[3]) > Number(range[2]) ? Number(range[3]) - Number(range[2]) + 1 : 1;
    }
    return count || 1;
}

// The rows of a table read by csv.js that are LCSC parts, as { row, column, part,
// need }: where the part is named, and how many are needed, which is the row's
// quantity or how many references it has.
export function lcscRows(table, names) {
    if (table.count < 2 || table.count > MOST) return [];
    const words = names.map(plain);
    const rows = Array.from({ length: table.count - 1 }, (_, k) => table.row(k + 1));
    const cell = (cells, column) => cells[column]?.trim() ?? '';
    // How many digits a number needs in each column, or 0 for one that is never
    // looked at for bare numbers.
    const digits = words.map((name, column) => {
        if (LCSC.test(name)) return 1;
        if (SUPPLIERS.test(name)) return 4;
        if (REFERENCES.test(name)) return 0;
        const filled = rows.map((cells) => cell(cells, column)).filter(Boolean);
        return filled.filter((text) => /^C[1-9]\d{4,}$/i.test(text)).length * 2 > filled.length ? 5 : 0;
    });
    // The surest column first.
    const columns = digits.map((least, column) => ({ least, column })).filter(({ least }) => least).sort((a, b) => a.least - b.least);
    const supplier = words.findIndex((name) => SUPPLIER.test(name));
    const { quantity } = costColumns(names);
    const references = words.findIndex((name) => REFERENCES.test(name) && !/comment|description/.test(name));

    const found = [];
    rows.forEach((cells, k) => {
        const seller = supplier < 0 ? '' : cell(cells, supplier);
        const elsewhere = seller && !/lcsc|jlc/i.test(seller);
        const links = cells.map((text) => text.match(LINK) || text.match(SAID));
        const link = links.find(Boolean);
        const bare = columns.find(({ least, column }) => {
            const text = cell(cells, column);
            return NUMBER.test(text) && text.length > least && !(elsewhere && least > 1);
        });
        const number = bare && cell(cells, bare.column).toUpperCase();
        const part = link?.[1].toUpperCase() ?? number;
        if (!part) return;
        const column = part === number ? bare.column : links.indexOf(link);
        const said = quantity < 0 ? null : amountIn(cell(cells, quantity));
        const need = said ?? (references < 0 ? 1 : countOf(cell(cells, references)));
        // None of it is wanted.
        if (need > 0) found.push({ row: k + 1, column, part, need });
    });
    return found;
}

// What ordering them comes to. LCSC sells each part from a smallest order up, in
// steps, for less apiece the more there are, so rows of the same part are one
// order. Gives { order, used, parts, without }: dollars for the whole order, and
// for only the parts needed out of it, each priced part's { each, order, left },
// and the parts with no price. `left` is null unless there are too few to order.
export function orderOf(rows, prices) {
    const needs = new Map();
    for (const { part, need } of rows) needs.set(part, (needs.get(part) ?? 0) + need);
    let order = 0;
    let used = 0;
    const without = [];
    const parts = new Map();
    for (const [part, need] of needs) {
        const at = prices.get(part);
        if (!at) { without.push(part); continue; }
        const count = Math.max(at.min, Math.ceil(need / at.step) * at.step);
        const each = (at.prices.findLast(([from]) => from <= count) ?? at.prices[0])[1];
        parts.set(part, { each, order: count * each, left: typeof at.stock === 'number' && at.stock < count ? at.stock : null });
        order += count * each;
        used += need * each;
    }
    return { order, used, parts, without };
}

// What has been looked up since the page was opened: a part's prices, or null
// for one LCSC has no price for.
const known = new Map();
// How many the server takes at once, and the most a list has looked up.
const BATCH = 25;
const MOST_PARTS = 500;
const WAITS = 5;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Asks this site's server for the parts' prices (docs/prices.md). Gives a Map of
// what is known, or null where the site has no such server. `wanted` says whether
// anyone still wants them.
export async function lookUp(parts, { wanted = () => true, wait = pause } = {}) {
    const missing = [...new Set(parts)].filter((part) => !known.has(part)).slice(0, MOST_PARTS);
    let waits = 0;
    for (let k = 0; k < missing.length && wanted();) {
        const response = await fetch(`lcsc?parts=${missing.slice(k, k + BATCH).join()}`).catch(() => null);
        // (A host without the server answers with a page or a 404.)
        if (!response?.headers.has('X-Caca-Proxy')) { if (k || response === null) break; return null; }
        if (response.status === 429 && waits++ < WAITS) {
            await wait((Number(response.headers.get('Retry-After')) || 10) * 1000);
            continue;
        }
        if (!response.ok) break;
        const { parts: found, stopped } = await response.json();
        for (const [part, prices] of Object.entries(found)) known.set(part, prices);
        if (stopped) break;
        k += BATCH;
    }
    return new Map(parts.map((part) => [part, known.get(part)]));
}
