// Telling text from other data, for files whose ending says nothing.

const CONTROLS = /[\0-\x08\x0e-\x1a\x1c-\x1f\x7f]/g;

const read = (bytes, encoding, options) => {
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes, options); } catch { return null; }
};

// The text in some bytes: UTF-8 unless they say or show otherwise. `part` is for
// the start of a longer file, which can stop inside a letter.
export function textOf(bytes, part = false) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    return read(bytes, 'utf-8', { stream: part }) ?? new TextDecoder('windows-1252').decode(bytes);
}

// Whether some bytes look like text: next to none of the control characters that
// other data is full of and, where they aren't UTF-8, mostly plain letters.
export function looksLikeText(bytes, part = false) {
    const text = textOf(bytes, part);
    if (text.includes('\0')) return false;
    if ((text.match(CONTROLS)?.length || 0) > text.length / 1000) return false;
    const wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
    if (wide || read(bytes, 'utf-8', { stream: part }) !== null) return true;
    let high = 0;
    for (const byte of bytes) if (byte > 0x7f) high++;
    return high < bytes.length * 0.3;
}

// Whether some bytes are a design although they look like text, as many of Creo's
// do: all of those start the same way.
export const saysDesign = (bytes) => String.fromCharCode(...bytes.subarray(0, 5)) === '#UGC:';
