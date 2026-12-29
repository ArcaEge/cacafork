import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { looksLikeText, saysDesign, textOf } from '../viewer/src/sniff.js';
import { glbBox, stlBox, zipOf } from './files.js';

const bytes = (text) => new TextEncoder().encode(text);
const wide = (text) => new Uint8Array(new Uint16Array([0xfeff, ...[...text].map((c) => c.charCodeAt(0))]).buffer);
const latin = (text) => Uint8Array.from([...text], (c) => c.charCodeAt(0));

test('text looks like text, in whatever way it is written', () => {
    for (const one of [bytes(''), bytes('[print]\nlayer_height = 0.2\n'), bytes('\x1b[31mred\x1b[0m\n'), bytes('\ufeffnaïve, 日本語 🚀'), wide('a = 1\r\n'), latin('Stärke: 2 mm, Höhe: 5 mm')]) {
        assert.equal(looksLikeText(one), true);
    }
    assert.equal(textOf(wide('a = 1')), 'a = 1');
    assert.equal(textOf(latin('Höhe')), 'Höhe');
});
test('the start of a longer text can stop inside a letter', () => {
    const cut = bytes('日本語').subarray(0, 7);
    assert.equal(looksLikeText(cut, true), true);
    assert.equal(textOf(cut, true), '日本');
});
test('other data does not', () => {
    const noise = gzipSync(Buffer.from(Array.from({ length: 5000 }, (_, k) => (k * k * 7919) % 251)));
    for (const one of [stlBox([10, 20, 30]), glbBox([1, 2, 3]), zipOf({ a: bytes('a') }), noise, Uint8Array.from({ length: 400 }, (_, k) => 128 + (k % 128)), bytes('text, then\0nothing')]) {
        assert.equal(looksLikeText(Uint8Array.from(one)), false);
    }
});
test('a Creo design is one even when it is written as text', () => {
    const part = bytes('#UGC:2 PART 1105 200 1 1 15 2500 2000 abc \\\n#- VERS 0 0\n');
    assert.equal(looksLikeText(part), true);
    assert.equal(saysDesign(part), true);
    assert.equal(saysDesign(bytes('; a program for a chip\nmov ax, 1\n')), false);
});
