// What a parts list adds up to, from its columns for a cost and a quantity.
// Nothing here touches the page.

// The words columns go by, as whole words in lower case. A total is for all of a
// row's parts and a unit price for one of them; a plain "Cost" can be either.
const TOTAL = /\b(?:sub ?total|total|extended|ext|line (?:cost|price|amount))\b/;
const EACH = /\b(?:unit|each|ea|per|single|individual)\b/;
const COST = /\b(?:costs?|prices?|pricing|spend|spent|msrp|amount|usd|eur|gbp|cad|aud)\b|[$€£¥₹]/;
const QUANTITY = /\b(?:qty|qnty|quantity|quantities|quant|count|pcs|pieces|how many|number (?:of|needed|required)|no of|units)\b/;
// These are about money or numbers, but not what a part costs or how many.
const OTHER = /\b(?:weight|mass|length|link|url|currency|part number|per pack|pack size|in stock|stock|moq|minimum)\b/;
// A row that adds up the ones above it.
const SUM = /^(?:grand |sub[- ]?|order |overall )?total(?:s| cost| price)?:?$|^sum:?$/i;

const SYMBOL = /US\$|CA\$|AU\$|[$€£¥₹]|\b(?:USD|EUR|GBP|CAD|AUD|INR|JPY|CNY)\b/i;
// More rows than this are data of another kind, not a parts list.
export const MOST = 20_000;

const plain = (name) => name.toLowerCase().replace(/[_./()[\]:-]+/g, ' ').replace(/\s+/g, ' ').trim();

// Which columns hold what, by their names: indexes, or -1.
export function costColumns(names) {
    const words = names.map(plain);
    const first = (test) => words.findIndex((name) => name && !OTHER.test(name) && test(name));
    const quantity = first((name) => QUANTITY.test(name) && !COST.test(name) && !/\bunit (?:cost|price)/.test(name));
    const free = (test) => first((name) => name !== words[quantity] && test(name));
    return {
        quantity,
        total: free((name) => TOTAL.test(name) && !EACH.test(name)),
        each: free((name) => COST.test(name) && EACH.test(name)),
        cost: free((name) => COST.test(name) && !EACH.test(name) && !TOTAL.test(name)),
    };
}

// The number in a cell, or null. `comma` is for a column with a decimal comma.
export function amountIn(text, comma = false) {
    const found = text.replace(/[−–]/g, '-').match(/(-?)\s*(?:US\$|CA\$|AU\$|[$€£¥₹]|[A-Z]{3})?\s*(-?)(\d[\d.,'\u00a0\u202f ]*|\.\d+)/i);
    if (!found) return null;
    let digits = found[3].replace(/['\u00a0\u202f ]/g, '').replace(/[.,]+$/, '');
    digits = comma ? digits.replaceAll('.', '').replace(',', '.') : digits.replaceAll(',', '');
    const value = Number(digits);
    if (!Number.isFinite(value)) return null;
    return found[1] || found[2] || /^\s*\(.*\)\s*$/.test(text) ? -value : value;
}

// Whether a column's numbers have a decimal comma: some end in one with one or
// two figures after it, and none in a point.
const hasComma = (cells) => cells.some((cell) => /\d,\d{1,2}(?!\d)/.test(cell)) && !cells.some((cell) => /\d\.\d{1,2}(?!\d)/.test(cell));

// Adds up a table read by csv.js, whose first row is `names`. Gives { total,
// from, other, rows, symbol, after }: the total, the names of the columns it is
// from (one, or a quantity and a price), the other way to add it up when that
// comes out differently, how many rows had a cost, and the currency, which goes
// `after` the number where the file has it there. `costed` has the numbers of
// the rows with a cost. Null when it has no costs.
export function costOf(table, names) {
    if (table.count < 2 || table.count > MOST) return null;
    const columns = costColumns(names);
    const { quantity } = columns;
    const main = [columns.total, columns.cost, columns.each].find((k) => k >= 0);
    if (main === undefined) return null;
    // The price of one: the column that says so, or the plain cost.
    const each = columns.each >= 0 ? columns.each : columns.cost;

    const rows = [];
    const numbers = [];
    for (let k = 1; k < table.count; k++) {
        const cells = table.row(k);
        if (cells.some((cell) => SUM.test(cell.trim()))) continue;
        rows.push(cells);
        numbers.push(k);
    }
    const read = (column) => {
        const cells = rows.map((row) => (column >= 0 ? row[column]?.trim() : '') || '');
        const comma = hasComma(cells);
        return cells.map((cell) => amountIn(cell, comma));
    };
    const costs = read(main);
    // A last row with only the sum of the others, and no word for it.
    const last = costs.length - 1;
    if (last > 1 && costs[last] !== null && rows[last].filter((cell) => cell.trim()).length <= 2) {
        const above = costs.slice(0, last).reduce((sum, cost) => sum + (cost ?? 0), 0);
        if (Math.abs(above - costs[last]) < 0.006) {
            costs.pop();
            rows.pop();
        }
    }

    // Costs in several currencies don't add up.
    const symbols = new Set();
    let after = false;
    for (const column of new Set([main, each])) {
        if (column < 0) continue;
        for (const text of [names[column], ...rows.map((row) => row[column] ?? '')]) {
            const found = text.match(SYMBOL);
            if (!found) continue;
            symbols.add(found[0].toUpperCase());
            if (text !== names[column] && /\d/.test(text.slice(0, found.index))) after = true;
        }
    }
    if (symbols.size > 1) return null;

    const add = (values) => values.reduce((sum, value) => sum + (value ?? 0), 0);
    const counted = costs.filter((cost) => cost !== null).length;
    if (!counted) return null;
    const alone = { total: add(costs), from: [names[main]] };
    let times = null;
    if (quantity >= 0 && each >= 0) {
        const prices = read(each);
        const counts = read(quantity);
        // A row with no quantity is for one, as postage is.
        times = { total: add(prices.map((price, k) => (price === null ? null : price * (counts[k] ?? 1)))), from: [names[quantity], names[each]] };
    }
    const [best, other] = main === columns.each && times ? [times, null] : [alone, times];
    return {
        ...best,
        other: other && Math.abs(other.total - best.total) >= 0.005 ? other : null,
        rows: counted,
        costed: new Set(numbers.filter((_, k) => (costs[k] ?? null) !== null)),
        symbol: [...symbols][0] || '',
        after,
    };
}

// An amount as it is written: $1,234.50, or 12.00 EUR.
export function money(value, symbol, after) {
    const number = Math.abs(value).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const sign = value < 0 ? '-' : '';
    if (!symbol) return sign + number;
    if (/^[A-Z]{3}$/.test(symbol)) return `${sign}${number} ${symbol}`;
    return after ? `${sign}${number} ${symbol}` : sign + symbol + number;
}
