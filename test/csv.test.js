import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNumber, layoutOf, linksIn, readTable, ROW, separatorOf, windowOf } from '../site/src/csv.js';
import { canPreview } from '../viewer/src/files.js';

const read = async (text, separator) => {
    const table = await readTable(text, separator);
    return Array.from({ length: table.count }, (_, k) => table.row(k));
};
const layout = async (text) => layoutOf(await readTable(text), 200);
const links = (text, part) => linksIn(text, part).filter(({ href }) => href).map((piece) => piece.text);

test('CSV and TSV files have a preview', () => {
    for (const name of ['a.csv', 'a.CSV', 'a.tsv']) assert.equal(canPreview({ name }), true);
});

test('cells in quotes hold separators, quotes and line breaks', async () => {
    assert.deepEqual(await read('a,"b, c","d ""e"""\n"f\r\ng",,""\n'), [['a', 'b, c', 'd "e"'], ['f\r\ng', '', '']]);
    assert.deepEqual(await read('""""\n"a"b,c"d"\n'), [['"'], ['ab', 'c"d"']]);
});
test('rows end in LF, CRLF or CR, and an empty last line is no row', async () => {
    for (const end of ['\n', '\r\n', '\r']) {
        assert.deepEqual(await read(['a,b', 'c,d'].join(end)), [['a', 'b'], ['c', 'd']]);
        assert.deepEqual(await read(['a,b', '', 'c,', ''].join(end)), [['a', 'b'], [''], ['c', '']]);
    }
});
test('a byte order mark and a sep= line are not cells', async () => {
    assert.deepEqual(await read('\ufeffa,b\n1,2'), [['a', 'b'], ['1', '2']]);
    assert.deepEqual(await read('\ufeff"a",b'), [['a', 'b']]);
    assert.deepEqual(await read('\ufeffsep=;\r\na,b;c\r\n'), [['a,b', 'c']]);
    assert.deepEqual(await read('sep=\t\na,b\tc'), [['a,b', 'c']]);
    assert.deepEqual(await read(''), []);
    assert.deepEqual(await read('\ufeff'), []);
});
test('rows can be of different lengths', async () => {
    const table = await readTable('a,b\n1\n1,2,3,4\n');
    assert.equal(table.columns, 4);
    assert.deepEqual(table.row(1), ['1']);
    assert.deepEqual(table.row(2), ['1', '2', '3', '4']);
});
test('a quote that is never closed does not swallow the file', async () => {
    assert.deepEqual(await read('a,b\n1,"2\n3,4\n'), [['a', 'b'], ['1', '"2'], ['3', '4']]);
    assert.deepEqual(await read('a,b\n1,"2\n3,""\n'), [['a', 'b'], ['1', '"2'], ['3', '']]);
});

test('what separates the cells is worked out', () => {
    assert.equal(separatorOf('a,b,c\n1,2,3\n'), ',');
    assert.equal(separatorOf('a;b;c\n1,5;2,5;3\n'), ';');
    assert.equal(separatorOf('1,5;2,5\n3,5;4,5\n'), ';');
    assert.equal(separatorOf('a\tb\n1, 2\t3\n'), '\t');
    assert.equal(separatorOf('a|b\nx, y|z\n'), '|');
    assert.equal(separatorOf('id;text\n1;Hello, you\n2;Hi\n'), ';');
    assert.equal(separatorOf('name,note\nBob,"hi; there; you"\nAmy,"a;b"\n'), ',');
    assert.equal(separatorOf('a;b;c\n1\n2\n'), ';');
    assert.equal(separatorOf('one\ntwo\n'), ',');
    assert.equal(separatorOf(''), ',');
    assert.equal(separatorOf(`a;b\n${'1,2;3\n'.repeat(30_000)}`), ';');
});
test('a TSV is split at tabs, whatever is in it', async () => {
    assert.deepEqual(await read('a,b,c\td\n', '\t'), [['a,b,c', 'd']]);
});

test('numbers are told from other text', () => {
    for (const one of ['1', '-2.5', '1,234.56', '1.234,56', '1 234', '1e-5', '.5', '12.5%', '$3.20', '3,20 €', '+7']) assert.equal(isNumber(one), true, one);
    for (const one of ['', '-', '$', '1.2.3', '2024-01-05', '12:30', '3 mm', '0x1f', 'e5', '192.168.1.1']) assert.equal(isNumber(one), false, one);
});
test('the first row is a header when it looks like one', async () => {
    const parts = await layout('part,count\nnut,10\nbolt,\nplate,n/a\n');
    assert.equal(parts.header, true);
    assert.deepEqual(parts.columns.map(({ numbers }) => numbers), [false, true]);
    assert.equal((await layout('country,2019,2020\nFrance,1.5,2\n')).header, true);
    assert.equal((await layout('nut,10\nbolt,4\n')).header, false);
    assert.equal((await layout('1,2\n3,4\n')).header, false);
    assert.equal((await layout('a,b\n')).header, false);
    assert.equal((await layout('https://a.example,b\nhttps://b.example,c\n')).header, false);
    assert.equal((await layout('A report,,,\nname,count,size,weight\nnut,1,2,3\n')).header, false);
});
test('columns are as wide as what is in them, up to a point', async () => {
    const { columns } = await layout(`a,b,c\n1,${'long '.repeat(100)},日本語日本語\n`);
    assert.ok(columns[0].width < 8);
    assert.equal(columns[1].width, 48);
    assert.equal(columns[2].width, 13);
    assert.equal(layoutOf(await readTable(`${'a,'.repeat(500)}b\n`), 200).columns.length, 200);
});

test('a long file is read quickly, and any row of it', async () => {
    const text = `name,note,count\n${Array.from({ length: 200_000 }, (_, k) => `part ${k},"a, ""b""",${k}`).join('\n')}\n`;
    const started = performance.now();
    const table = await readTable(text);
    assert.equal(table.count, 200_001);
    assert.deepEqual(table.row(150_000), ['part 149999', 'a, "b"', '149999']);
    assert.equal(layoutOf(table, 200).header, true);
    assert.ok(performance.now() - started < 3000);
});

test('the rows drawn are those in view, wherever it is scrolled', () => {
    const view = 600;
    for (const count of [1, 10, 200_000, 3_000_000]) {
        const { before: b0, after: a0, first: f0, last: l0 } = windowOf(count, 0, view);
        assert.equal(f0, 0);
        const height = b0 + a0 + (l0 - f0) * ROW;
        const most = Math.max(0, height - view);
        for (const top of [0, 1, ROW - 1, ROW, 500, most / 3, most / 2, most - 100, most - ROW - 1, most - 1, most].filter((one) => one >= 0 && one <= most)) {
            const { first, last, before, after } = windowOf(count, top, view);
            const where = `${count} rows at ${top}`;
            assert.ok(first >= 0 && last <= count && before >= 0 && after >= 0 && last - first < 60, where);
            // The page stays as tall as it was, or its scroll bar would jump.
            assert.ok(Math.abs(before + after + (last - first) * ROW - height) < 0.01, where);
            assert.ok(before <= top + 0.01, where);
            assert.ok(before + (last - first) * ROW >= Math.min(top + view, count * ROW) - ROW, where);
        }
        assert.equal(windowOf(count, most, view).last, count);
    }
    assert.equal(windowOf(200_000, ROW * 1000, view).before, windowOf(200_000, ROW * 1000, view).first * ROW);
    // Fewer rows than it was scrolled past, as a browser can say for a moment.
    assert.equal(windowOf(3, 1e9, view).last, 3);
});

test('only web addresses are links', () => {
    assert.deepEqual(linksIn('see https://a.example/b?c=d#e now'), [{ text: 'see ' }, { text: 'https://a.example/b?c=d#e', href: 'https://a.example/b?c=d#e' }, { text: ' now' }]);
    assert.deepEqual(linksIn('HTTP://A.example'), [{ text: 'HTTP://A.example', href: 'http://a.example/' }]);
    for (const one of ['javascript:alert(1)', ' JavaScript://%0aalert(1)', 'data:text/html,<b>', 'file:///etc/passwd', 'vbscript:x', 'ftp://a.example', 'www.a.example', 'https://', 'http://[bad', 'xhttps://a.example', '']) assert.deepEqual(links(one), [], one);
});
test('an address leaves out the punctuation around it', () => {
    assert.deepEqual(links('(see https://a.example/b). Or https://a.example/c, https://a.example/d!'), ['https://a.example/b', 'https://a.example/c', 'https://a.example/d']);
    assert.deepEqual(links('https://a.example/Nut_(m3) (https://a.example/Nut_(m4)) [https://a.example/e]'), ['https://a.example/Nut_(m3)', 'https://a.example/Nut_(m4)', 'https://a.example/e']);
    assert.deepEqual(links('=HYPERLINK("http://a.example/x","here")'), ['http://a.example/x']);
    assert.deepEqual(links("['https://a.example/1','https://a.example/2'] https://a.example/3,https://a.example/4;https://a.example/5"), [1, 2, 3, 4, 5].map((k) => `https://a.example/${k}`));
    assert.deepEqual(links('https://web.example/2020/https://a.example/ <https://a.example/f>'), ['https://web.example/2020/https://a.example/', 'https://a.example/f']);
    assert.equal(linksIn('a https://a.example/b). c').map(({ text }) => text).join(''), 'a https://a.example/b). c');
});
test('an address cut short is not a link', () => {
    assert.deepEqual(links('https://a.example/b https://a.example/c.', true), ['https://a.example/b']);
});
test('odd text takes no long time to look through', () => {
    const started = performance.now();
    for (const one of [')', ',', "'", '(', 'https://', 'https://a,', 'a']) linksIn(`https://a.example/${one.repeat(100_000 / one.length)}`);
    for (const one of ['1', '1,', '1 000', ' ']) isNumber(one.repeat(30));
    assert.ok(performance.now() - started < 3000);
});
