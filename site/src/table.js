import { costOf, money } from './cost.js';
import { layoutOf, linksIn, readTable, ROW, windowOf } from './csv.js';
import { lcscRows, lookUp, orderOf } from './lcsc.js';

// Draws a CSV as a table. Only the rows near the view are in the page, unless
// there are few. Every cell goes in with textContent, as the file may be
// anyone's.

// Past this many columns the rest are left out, and the summary says so.
const MOST_COLUMNS = 200;
// A table with no more cells than this is drawn whole, so that the browser can
// search and copy all of it.
const FEW = 10_000;
// A cell shows the start of a longer text. Picking it shows this much.
const CELL = 500;
const WHOLE_CELL = 100_000;
// A cell's padding on both sides, and the line after it, as style.css has them.
const EDGES = 2 * 13.2 + 1;
// How tall the view is taken to be until it is in the page.
const VIEW = 800;

// What is over the prices beside LCSC's parts.
const LABELS = { each: 'LCSC each', order: 'To order', stock: '' };

function make(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
}
const plural = (count, word) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

// Puts text in a node, with its web addresses as links.
function fill(node, text, most) {
    const start = text.slice(0, most);
    if (!/https?:/i.test(start)) {
        node.textContent = start;
        return;
    }
    for (const piece of linksIn(start, start.length < text.length)) {
        if (!piece.href) {
            node.append(piece.text);
            continue;
        }
        const link = make('a');
        link.textContent = piece.text;
        link.href = piece.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer nofollow';
        node.append(link);
    }
}

// What a parts list adds up to, or null for a table without costs.
function costLine(cost) {
    if (!cost) return null;
    const line = make('p', 'csv-cost');
    const named = (columns) => columns.map((name) => name.trim().slice(0, 40)).join(' × ');
    const sum = make('strong');
    sum.textContent = money(cost.total, cost.symbol, cost.after);
    const from = cost.from.length > 1 ? named(cost.from) : `the ${named(cost.from)} column`;
    const other = cost.other ? ` (${named(cost.other.from)} gives ${money(cost.other.total, cost.symbol, cost.after)})` : '';
    line.append('Adds up to ', sum, ` from ${from}${other} across ${plural(cost.rows, 'row')}.`);
    return line;
}

const strong = (text) => {
    const node = make('strong');
    node.textContent = text;
    return node;
};
// The first few of a list, and how many more.
const some = (list) => list.slice(0, 5).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '');

// What the LCSC parts with no cost in the file come to at LCSC's prices, filled
// in once they are here, or null for a table with none. `mark` is then given what
// to say beside each part: rows' numbers to { column, each, order, stock }.
function lcscLine(data, cost, mark) {
    const rows = lcscRows(data, data.row(0)).filter(({ row }) => !cost?.costed.has(row));
    if (!rows.length) return null;
    const line = make('p', 'csv-cost csv-lcsc');
    line.setAttribute('role', 'status');
    const all = new Set(rows.map(({ part }) => part)).size;
    const which = cost ? ' with no cost in the file' : '';
    line.textContent = `Looking up ${plural(all, 'part')}${which} at LCSC…`;
    // Until the line is in the page, and for as long as it stays there.
    let shown = false;
    const wanted = () => { shown ||= line.isConnected; return !shown || line.isConnected; };
    lookUp(rows.map(({ part }) => part), { wanted }).catch(() => new Map()).then((prices) => {
        if (!prices) {
            line.textContent = `This site can't look up LCSC's prices, for ${plural(all, 'part')}${which}.`;
            return;
        }
        const { order, used, parts, without } = orderOf(rows, prices);
        if (!parts.size) {
            line.textContent = `No prices came back from LCSC for ${plural(all, 'part')}${which}.`;
            return;
        }
        const dollars = (value) => money(value, 'US$');
        const those = `${without.length ? `${parts.size} of ` : ''}${plural(all, 'part')}${which}`;
        line.replaceChildren(strong(dollars(order)), ` at LCSC for ${those}, with its minimum quantities. Just the quantities listed come to ${dollars(used)}.`);
        // Only dollars add up with dollars.
        if (cost && /^(?:US)?\$$|^USD$/.test(cost.symbol)) line.append(' With the costs in the file, that makes ', strong(dollars(cost.total + order)), '.');
        const left = [...parts.values()].map((part) => part.left).filter((stock) => stock !== null);
        const out = left.filter((stock) => !stock).length;
        const low = left.length - out;
        const are = (many) => `${many} ${many === 1 ? 'is' : 'are'}`;
        if (left.length) line.append(` Of those, ${[out && `${are(out)} out of stock`, low && `${are(low)} low on stock`].filter(Boolean).join(' and ')}.`);
        // A part in several rows is one order, so only the first has its cost.
        const first = new Map();
        mark(new Map(rows.map(({ row, column, part }) => {
            const at = parts.get(part);
            if (!at) return [row, { column, each: 'No price', order: '', stock: '' }];
            if (!first.has(part)) first.set(part, row);
            return [row, {
                column,
                each: `$${at.each.toLocaleString('en', { minimumFractionDigits: 4, maximumFractionDigits: 6 })}`,
                order: first.get(part) === row ? money(at.order, '$') : `in row ${first.get(part)}`,
                stock: at.left === null ? '' : at.left ? `Only ${at.left.toLocaleString()} left` : 'Out of stock',
            }];
        })));
        if (without.length) line.append(` No price for ${some(without)}.`);
        line.append(' Prices are before shipping and tax.');
    });
    return line;
}

// Gives the element and a line about what is in it, or null for an empty file.
export async function table(text, name, separator = null) {
    const data = await readTable(text, separator);
    if (!data.count) return null;
    const { header, columns } = layoutOf(data, MOST_COLUMNS);
    const above = header ? 1 : 0;
    const count = data.count - above;

    const box = make('div', 'cad-file-text csv');
    const scroll = make('div', 'csv-scroll');
    scroll.style.setProperty('--csv-row', `${ROW}px`);
    // Reachable by keyboard, to scroll it.
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', name);
    const sheet = make('table');
    sheet.setAttribute('aria-rowcount', data.count);
    sheet.setAttribute('aria-colcount', data.columns + 1);
    // Each column's width is set, so that it doesn't change with the rows
    // that happen to be drawn. EDGES is a cell's padding and its line, in pixels.
    const widths = [String(count).length, ...columns.map(({ width }) => width)];
    const sizes = make('colgroup');
    sizes.append(...widths.map((width) => {
        const column = make('col');
        column.style.width = `calc(${width}ch + ${EDGES}px)`;
        return column;
    }));
    const wide = () => `calc(${widths.reduce((sum, width) => sum + width, 0)}ch + ${widths.length * EDGES}px)`;
    sheet.style.width = wide();
    const head = make('thead');
    const body = make('tbody');
    sheet.append(sizes, head, body);
    scroll.append(sheet);

    // The cell being read in full, under the table.
    const reading = make('div', 'csv-cell');
    reading.hidden = true;
    const words = make('div', 'csv-cell-text');
    const close = make('button', 'csv-cell-close');
    close.type = 'button';
    close.textContent = 'Close';
    reading.append(words, close);
    let marks = new Map();
    // How wide each thing beside a part is, in characters, and all of it with
    // the 2ch before each (.csv-side).
    const room = { each: 0, order: 0, stock: 0 };
    const taken = () => Object.values(room).reduce((sum, width) => sum + (width && width + 2), 0);
    if (header) {
        const cost = costOf(data, data.row(0));
        box.append(...[costLine(cost), lcscLine(data, cost, (found) => { marks = found; showMarks(); })].filter(Boolean));
    }
    box.append(scroll, reading);
    let picked = null;

    function rowOf(at) {
        const cells = data.row(at);
        const naming = header && at === 0;
        const row = make('tr');
        row.setAttribute('aria-rowindex', at + 1);
        row.dataset.at = at;
        const number = make('th', 'csv-number');
        if (!naming) {
            number.scope = 'row';
            number.textContent = at + 1 - above;
        }
        row.append(number, ...columns.map(({ numbers }, k) => {
            const cell = make(naming ? 'th' : 'td', numbers ? 'is-number' : '');
            if (naming) cell.scope = 'col';
            if (cells[k]) fill(cell, cells[k], CELL);
            if (picked?.at === at && picked.column === k) cell.classList.add('is-picked');
            return cell;
        }));
        markRow(row, at);
        return row;
    }
    // Puts a part's price and stock at the right of its cell, one under another
    // from row to row. The styles draw the words, so that copying a row gives
    // only what is in the file.
    function markCell(cell, mark) {
        if (!cell) return;
        const side = make('span', 'csv-side');
        for (const [kind, width] of Object.entries(room)) {
            if (!width) continue;
            const slot = make('span', `csv-${kind}`);
            slot.dataset.says = mark[kind];
            slot.style.width = `${width}ch`;
            side.append(slot);
        }
        cell.classList.add('has-side');
        cell.style.setProperty('--csv-side', `${taken()}ch`);
        cell.append(side);
    }
    function markRow(row, at) {
        const mark = marks.get(at);
        if (!mark) return;
        if (mark.stock) row.classList.add('is-short');
        markCell(row.children[mark.column + 1], mark);
    }
    // Marks what is drawn, and widens the columns for it.
    function showMarks() {
        for (const kind of Object.keys(room)) room[kind] = Math.max(...[...marks.values()].map((mark) => mark[kind].length));
        room.each = Math.max(room.each, LABELS.each.length);
        room.order = Math.max(room.order, LABELS.order.length);
        for (const column of new Set([...marks.values()].map((mark) => mark.column))) {
            if (column >= columns.length) continue;
            widths[column + 1] += taken();
            sizes.children[column + 1].style.width = `calc(${widths[column + 1]}ch + ${EDGES}px)`;
            markCell(head.firstChild.children[column + 1], LABELS);
        }
        sheet.style.width = wide();
        for (const [at, row] of drawn) markRow(row, at + above);
    }
    if (header) head.append(rowOf(0));

    const space = () => {
        const row = make('tr', 'csv-space');
        row.setAttribute('aria-hidden', 'true');
        const cell = make('td');
        cell.colSpan = widths.length;
        row.append(cell);
        return row;
    };
    const before = space();
    const after = space();
    const leave = (row, height) => {
        row.hidden = !height;
        row.firstChild.style.height = `${height}px`;
    };
    body.append(before, after);
    const drawn = new Map();
    const whole = data.count * columns.length <= FEW;
    function draw() {
        const view = scroll.clientHeight ? scroll.clientHeight - head.offsetHeight : VIEW;
        const show = whole ? { first: 0, last: count, before: 0, after: 0 } : windowOf(count, scroll.scrollTop, Math.max(ROW, view));
        for (const [k, row] of drawn) {
            if (k >= show.first && k < show.last) continue;
            row.remove();
            drawn.delete(k);
        }
        // Rows already there aren't moved, which would lose what is selected.
        let next = before.nextSibling;
        for (let k = show.first; k < show.last; k++) {
            const row = drawn.get(k);
            if (row) {
                next = row.nextSibling;
                continue;
            }
            const added = rowOf(k + above);
            drawn.set(k, added);
            body.insertBefore(added, next);
        }
        leave(before, show.before);
        leave(after, show.after);
    }
    draw();
    if (!whole) {
        scroll.addEventListener('scroll', draw, { passive: true });
        new ResizeObserver(draw).observe(scroll);
    }

    function read(cell) {
        sheet.querySelector('.is-picked')?.classList.remove('is-picked');
        const at = cell ? { at: Number(cell.parentNode.dataset.at), column: cell.cellIndex - 1 } : null;
        // A second click on the same cell closes it.
        picked = at && !(picked?.at === at.at && picked.column === at.column) ? at : null;
        reading.hidden = !picked;
        words.replaceChildren();
        if (!picked) return;
        cell.classList.add('is-picked');
        fill(words, data.row(picked.at)[picked.column] ?? '', WHOLE_CELL);
        words.scrollTop = 0;
    }
    sheet.addEventListener('click', (event) => {
        const cell = event.target.closest('td, thead th');
        if (!cell || cell.cellIndex === 0 || cell.closest('.csv-space') || event.target.closest('a') || !getSelection().isCollapsed) return;
        // One that is all there to see has nothing more to show.
        if (cell.scrollWidth > cell.clientWidth || /[\r\n]/.test(cell.textContent)) read(cell);
    });
    close.addEventListener('click', () => { read(null); scroll.focus(); });

    const rest = data.columns > columns.length ? `, the first ${columns.length} shown` : '';
    return { element: box, summary: `${plural(count, 'row')} · ${plural(data.columns, 'column')}${rest}` };
}
