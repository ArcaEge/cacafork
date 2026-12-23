import { boardFiles, boardOf, isBoardFile, modelFinder } from './boards/files.js';
import { el, showText } from './dom.js';
import { filesSidebar } from './files-sidebar.js';
import { iconSet } from './icons.js';
import { kritaPicture } from './krita.js';
import { player } from './media.js';
import { kindOf } from './programs.js';
import { looksLikeText, textOf } from './sniff.js';
import { mount } from './viewer.js';

// Files that come together, such as an archive's: a list of them by folder,
// and a preview of the picked one. An entry is one of unc's collection
// entries: { path, name, size, encrypted, format, bytes(), open(options) }. Its
// size can be null, where the page doesn't know it yet. One that is a file on
// the computer can have blob() too, which gives it without reading it all.

// Text is shown as it is, up to this much; past it, the start of it.
const TEXT_LIMIT = 512 * 1024;
// A page that lays out tables gets up to this much of one, since it need only
// draw the rows in view.
const TABLE_LIMIT = 200 * 1024 * 1024;
// A file with an ending that isn't known is unpacked to see if it is text, when
// it is no bigger than this.
const UNKNOWN_LIMIT = 64 * 1024 * 1024;
const UNKNOWN = { label: null, text: true, unknown: true };
// With more files than this, a closed folder's are only put in the page when it
// is opened.
const MANY = 2000;
const linesOf = (text) => {
    const lines = text.replace(/\n$/, '').split('\n').length;
    return `${lines} line${lines === 1 ? '' : 's'}`;
};
const howShown = (entry) => kindOf(entry.name) || (entry.size <= UNKNOWN_LIMIT ? UNKNOWN : null);

const blobOf = async (entry) => (entry.blob ? entry.blob() : new Blob([await entry.bytes()]));

export function sizeText(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / 1048576).toFixed(1)} MB`;
}

// Previews one entry in `host`: a design in the viewer, a text file as text, a
// picture as a picture, and sound and video in a player, under a line with its name and a download
// button. `options` go to the viewer, but for `renderText(entry, text)`, which
// gives an element to show a text file in, { element, summary } to say more of it
// than how many lines it has, or null to show it as it is. A file of no kind
// known here is shown if it turns out to be text. Returns { destroy() }, or null
// when this kind of file has no preview. `entries` are the files it came with: a
// circuit board can take several, such as one for each layer.
export function previewEntry(host, entry, options = {}, entries = [entry]) {
    const kind = howShown(entry);
    if (!kind) return null;
    const icons = iconSet(options.icons);
    host.classList.add('cad-root');
    const box = el('div', 'cad-file');
    const head = el('div', 'cad-file-head');
    const note = el('span', 'cad-file-summary');
    const say = (text) => { showText(note, text); options.onSummary?.(text); };
    head.append(el('span', 'cad-file-name', entry.path), note, saveButton(entry, icons));
    box.append(head);
    host.replaceChildren(box);
    let gone = false;
    let url = null;
    let viewer = null;
    let stop = null;
    const handle = {
        destroy() {
            if (gone) return;
            gone = true;
            viewer?.destroy();
            stop?.();
            if (url) URL.revokeObjectURL(url);
            box.remove();
        },
    };

    if (kind.app) {
        const stage = el('div', 'cad-file-stage');
        box.append(stage);
        viewer = mount(stage, { app: kind.app, open: (asked) => entry.open(asked), ...options, onSummary: say });
        return handle;
    }

    if (kind.cannot) {
        box.append(el('p', 'cad-files-status', kind.cannot));
        return handle;
    }

    say(options.starting || 'Unpacking…');
    const failed = (error) => { if (!gone) say(`Couldn't read this file: ${error.message}.`); };
    // The board viewer is only loaded for a board.
    const showBoard = async (own) => {
        const { mountBoard } = await import('./boards/index.js');
        if (gone) return;
        const stage = el('div', 'cad-file-stage');
        box.append(stage);
        const read = (other) => (other === entry && own ? own : other.bytes());
        viewer = mountBoard(stage, { ...options, what: kind.board, view: kind.view, load: () => boardFiles(entry, entries, kind, read), models: { ...options.partModels, find: modelFinder(entry, entries) }, onSummary: say });
    };
    if (kind.board && !kind.text) {
        showBoard().catch(failed);
        return handle;
    }
    if (kind.text) {
        const body = el('pre', 'cad-file-text');
        // The page's own way to show some text, if it has one for this file.
        const laidOut = async (text) => {
            const shown = await Promise.resolve(options.renderText?.(entry, text)).catch(() => null);
            return shown && !shown.element ? { element: shown } : shown;
        };
        entry.bytes().then(async (bytes) => {
            if (gone) return;
            if (kind.board && isBoardFile(kind, bytes)) { await showBoard(bytes); return; }
            box.append(body);
            // A long table would take a while to show as text first.
            if (kind.table && options.renderText && bytes.length <= TABLE_LIMIT) {
                const text = textOf(bytes);
                const table = await laidOut(text);
                if (gone) return;
                if (table) {
                    body.replaceWith(table.element);
                    say(table.summary || linesOf(text));
                    return;
                }
            }
            const cut = bytes.length > TEXT_LIMIT;
            const start = cut ? bytes.subarray(0, TEXT_LIMIT) : bytes;
            if ((kind.unknown || kind.board) && !looksLikeText(start, cut)) {
                body.remove();
                box.append(el('p', 'cad-files-status', "This isn't text or a design, so there's nothing to show."));
                say('');
                return;
            }
            body.textContent = textOf(start, cut);
            say(cut ? `the first ${sizeText(TEXT_LIMIT)} of ${sizeText(bytes.length)}` : linesOf(body.textContent));
            // It is there as it is until it is laid out, and if that goes wrong.
            const shown = cut || kind.table ? null : await laidOut(body.textContent);
            if (!shown || gone) return;
            body.replaceWith(shown.element);
            if (shown.summary) say(shown.summary);
        }).catch(failed);
        return handle;
    }

    if (kind.media) {
        const body = el('div', kind.media.startsWith('video/') ? 'cad-file-media' : 'cad-file-media is-sound');
        box.append(body);
        blobOf(entry).then((blob) => { if (!gone) stop = player(body, blob, { kind, name: entry.name, say }); }).catch(failed);
        return handle;
    }

    const body = el('div', 'cad-file-image');
    box.append(body);
    // An SVG can carry scripts. In an <img> they don't run, but a blob: address
    // is this site's own, so opening the picture in a tab would run them here; a
    // data: address can't be opened as a page.
    const vector = kind.picture === 'image/svg+xml';
    body.classList.toggle('is-vector', vector);
    // What is see-through in these shows as squares, as drawing programs have it.
    body.classList.toggle('is-clear', vector || kind.picture === 'krita');
    pictureIn(entry, kind)
        .then(async ({ picture, alt = entry.name, note = '', sized = true }) => {
            if (gone) return;
            const image = el('img');
            if (vector) {
                const data = await dataAddress(picture);
                if (gone) return;
                image.src = data;
            } else {
                url = URL.createObjectURL(picture);
                image.src = url;
            }
            image.alt = alt;
            image.addEventListener('load', () => {
                const [wide, high] = [image.naturalWidth, image.naturalHeight];
                if (vector && wide && high) image.style.setProperty('--ratio', wide / high);
                if (!gone && sized) say([wide && high && `${wide} × ${high}`, note].filter(Boolean).join(' · '));
            }, { once: true });
            image.addEventListener('error', () => { if (!gone) say("Couldn't show this picture."); }, { once: true });
            body.append(image);
            say(note);
        })
        .catch(failed);
    return handle;
}

// The picture to show for an entry: { picture (a Blob), alt, note, sized }. The
// note goes in the line about it, with the picture's size if `sized`.
async function pictureIn(entry, { picture: from }) {
    if (from === 'saved') {
        const { picture } = await entry.open();
        if (!picture) throw new Error('it has no saved picture');
        return { picture, alt: `The picture SolidWorks saved with ${entry.name}`, note: "the drawing's saved picture", sized: false };
    }
    if (from === 'krita') {
        const { picture, small } = await kritaPicture(await entry.bytes());
        return { picture, note: small ? 'only a small preview was saved in this file' : '' };
    }
    const bytes = await entry.bytes();
    // An SVG that doesn't say its size has none to show.
    const sized = from !== 'image/svg+xml' || /<svg\b[^>]*\swidth\s*=/i.test(textOf(bytes.subarray(0, 65536), true));
    return { picture: new Blob([bytes], { type: from }), sized };
}

const dataAddress = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

// Saves the file being previewed, unpacked from its archive, so it can be
// opened in its own program.
function saveButton(entry, icons) {
    const save = el('button', 'cad-file-save');
    save.type = 'button';
    save.innerHTML = icons.files.download;
    const label = `Download ${entry.name}`;
    save.title = label;
    save.setAttribute('aria-label', label);
    save.addEventListener('click', async () => {
        save.disabled = true;
        save.title = label;
        try {
            // Saved as plain bytes, so a browser never opens it as a page.
            const url = URL.createObjectURL((await blobOf(entry)).slice(0, undefined, 'application/octet-stream'));
            const link = Object.assign(document.createElement('a'), { href: url, download: entry.name });
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        } catch (error) {
            save.title = `Couldn't unpack ${entry.name}: ${error.message}`;
        } finally {
            save.disabled = false;
        }
    });
    return save;
}

// Folders first, then files, each by name with numbers in order.
const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function foldersOf(entries) {
    const root = { folders: new Map(), files: [] };
    for (const entry of entries) {
        let folder = root;
        for (const part of entry.path.split('/').filter(Boolean).slice(0, -1)) {
            if (!folder.folders.has(part)) folder.folders.set(part, { folders: new Map(), files: [] });
            folder = folder.folders.get(part);
        }
        folder.files.push(entry);
    }
    return root;
}

/** Whether an entry is a kind of file there is a preview for. */
export const canPreview = (entry) => {
    const kind = kindOf(entry.name);
    return Boolean(kind) && !kind.cannot && !entry.encrypted;
};

/** Whether an entry of any other kind is text, found out by unpacking it. */
export async function isText(entry) {
    if (entry.encrypted || !howShown(entry)?.unknown) return false;
    const bytes = await entry.bytes();
    return looksLikeText(bytes.subarray(0, TEXT_LIMIT), bytes.length > TEXT_LIMIT);
}

// What to show first: the suggested design, or the circuit board the files are for
// if there is none. A model kept in the board's own folder is most often the board
// itself or one of its parts, exported, so the board comes before it.
function firstFile(entries, suggested) {
    const board = boardOf(entries);
    if (!board || !suggested) return board ?? suggested;
    const exported = kindOf(suggested.name)?.app && suggested.format?.tier !== 'native';
    return exported && suggested.path.startsWith(board.path.slice(0, -board.name.length)) ? board : suggested;
}

// Lists a collection (what unc.open gives for an archive) in `host` with a
// preview under it, and shows the suggested file straight away. `options` go
// to the viewer, but for `keyFiles: { notes }`, which puts a search box and tabs
// for the key files and all of them over the list, and looks through that many
// Markdown files for links to Onshape. Returns { summary, destroy() }.
export function mountFiles(host, { entries, suggested: best }, options = {}) {
    const suggested = firstFile(entries, best);
    const icons = iconSet(options.icons);
    host.classList.add('cad-root');
    const box = el('div', 'cad-files');
    const pane = el('div', 'cad-files-pane');
    const status = el('p', 'cad-files-status');
    const list = el('ul', 'cad-files-tree');
    list.setAttribute('aria-label', 'Files');
    const preview = el('div', 'cad-files-preview');
    preview.hidden = true;
    pane.append(status, list);
    box.append(pane, preview);
    host.replaceChildren(box);

    let current = null;
    let picked = null;
    let sidebar = null;
    const rows = new Map();
    // How to open each folder, by its path.
    const folders = new Map();
    function show(entry) {
        // Its row can be in a closed folder, or not in the page yet.
        const parts = entry.path.split('/').filter(Boolean).slice(0, -1);
        parts.forEach((part, k) => folders.get(parts.slice(0, k + 1).join('/'))());
        picked?.classList.remove('is-selected');
        picked?.removeAttribute('aria-current');
        picked = rows.get(entry);
        picked.classList.add('is-selected');
        picked.setAttribute('aria-current', 'true');
        sidebar?.select(entry);
        current?.destroy();
        preview.hidden = false;
        current = previewEntry(preview, entry, options, entries);
    }

    function render(folder, into, path) {
        for (const name of [...folder.folders.keys()].sort(byName)) {
            const item = el('li', 'cad-files-node');
            const details = el('details', 'cad-files-folder');
            // Open the first two levels; deeper folders wait for a click.
            details.open = path.length < 2;
            const head = el('summary', 'cad-files-row');
            head.innerHTML = icons.files.folder;
            head.append(el('span', 'cad-files-name', name));
            const children = el('ul', 'cad-files-children');
            details.append(head, children);
            item.append(details);
            into.append(item);
            const here = [...path, name];
            const fill = () => { if (!children.firstChild) render(folder.folders.get(name), children, here); };
            folders.set(here.join('/'), () => { fill(); details.open = true; });
            if (details.open || entries.length <= MANY) fill();
            else details.addEventListener('toggle', fill, { once: true });
        }
        for (const entry of folder.files.sort((a, b) => byName(a.name, b.name))) {
            const item = el('li', 'cad-files-node');
            const can = !entry.encrypted && howShown(entry);
            const row = el(can ? 'button' : 'div', 'cad-files-row cad-files-file');
            const own = kindOf(entry.name);
            row.innerHTML = own?.app || (own?.board && !own.text) ? icons.files.design : icons.files.file;
            row.append(el('span', 'cad-files-name', entry.name));
            if (can) {
                row.type = 'button';
                row.title = can.unknown ? `Open ${entry.name} as text` : `Preview ${entry.name}`;
                if (!can.unknown) row.append(el('span', 'cad-files-tag', can.label || entry.format.label));
                row.addEventListener('click', () => show(entry));
                rows.set(entry, row);
            } else if (entry.encrypted) {
                row.append(el('span', 'cad-files-tag is-muted', 'encrypted'));
            }
            if (entry.size !== null) row.append(el('span', 'cad-files-size', sizeText(entry.size)));
            item.append(row);
            into.append(item);
        }
    }
    render(foldersOf(entries), list, []);
    if (options.keyFiles) {
        const can = (entry) => Boolean(howShown(entry));
        sidebar = filesSidebar(pane, list, { entries, suggested, icons, show, can, sizeText, notes: options.keyFiles.notes ?? 0 });
    }

    const count = entries.filter(canPreview).length;
    status.textContent = !entries.length ? 'The archive is empty.' : count ? '' : 'Nothing in here this preview can show.';
    status.hidden = !status.textContent;
    // The assembly, or the one model, that the files are for.
    if (suggested && !suggested.encrypted && howShown(suggested)) {
        show(suggested);
        // In a long list, down to its row. (Only the list: scrollIntoView would
        // move the page it is on too.)
        const row = (sidebar?.row ?? rows.get(suggested)).getBoundingClientRect();
        const space = pane.getBoundingClientRect();
        if (row.bottom > space.bottom) pane.scrollTop += row.top - space.top - space.height / 3;
    }

    const total = entries.reduce((sum, entry) => sum + entry.size, 0);
    return {
        summary: [
            `${entries.length} file${entries.length === 1 ? '' : 's'}`,
            (total || !entries.some((entry) => entry.size === null)) && sizeText(total),
            count ? `${count} to preview` : 'nothing to preview',
        ].filter(Boolean).join(' · '),
        destroy() {
            current?.destroy();
            sidebar?.destroy();
            box.remove();
        },
    };
}
