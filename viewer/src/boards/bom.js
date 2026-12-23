import { el } from '../dom.js';
import { inOrder, plural } from './parts.js';

// The table of an interactive BOM, under its board. Picking a line lights up its
// parts, and picking a part on the board finds its line.

const REFS = 12;

export function bomTable(host, { board, bom }, light) {
    const refs = (row) => row.ids.map((id) => board.parts[id].ref).sort(inOrder);
    const sides = (row) => {
        const on = new Set(row.ids.map((id) => board.parts[id].side));
        return on.size > 1 ? 'Both' : on.has('bottom') ? 'Bottom' : 'Top';
    };
    const search = el('input', 'cad-board-search');
    search.type = 'search';
    search.placeholder = 'Filter the parts list';
    search.setAttribute('aria-label', search.placeholder);
    const scroll = el('div', 'cad-bom-scroll');
    const table = el('table', 'cad-bom-table');
    const head = el('tr');
    for (const name of ['References', 'Quantity', 'Side', ...bom.columns]) head.append(Object.assign(el('th', '', name), { scope: 'col' }));
    const body = el('tbody');
    const none = el('p', 'cad-note', 'No parts match.');
    let picked = null;
    const lines = bom.rows.map((row, k) => {
        const line = el('tr');
        const names = refs(row);
        const first = el('td');
        // (The button is what the keyboard reaches; the whole line takes a click.)
        const name = el('button', 'cad-bom-pick', names.length > REFS ? `${names.slice(0, REFS).join(', ')} and ${names.length - REFS} more` : names.join(', '));
        name.type = 'button';
        name.title = names.join(', ');
        first.append(name);
        line.append(first, el('td', 'cad-bom-number', String(row.ids.length)), el('td', '', sides(row)), ...bom.columns.map((column, i) => el('td', '', row.values[i] ?? '')));
        line.addEventListener('click', () => {
            mark(picked === k ? null : k);
            light(picked === null ? [] : row.ids);
        });
        body.append(line);
        return { line, words: [...names, ...row.values].join(' ').toLowerCase() };
    });
    function mark(k) {
        picked = k;
        lines.forEach(({ line }, i) => { line.classList.toggle('is-selected', i === k); line.querySelector('button').setAttribute('aria-pressed', String(i === k)); });
    }
    search.addEventListener('input', () => {
        const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
        for (const one of lines) one.line.hidden = !words.every((word) => one.words.includes(word));
        none.hidden = lines.some(({ line }) => !line.hidden);
    });
    none.hidden = lines.length > 0;
    table.append(el('thead'), body);
    table.firstChild.append(head);
    scroll.append(table, none);
    if (bom.left.length) scroll.append(el('p', 'cad-note', `${bom.leftLabel}: ${bom.left.sort(inOrder).join(', ')}`));
    host.append(search, scroll);

    const rowOf = new Map(bom.rows.flatMap((row, k) => row.ids.map((id) => [id, k])));
    return {
        summary: `${plural(bom.rows.length, 'line')} for ${plural(bom.rows.reduce((sum, row) => sum + row.ids.length, 0), 'part')}`,
        // The line a part is on, in view. (Only this list scrolls, not the page.)
        find(part) {
            mark(rowOf.get(part) ?? null);
            const line = lines[picked]?.line;
            if (!line || line.hidden) return;
            const [box, space] = [line.getBoundingClientRect(), scroll.getBoundingClientRect()];
            if (box.top < space.top + 33 || box.bottom > space.bottom) scroll.scrollTop += box.top - space.top - space.height / 2;
        },
    };
}
