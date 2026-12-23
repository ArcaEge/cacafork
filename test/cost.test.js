import assert from 'node:assert/strict';
import { test } from 'node:test';
import { amountIn, costColumns, costOf, money } from '../site/src/cost.js';
import { readTable } from '../site/src/csv.js';

const cost = async (text) => {
    const table = await readTable(text);
    return costOf(table, table.row(0));
};

test('a cost column is added up, and what the quantities make of it', async () => {
    const found = await cost('Part,Quantity,Cost\nMotor,2,$10.00\nScrew,10,$0.50\nPostage,,$4.00\n');
    assert.deepEqual(found, { total: 14.5, from: ['Cost'], other: { total: 29, from: ['Quantity', 'Cost'] }, rows: 3, costed: new Set([1, 2, 3]), symbol: '$', after: false });
});

test('a unit price is only added up by the quantity', async () => {
    const found = await cost('Item,Qty,Unit Price (USD)\nMotor,2,10\nScrew,10,0.5\n');
    assert.deepEqual([found.total, found.from, found.other, found.symbol], [25, ['Qty', 'Unit Price (USD)'], null, 'USD']);
    assert.equal(money(found.total, found.symbol, found.after), '25.00 USD');
});

test('a total column wins, and nothing else is said when all agree', async () => {
    const found = await cost('Item,Qty,Price each,Total price\nMotor,2,10,20\nScrew,10,0.5,5\n');
    assert.deepEqual([found.total, found.from, found.other, found.rows], [25, ['Total price'], null, 2]);
});

test('a row that is itself a total is left out', async () => {
    assert.equal((await cost('Item,Qty,Cost\nMotor,1,10\nScrew,1,5\nTotal,,15\n')).total, 15);
    assert.equal((await cost('Item,Qty,Cost\nMotor,1,10\nScrew,1,5\n,,15\n')).total, 15);
});

test('columns are told by many names, and not by lookalikes', () => {
    assert.deepEqual(costColumns(['QTY.', 'unit_cost', 'Ext. Price']), { quantity: 0, total: 2, each: 1, cost: -1 });
    assert.deepEqual(costColumns(['# of units', 'Price/unit']), { quantity: 0, total: -1, each: 1, cost: -1 });
    assert.deepEqual(costColumns(['Name', 'Weight total', 'Currency', 'Pcs', 'Price']), { quantity: 3, total: -1, each: -1, cost: 4 });
});

test('amounts are read as people write them', () => {
    assert.equal(amountIn('$1,234.50'), 1234.5);
    assert.equal(amountIn('1.234,50 €', true), 1234.5);
    assert.equal(amountIn('-£3'), -3);
    assert.equal(amountIn('free'), null);
    assert.equal(amountIn('~12.5 each'), 12.5);
});

test('there is nothing to say without costs, or with several currencies', async () => {
    assert.equal(await cost('Name,Count\nA,1\n'), null);
    assert.equal(await cost('Name,Cost\nA,\nB,n/a\n'), null);
    assert.equal(await cost('Name,Cost\nA,$1\nB,£1\n'), null);
});

test('a decimal comma is told from the whole column', async () => {
    const found = await cost('Teil;Qty;Price\nA;2;1,50 €\nB;1;1.200,00 €\n');
    assert.deepEqual([found.total, found.other.total, money(found.total, found.symbol, found.after)], [1201.5, 1203, '1,201.50 €']);
});
