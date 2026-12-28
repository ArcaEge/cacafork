import { button, el } from './dom.js';

// Saving bodies as a file: what is selected, or everything shown, as it is at the
// timeline's marker. unc writes the files (`design.export`).
export const FORMATS = [
    ['step', 'STEP', 'Solids that nearly every CAD program opens'],
    ['iges', 'IGES', 'Surfaces, for older CAD programs'],
    ['x_b', 'Parasolid', 'Solids, for SolidWorks, NX, Solid Edge and Onshape'],
    ['sldprt', 'SolidWorks', 'One part with every body, and no feature history'],
    ['f3d', 'Fusion', 'Bodies with no timeline'],
    ['fcstd', 'FreeCAD', 'Bodies with no feature history'],
    ['3dm', 'Rhino', 'Solids and surfaces'],
    ['solidcraft', 'SolidCraft', 'Bodies with no history'],
    ['usdz', 'OpenUSD', 'For 3D scenes and AR'],
    ['3mf', '3MF', 'Meshes with names and colours, for 3D printing'],
    ['stl', 'STL', 'One plain mesh, for 3D printing'],
];

export const bodyCount = (count) => (count === 1 ? '1 body' : `${count} bodies`);

// Saves a blob as a file, its name made safe.
export function saveFile(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_');
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

// Which bodies an export takes. `picked` are { body, component } for a body
// and { components } (a set of places in the design's list) for a component
// with all inside it. `finished` are the design's { component, body, shown,
// rolled }, rolled when the marker is before it looked like that, and `earlier`
// what is drawn in those bodies' place. Gives { component, body } each.
export function toExport(picked, finished, earlier) {
    const now = [...earlier, ...finished.filter(({ rolled }) => !rolled)];
    if (!picked.length) return now.filter(({ shown }) => shown);
    const taken = new Set();
    for (const one of picked) {
        if (one.components) {
            // A component's shown ones, or all of a hidden one's.
            const inside = now.filter(({ component }) => one.components.has(component));
            const shown = inside.filter((body) => body.shown);
            for (const body of shown.length ? shown : inside) taken.add(body);
            continue;
        }
        const own = now.find(({ body }) => body === one.body);
        if (own) { taken.add(own); continue; }
        // A finished body as it was at the marker: the one unc says becomes
        // it, or else the one of its name.
        for (const was of earlier) {
            if (was.component === one.component && (was.body.of ? was.body.of === one.body : was.body.name === one.body.name)) taken.add(was);
        }
    }
    return now.filter((body) => taken.has(body));
}

// The export's own words and doings. `bodies()` gives what toExport does, and
// `step()` the marker's step, or null at the end. The note goes in `stage`.
export function exporter({ design, bodies, step, stage, escapes, signal }) {
    const note = el('div', 'cad-export-note');
    note.hidden = true;
    const words = el('span');
    words.setAttribute('role', 'status');
    const close = button('cad-dialog-close', '&times;', 'Close');
    note.append(words, close);
    stage.append(note);
    let running = null;
    let later = null;
    const hide = () => {
        clearTimeout(later);
        running?.abort();
        running = null;
        note.hidden = true;
    };
    const say = (text, seconds = 0) => {
        clearTimeout(later);
        words.textContent = text;
        note.hidden = false;
        if (seconds) later = setTimeout(hide, seconds * 1000);
    };
    close.addEventListener('click', hide);
    signal.addEventListener('abort', hide);
    escapes.push(() => {
        if (note.hidden) return false;
        hide();
        return true;
    });

    const whole = design.name || design.rootName || 'design';
    const nameOf = (list) => {
        const components = new Set(list.map(({ component }) => component));
        const one = list.length === 1 ? list[0].body.name : components.size === 1 ? design.components[list[0].component].name : null;
        return one || whole;
    };

    async function save(format) {
        const list = bodies();
        if (!list.length) { say(step() === null ? 'There is nothing shown to export.' : 'What is selected isn\'t there yet at this step.', 8); return; }
        hide();
        const mine = new AbortController();
        running = mine;
        const [, label] = FORMATS.find(([id]) => id === format);
        const total = list.length;
        const title = nameOf(list);
        const at = step();
        say(`Making the ${label} file…`);
        close.title = 'Stop';
        try {
            const parts = new Map();
            for (const { component, body } of list) {
                if (!parts.has(component)) parts.set(component, { name: design.components[component]?.name || whole, bodies: [] });
                parts.get(component).bodies.push(body);
            }
            const { blob, extension, flat, refused = [] } = await design.export([...parts.values()], format, {
                name: title,
                signal: mine.signal,
                onProgress: ({ done }) => { if (running === mine) words.textContent = `Making the ${label} file… ${Math.min(done + 1, total)} of ${total}`; },
            });
            if (running !== mine) return;
            running = null;
            saveFile(blob, `${title}${at === null ? '' : ` (step ${at})`}.${extension}`);
            const saved = `Saved ${bodyCount(total)} as ${label}.`;
            const some = (list, why) => (list.length ? [`${list.length === total ? (total === 1 ? 'It has' : 'They have') : `${list.length} of them ${list.length === 1 ? 'has' : 'have'}`} flat faces only, as ${why(list.length === 1 ? 'it' : 'them')}.`] : []);
            const notes = [
                ...some(flat.filter((body) => !refused.includes(body)), (those) => `this file gives just a mesh of ${those}`),
                ...some(refused, (those) => `${label} can't hold the exact shape of ${those}`),
            ];
            say([saved, ...notes].join(' '), notes.length ? 15 : 5);
        } catch (error) {
            if (running !== mine) return;
            running = null;
            say(`Couldn't export: ${error.message}.`, 15);
        } finally {
            close.title = 'Close';
        }
    }
    return { save, count: () => bodies().length };
}
