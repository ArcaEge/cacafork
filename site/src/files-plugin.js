import { listZip, unzipEntry } from '@arcaege/unc/kit';
import { sizeText } from '@arcaege/caca';

// Files someone picked or dropped, as a unc plugin: they become a collection
// like an archive's, so an assembly finds its parts among them, and the one
// they are for is suggested. unc.open({ kind: 'files', files }), where each is
// { path, size, bytes() }, and blob() for one on the computer. `remote` files
// have still to be downloaded, and `size` can be null.
//
// A zip among them opens like a folder, and so does one in that, however deep.
// Small ones open with the rest. Any other stays as one entry, and the viewer
// opens it when someone clicks it: that entry's `source` is { kind: 'files',
// zip }, which comes back here.

const CLUTTER = /(^|\/)(__MACOSX\/|\.DS_Store$|\._[^/]*$|Thumbs\.db$|desktop\.ini$|\.git\/)/i;
const isZip = (path) => /\.zip$/i.test(path);
// Together, how much of the zips to unpack in the page before anyone asks, or
// to download for it.
const ZIP_LIMIT = 256 * 1048576;
const REMOTE_ZIP_LIMIT = 10 * 1048576;
// A zip can hold itself, or a great many small ones, so size alone never stops.
const MOST_ZIPS = 200;
const DEEPEST = 4;

// A page can't hold much more than this in one piece.
const TOO_BIG = 2e9;
// What is zipped already hardly gets smaller, so a zip within a zip that does,
// by this much, was made to fill the memory.
const BOMB = 200;
const HARMLESS = 64 * 1048576;

const checkSize = (size) => { if (size > TOO_BIG) throw new Error(`it's too big for a browser (${sizeText(size)}), so unzip it on your computer first`); };

// One file out of a zip. A zip can say a file is small when it isn't, so what
// comes out is counted.
async function unpack(entry) {
    checkSize(entry.size);
    if (entry.method !== 8) return unzipEntry(entry);
    const most = Math.max(entry.size, HARMLESS);
    let size = 0;
    const counted = new TransformStream({
        transform(chunk, out) {
            size += chunk.length;
            if (size > most) throw new Error('far more comes out of it than the zip says');
            out.enqueue(chunk);
        },
    });
    const stream = new Blob([entry.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(counted);
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// The files in a zip, by their paths in it. Only the list is read: each file is
// unpacked when it is opened.
async function filesIn(zip, options) {
    checkSize(zip.size);
    if (zip.size > HARMLESS && zip.size > zip.packed * BOMB) throw new Error('it unpacks to far more than its size, as harmful zips do');
    return [...listZip(await zip.bytes(options))].filter(([path]) => !CLUTTER.test(path)).map(([path, entry]) => ({
        path,
        size: entry.size,
        packed: entry.raw.length,
        encrypted: Boolean(entry.encrypted),
        bytes: () => unpack(entry),
    }));
}

// Some files as entries, with the small zips among them opened.
async function entriesOf(files, { signal }) {
    const entries = [];
    let bytes = files.some((file) => file.remote) ? REMOTE_ZIP_LIMIT : ZIP_LIMIT;
    let zips = MOST_ZIPS;
    const add = async (file, depth) => {
        const { path, size, encrypted = false, blob } = file;
        if (CLUTTER.test(path)) return;
        const closed = isZip(path) && !encrypted;
        if (closed && size !== null && size <= bytes && zips > 0 && depth < DEEPEST) {
            bytes -= size;
            zips--;
            const inside = await filesIn(file, { signal }).catch(() => []);
            signal?.throwIfAborted();
            for (const one of inside) await add({ ...one, path: `${path}/${one.path}` }, depth + 1);
            // One that is damaged or empty says so when it is clicked.
            if (inside.length) return;
        }
        entries.push({ path, size, encrypted, bytes: file.bytes, ...(blob && { blob }), ...(closed && { source: { kind: 'files', zip: file } }) });
    };
    for (const file of files) await add(file, 0);
    return entries;
}

export const filesPlugin = {
    id: 'files',
    async open({ source }, { progress, signal } = {}) {
        if (source.zip) return { kind: 'collection', entries: await entriesOf(await filesIn(source.zip, { onProgress: progress, signal }), { signal }) };
        const { files } = source;
        // One zip by itself is what they want to see, whatever its size.
        if (files.length === 1 && isZip(files[0].path)) {
            const [zip] = files;
            const inside = await filesIn(zip, { onProgress: progress, signal });
            return { kind: 'collection', entries: await entriesOf(inside.map((file) => ({ ...file, path: `${zip.path}/${file.path}` })), { signal }) };
        }
        return { kind: 'collection', entries: await entriesOf(files, { signal }) };
    },
};

const local = (file, path = file.webkitRelativePath || file.name) => ({ path, size: file.size, blob: async () => file, bytes: async () => new Uint8Array(await file.arrayBuffer()) });
export const fromPicker = (list) => [...list].map((file) => local(file));

// Everything in a drop, folders included. Has to start inside the drop event,
// since the browser empties it afterwards.
export async function fromDrop(transfer) {
    const roots = [...transfer.items].filter((item) => item.kind === 'file').map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    if (!roots.length) return fromPicker(transfer.files);
    const found = [];
    const walk = async (entry) => {
        if (found.length >= 5000) return;
        if (entry.isFile) {
            const file = await new Promise((resolve, reject) => { entry.file(resolve, reject); });
            found.push(local(file, entry.fullPath.replace(/^\//, '')));
            return;
        }
        const reader = entry.createReader();
        // A folder's contents come some at a time, until there are none.
        for (;;) {
            const some = await new Promise((resolve, reject) => { reader.readEntries(resolve, reject); });
            if (!some.length) return;
            for (const one of some) await walk(one);
        }
    };
    for (const root of roots) await walk(root);
    return found;
}
