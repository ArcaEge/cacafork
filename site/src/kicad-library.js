import { reach } from './reach.js';

// The 3D models that come with KiCad, which a board only names. They are fetched when
// a board is looked at in 3D, one by one and by name, so that is all KiCad's site is
// told of it. It lets other pages read them.

const FILES = 'https://gitlab.com/api/v4/projects/kicad%2Flibraries%2Fkicad-packages3D/repository/files';
// The library as each KiCad had it last. A file in a release never changes.
const RELEASES = { 6: '6.0.11', 7: '7.0.11', 8: '8.0.9', 9: '9.0.9', 10: '10.0.9' };
const NEWEST = 'master';
export const CREDIT = "KiCad's own models come from its library on gitlab.com (CC BY-SA 4.0).";

export const addressOf = (name, release) => `${FILES}/${encodeURIComponent(name)}/raw?ref=${release}`;

// Kept until the page closes, for the next look at a board.
const kept = new Map();

// `name` is a model's folder and file in the library, and `version` which KiCad's, if
// the board says. Gives its bytes, or null where the library has no such model.
export async function kicadModel({ name, version }, signal) {
    if (kept.has(name)) return kept.get(name);
    for (const release of new Set([RELEASES[version] ?? NEWEST, NEWEST])) {
        const found = await reach(addressOf(name, release), { signal });
        if (found?.response.ok) {
            const bytes = new Uint8Array(await found.response.arrayBuffer());
            kept.set(name, bytes);
            return bytes;
        }
        if (found?.response.status !== 404) return null;
    }
    return null;
}
