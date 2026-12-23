import assert from 'node:assert/strict';
import http from 'node:http';
import { after, beforeEach, describe, test } from 'node:test';
import { createLcsc, pricesIn } from '../server/lcsc.js';
import { readTable } from '../site/src/csv.js';
import { lcscRows, lookUp, orderOf } from '../site/src/lcsc.js';

const rowsOf = async (text) => {
    const table = await readTable(text);
    return lcscRows(table, table.row(0));
};
const partsOf = async (text) => (await rowsOf(text)).map(({ part, need }) => `${part}×${need}`);

describe('finding the parts', () => {
    test('a supplier column and a link, and never the references', async () => {
        const text = [
            '"Reference","Value","Qty","Footprint","Manufacturer Part","Supplier","Supplier Part","Supplier Part URL"',
            '"C1,C2,C13","10u","3","C_0603","CL10A","LCSC","C96446","https://www.lcsc.com/product-detail/C96446.html"',
            '"C1000","1u","1","C_0603","CL10B","LCSC","",""',
            '"C2000","1u","1","C_0603","CL10C","LCSC","C1525",""',
        ].join('\n');
        assert.deepEqual(await rowsOf(text), [{ row: 1, column: 6, part: 'C96446', need: 3 }, { row: 3, column: 6, part: 'C1525', need: 1 }]);
    });
    test('references alone are no parts, whatever their column is called', async () => {
        assert.deepEqual(await partsOf('Designator,Value\nC12345,1u\nC12346,1u\n'), []);
        assert.deepEqual(await partsOf('Parts,Value\nC1,1u\nC1001,1u\n'), []);
        assert.deepEqual(await partsOf('Name,Package\nCap,C0805\nCap,C0603\n'), []);
    });
    test('columns by other names, and by what is in them', async () => {
        assert.deepEqual(await partsOf('Comment,Designator,Footprint,JLCPCB Part #\n1u,"C1,C2",0603,C14\n'), ['C14×2']);
        assert.deepEqual(await partsOf('Name,Number,Pcs\nCap,C96446,4\nLED,c19171390,2\n'), ['C96446×4', 'C19171390×2']);
        assert.deepEqual(await partsOf('Name,Notes\nCap,LCSC part: C96446 or similar\n'), ['C96446×1']);
    });
    test('links as LCSC writes them, and not from other shops', async () => {
        const links = ['https://www.lcsc.com/product-detail/Ceramic-Capacitors_Samsung-CL10A-C10_C96446.html?s=1', 'https://lcsc.com/product-detail/C14663.html', 'https://www.lcsc.com/de/product-detail/C29936.html', 'https://www.mouser.com/product-detail/C555.html', 'https://www.lcsc.com/search?q=C123'];
        assert.deepEqual(await partsOf(`Name,Link\n${links.map((link) => `a,${link}`).join('\n')}\n`), ['C96446×1', 'C14663×1', 'C29936×1']);
    });
    test("another supplier's number isn't LCSC's", async () => {
        assert.deepEqual(await partsOf('Name,Supplier,Supplier Part\nA,Digi-Key,C96446\nB,LCSC,C14663\nC,,C29936\n'), ['C14663×1', 'C29936×1']);
    });
    test('references are counted where there is no quantity, ranges too', async () => {
        assert.deepEqual(await partsOf('Ref,LCSC\n"R1-R4, R9",C98220\nR5 R6,C22548\n'), ['C98220×5', 'C22548×2']);
        assert.deepEqual(await partsOf('Ref,Qty,LCSC\nR1,0,C98220\n'), []);
    });
});

test('an order is at least the smallest one, in whole steps, at the price for that many', () => {
    const prices = new Map([
        ['C1', { min: 20, step: 20, prices: [[20, 0.02], [100, 0.01]] }],
        ['C2', { min: 1, step: 1, prices: [[1, 3], [10, 2]] }],
        ['C3', null],
    ]);
    const near = (found, order, used) => { assert.ok(Math.abs(found.order - order) < 1e-9, `${found.order}`); assert.ok(Math.abs(found.used - used) < 1e-9, `${found.used}`); };
    near(orderOf([{ part: 'C1', need: 6 }], prices), 0.4, 0.12);
    near(orderOf([{ part: 'C1', need: 81 }], prices), 1, 0.81);
    // Two rows of a part are one order.
    near(orderOf([{ part: 'C2', need: 4 }, { part: 'C2', need: 6 }], prices), 20, 20);
    const some = orderOf([{ part: 'C2', need: 1 }, { part: 'C3', need: 1 }, { part: 'C4', need: 1 }], prices);
    assert.deepEqual([some.order, [...some.parts], some.without], [3, [['C2', { each: 3, order: 3, left: null }]], ['C3', 'C4']]);
});

test('parts there are too few of to order are told apart from those with enough', () => {
    const at = (stock) => ({ min: 20, step: 20, stock, prices: [[20, 1]] });
    const prices = new Map([['C1', at(0)], ['C2', at(39)], ['C3', at(40)], ['C4', at(null)], ['C5', at(19)]]);
    const { parts } = orderOf([...['C1', 'C2', 'C3', 'C4'].map((part) => ({ part, need: 21 })), { part: 'C5', need: 1 }], prices);
    assert.deepEqual([...parts].map(([part, { left }]) => [part, left]), [['C1', 0], ['C2', 39], ['C3', null], ['C4', null], ['C5', 19]]);
});
test('the row is marked where the part is named', async () => {
    assert.equal((await rowsOf('Name,Link\na,https://www.lcsc.com/product-detail/C14663.html\n'))[0].column, 1);
});

// LCSC's answer, cut down to what is read.
const detail = (part, more = {}) => ({ code: 200, msg: null, ok: true, result: { productCode: part, minBuyNumber: 20, split: 20, stockNumber: 4100, productPriceList: [{ ladder: 200, usdPrice: 0.0189, currencyPrice: 9 }, { ladder: 20, usdPrice: 0.0246, currencyPrice: 9 }], ...more } });

test("prices are read out of LCSC's answer", () => {
    assert.deepEqual(pricesIn(detail('C96446'), 'C96446'), { min: 20, step: 20, stock: 4100, prices: [[20, 0.0246], [200, 0.0189]] });
    assert.equal(pricesIn(detail('C9', { stockNumber: 0 }), 'C9').stock, 0);
    assert.equal(pricesIn(detail('C9', { stockNumber: 0, hasThirdPartyStock: true }), 'C9').stock, null);
    assert.equal(pricesIn(detail('C9', { stockNumber: undefined }), 'C9').stock, null);
    assert.equal(pricesIn({ code: 200, result: null }, 'C9'), null);
    assert.equal(pricesIn(detail('C9', { productPriceList: [] }), 'C9'), null);
    assert.equal(pricesIn(detail('C8'), 'C9'), undefined);
    assert.equal(pricesIn({ code: 500 }, 'C9'), undefined);
});

describe('the server', () => {
    const open = [];
    after(() => open.forEach((server) => { server.closeAllConnections(); server.close(); }));
    let asked;
    beforeEach(() => { asked = []; });
    const json = (body, init) => Response.json(body, init);
    async function running(reply, options = {}) {
        const lcsc = createLcsc({ fetch: async (address, init) => { const part = new URL(address).searchParams.get('productCode'); asked.push({ part, address, init }); return reply(part); }, ...options });
        const server = await new Promise((resolve) => { const one = http.createServer((request, response) => lcsc(request, response)).listen(0, '127.0.0.1', () => resolve(one)); });
        open.push(server);
        return (parts, headers = { 'Sec-Fetch-Site': 'same-origin' }) => fetch(`http://127.0.0.1:${server.address().port}/lcsc?parts=${parts}`, { headers });
    }

    test('gives prices, and asks LCSC once', async () => {
        const ask = await running((part) => json(part === 'C2' ? { code: 200, result: null } : detail(part)));
        const [first, second] = await Promise.all([ask('C1,C2,C1'), ask('C1')]);
        assert.deepEqual(await first.json(), { parts: { C1: { min: 20, step: 20, stock: 4100, prices: [[20, 0.0246], [200, 0.0189]] }, C2: null }, stopped: false });
        assert.equal(first.headers.get('x-caca-proxy'), '1');
        assert.ok((await second.json()).parts.C1);
        await ask('C1,C2');
        assert.deepEqual(asked.map(({ part }) => part), ['C1', 'C2']);
        assert.deepEqual(Object.keys(asked[0].init.headers), ['Accept', 'User-Agent']);
    });
    test('takes part numbers and nothing else, from its own page', async () => {
        const ask = await running((part) => json(detail(part)));
        for (const parts of ['', 'R1', 'C0', 'C1%26a=b', '../x', 'C1,,C2', Array.from({ length: 26 }, (_, k) => `C${k + 1}`).join()]) assert.equal((await ask(parts)).status, 400, parts);
        assert.equal((await ask('C1', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
        assert.equal((await ask('C1', {})).status, 403);
        assert.equal(asked.length, 0);
    });
    test('leaves LCSC alone once it turns a request away', async () => {
        for (const no of [() => json({}, { status: 403 }), () => json({}, { status: 429 }), () => new Response('<p>Are you a person?', { headers: { 'Content-Type': 'text/html' } }), () => new Response(null, { status: 302, headers: { Location: '/' } })]) {
            asked = [];
            const ask = await running(no, { atOnce: 1 });
            assert.deepEqual(await (await ask('C1,C2,C3')).json(), { parts: {}, stopped: true });
            assert.equal((await (await ask('C4')).json()).stopped, true);
            assert.equal(asked.length, 1);
        }
    });
    test('a part that failed is left out and can be asked for again', async () => {
        let fail = true;
        const ask = await running((part) => { if (part === 'C2' && fail) throw new Error('no'); return json(detail(part)); });
        assert.deepEqual(Object.keys((await (await ask('C1,C2')).json()).parts), ['C1']);
        fail = false;
        assert.deepEqual(Object.keys((await (await ask('C1,C2')).json()).parts), ['C1', 'C2']);
    });
    test('has limits, and says how long to wait', async () => {
        const ask = await running((part) => json(detail(part)), { perVisitor: 3 });
        assert.equal((await ask('C1,C2')).status, 200);
        const refused = await ask('C3,C4');
        assert.equal(refused.status, 429);
        assert.ok(Number(refused.headers.get('retry-after')) > 50);
        // What is known costs nothing.
        assert.equal((await ask('C1,C2')).status, 200);
        assert.equal((await ask('C3')).status, 200);
    });
    test('asks for a few at a time', async () => {
        let now = 0;
        let most = 0;
        const ask = await running(async (part) => { most = Math.max(most, ++now); await new Promise((resolve) => { setTimeout(resolve, 5); }); now--; return json(detail(part)); }, { atOnce: 3 });
        await ask('C1,C2,C3,C4,C5,C6,C7,C8');
        assert.equal(most, 3);
        assert.equal(asked.length, 8);
    });
});

test('the page asks in batches, waits when told to, and asks for nothing twice', async (t) => {
    const calls = [];
    let busy = true;
    t.mock.method(globalThis, 'fetch', async (address) => {
        calls.push(address);
        const headers = { 'X-Caca-Proxy': '1', 'Retry-After': '7' };
        if (calls.length === 2 && busy) { busy = false; return Response.json({}, { status: 429, headers }); }
        return Response.json({ parts: Object.fromEntries(address.split('=')[1].split(',').map((part) => [part, null])), stopped: false }, { headers });
    });
    const waited = [];
    const parts = Array.from({ length: 30 }, (_, k) => `C${k + 100}`);
    const found = await lookUp([...parts, 'C100'], { wait: async (ms) => { waited.push(ms); } });
    assert.equal(found.size, 30);
    assert.deepEqual([calls.length, waited], [3, [7000]]);
    await lookUp(parts);
    assert.equal(calls.length, 3);
    t.mock.method(globalThis, 'fetch', async () => new Response('<!doctype html>'));
    assert.equal(await lookUp(['C999']), null);
});
