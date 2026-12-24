import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { createUnc } from '@arcaege/unc';
import { isArchive } from '@arcaege/caca';
import { filesPlugin } from '../site/src/files-plugin.js';
import { stlBox, zipOf } from './files.js';

// Zips among the files that were opened, which open like folders.

const MB = 1048576;
const words = (text) => new TextEncoder().encode(text);
const unc = createUnc({ plugins: [filesPlugin] });
const open = (files) => unc.open({ kind: 'files', files });
const file = (path, bytes, more = {}) => ({ path, size: bytes.length, bytes: async () => bytes, ...more });
const pathsOf = ({ entries }) => entries.map(({ path }) => path);
const closed = ({ entries }) => entries.filter(isArchive).map(({ path }) => path);
// A zip around another, `deep` times over.
const wrapped = (bytes, deep) => (deep ? zipOf({ 'in.zip': wrapped(bytes, deep - 1) }) : bytes);

describe('zips among files', () => {
    test('small ones open with the rest, and so do those in them', async () => {
        const inner = zipOf({ 'c.stl': stlBox([1, 2, 3]), '__MACOSX/._c.stl': words('?') });
        const found = await open([file('p/a.txt', words('a')), file('p/b.zip', zipOf({ 'x/inner.zip': inner, 'b.txt': words('b') }, { deflate: true }))]);
        assert.deepEqual(pathsOf(found), ['p/a.txt', 'p/b.zip/x/inner.zip/c.stl', 'p/b.zip/b.txt']);
        assert.deepEqual(await found.entries[2].bytes(), words('b'));
        assert.equal((await found.entries[1].open()).kind, 'design');
    });

    test('one that is big, or whose size is not known, waits and then opens', async () => {
        const zip = zipOf({ 'a.stl': stlBox([1, 2, 3]), 'more.zip': zipOf({ 'b.txt': words('b') }) });
        for (const size of [300 * MB, null]) {
            const found = await open([file('p/a.txt', words('a')), file('p/big.zip', zip, { size })]);
            assert.deepEqual(closed(found), ['p/big.zip']);
            assert.deepEqual(pathsOf(await found.entries[1].open()), ['a.stl', 'more.zip/b.txt']);
        }
    });

    test('of those still to be downloaded, only 10 MB together are at first', async () => {
        const asked = [];
        const zip = zipOf({ 'a.txt': words('a') });
        const remote = (path, size) => ({ path, size, remote: true, bytes: async ({ onProgress } = {}) => { asked.push(path); onProgress?.({ stage: 'downloading', received: 1, total: 2 }); return zip; } });
        const found = await open([remote('a.zip', 6 * MB), remote('b.zip', 6 * MB), remote('c.zip', 3 * MB), remote('d.txt', 1)]);
        assert.deepEqual(asked, ['a.zip', 'c.zip']);
        assert.deepEqual(pathsOf(found), ['a.zip/a.txt', 'b.zip', 'c.zip/a.txt', 'd.txt']);
        const said = [];
        await found.entries[1].open({ onProgress: (event) => said.push(event.stage) });
        assert.deepEqual([asked.at(-1), said[0]], ['b.zip', 'downloading']);
    });

    test('one by itself opens whatever its size, or says what is wrong', async () => {
        const zip = zipOf({ 'a.txt': words('a') });
        assert.deepEqual(pathsOf(await open([file('big.zip', zip, { size: 900 * MB })])), ['big.zip/a.txt']);
        await assert.rejects(open([file('bad.zip', words('no zip at all, but long enough'))]), /damaged/);
        await assert.rejects(open([file('huge.zip', zip, { size: 3e9 })]), /too big for a browser \(2\.8 GB\)/);
    });

    test('a damaged or an empty one stays, and says so when it is opened', async () => {
        const found = await open([file('a.txt', words('a')), file('bad.zip', words('no zip at all, but long enough')), file('none.zip', zipOf({}))]);
        assert.deepEqual(closed(found), ['bad.zip', 'none.zip']);
        await assert.rejects(found.entries[1].open(), /damaged/);
    });

    test('a zip however deep opens in the end', async () => {
        let found = await open([file('a.txt', words('a')), file('deep.zip', wrapped(zipOf({ 'end.txt': words('end') }), 11))]);
        let clicks = 0;
        for (; closed(found).length; clicks++) found = await found.entries.find(isArchive).open();
        assert.ok(clicks > 1 && clicks < 5, `${clicks} clicks`);
        assert.match(pathsOf(found)[0], /end\.txt$/);
    });

    test('a great many small zips within zips are not all opened', async () => {
        const many = (deep) => zipOf(Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`${k}.zip`, deep ? many(deep - 1) : zipOf({ 'a.txt': words('a') })])));
        const found = await open([file('a.txt', words('a')), file('many.zip', many(2))]);
        assert.ok(found.entries.length < 2000, `${found.entries.length} entries`);
        assert.ok(closed(found).length > 0);
    });

    test('one made to fill the memory is refused', async () => {
        const zeros = zipOf({ 'zeros.bin': new Uint8Array(100 * MB) });
        const { entries } = await open([file('bomb.zip', zipOf({ 'in.zip': zeros }, { deflate: true }))]);
        // (It is within the 256 MB, but it isn't unpacked for that.)
        assert.deepEqual(entries.map(({ path }) => path), ['bomb.zip/in.zip']);
        await assert.rejects(entries[0].open(), /far more than its size/);
        // One that lies about it is stopped on the way.
        const liar = await open([file('liar.zip', zipOf({ 'a.txt': new Uint8Array(100 * MB) }, { deflate: true, says: 10 }))]);
        await assert.rejects(liar.entries[0].bytes(), /far more comes out/);
    });

    test('what is encrypted says so', async () => {
        const found = await open([file('a.txt', words('a')), file('locked.zip', zipOf({ 'b.stl': words('?'), 'c.zip': words('?') }, { encrypted: true }))]);
        assert.deepEqual(found.entries.map(({ path, encrypted }) => [path, encrypted]), [['a.txt', false], ['locked.zip/b.stl', true], ['locked.zip/c.zip', true]]);
        assert.deepEqual(closed(found), []);
    });
});
