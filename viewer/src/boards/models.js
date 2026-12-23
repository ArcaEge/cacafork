import * as THREE from 'three';
import { libraryModel } from './files.js';

// The 3D models of a board's parts: where each is, and what it is made of. The page
// says how to open one (see `partModels` in docs/using-the-viewer.md), since this
// fetches nothing itself.

const EMBEDDED = 'kicad-embed://';
const CM = 10;
// KiCad's VRML models are in tenths of an inch.
const VRML = 2.54;

// Compressed ones are gzip, whatever they are called.
async function unpacked(bytes) {
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const plainName = (name) => name.replace(/\.stpz$|\.(step|stp)\.gz$/i, '.step').replace(/\.wrz$/i, '.wrl');

// Gives `read(path, signal)`: { name, bytes, library } for a path a board names, or
// null when there is no such file. `find` is modelFinder's (files.js), `files` are the
// ones kept in the board, and `library(model, signal)` is the page's way to KiCad's own.
export function modelReader({ find = () => null, files = [], library = null }) {
    return async (path, signal) => {
        const name = path.split(/[\\/]/).pop();
        if (path.startsWith(EMBEDDED)) {
            const kept = files.find((file) => file.name === path.slice(EMBEDDED.length));
            return kept ? { name: plainName(name), bytes: await unpacked(kept.data) } : null;
        }
        const entry = find(path);
        if (entry) return { name: plainName(entry.name), bytes: await unpacked(new Uint8Array(await entry.bytes())), open: (options) => entry.open(options) };
        const own = library && libraryModel(path);
        const bytes = own && await library(own, signal);
        return bytes ? { name: own.name.split('/').pop(), bytes, library: true } : null;
    };
}

// ---- what a model is made of ----

// Corners put together by how see-through they are, as one shape each: a part is
// then a drawing or two, however many bodies its model has.
function gathered(pieces) {
    const groups = new Map();
    for (const piece of pieces) {
        const opacity = Math.round((piece.opacity ?? 1) * 100) / 100;
        if (!groups.has(opacity)) groups.set(opacity, []);
        groups.get(opacity).push(piece);
    }
    return [...groups].map(([opacity, group]) => {
        const count = group.reduce((sum, { position }) => sum + position.length, 0);
        const all = { position: new Float32Array(count), normal: new Float32Array(count), color: new Float32Array(count) };
        let at = 0;
        for (const piece of group) {
            for (const name of ['position', 'normal', 'color']) all[name].set(piece[name], at);
            at += piece.position.length;
        }
        const geometry = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'color']) geometry.setAttribute(name, new THREE.BufferAttribute(all[name], 3));
        geometry.computeBoundingSphere();
        return { geometry, opacity };
    });
}

const GREY = [0.63, 0.63, 0.63];

function fromDesign(design) {
    const colour = new THREE.Color();
    const linear = (rgb) => colour.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace).toArray();
    return design.components.flatMap(({ bodies }) => bodies).filter((body) => !body.hidden).flatMap((body) => {
        const { triangles, normals, colors } = body;
        if (!triangles?.length) return [];
        const color = new Float32Array(triangles.length);
        if (colors) {
            for (let k = 0; k < color.length; k += 3) color.set(linear(colors.subarray(k, k + 3)), k);
        } else {
            const one = linear(body.color ?? GREY);
            for (let k = 0; k < color.length; k += 3) color.set(one, k);
        }
        let normal = normals;
        if (!normal?.some((value) => value !== 0)) {
            const flat = new THREE.BufferGeometry();
            flat.setAttribute('position', new THREE.BufferAttribute(triangles, 3));
            flat.computeVertexNormals();
            normal = flat.attributes.normal.array;
        }
        return [{ position: triangles.map((value) => value * CM), normal, color, opacity: body.opacity }];
    });
}

async function fromVrml(bytes) {
    const { VRMLLoader } = await import('three/addons/loaders/VRMLLoader.js');
    const scene = new VRMLLoader().parse(new TextDecoder().decode(bytes), '');
    scene.updateMatrixWorld(true);
    const pieces = [];
    scene.traverse((mesh) => {
        if (!mesh.isMesh || !mesh.geometry.attributes.position?.count) return;
        const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        geometry.applyMatrix4(mesh.matrixWorld).scale(VRML, VRML, VRML);
        if (!geometry.attributes.normal) geometry.computeVertexNormals();
        const { position, normal, color } = geometry.attributes;
        const one = mesh.material.color?.toArray() ?? GREY;
        pieces.push({
            position: position.array,
            normal: normal.array,
            color: color && mesh.material.vertexColors ? color.array : Float32Array.from(position.array, (value, k) => one[k % 3]),
            opacity: mesh.material.transparent ? mesh.material.opacity : 1,
        });
    });
    return pieces;
}

// A model's shapes, in millimetres: { geometry, opacity } each. `open(bytes, name)`
// gives what unc does. Without it, only what came with the board can be opened.
export async function modelShapes({ name, bytes, open: own }, open, signal) {
    const opened = () => {
        if (!open && !own) throw new Error('this page has no way to open it');
        return open ? open(bytes, name, { signal }) : own({ signal });
    };
    const pieces = /\.wrl$/i.test(name) ? await fromVrml(bytes) : fromDesign(await opened());
    if (!pieces.length) throw new Error('there is nothing drawn in it');
    return gathered(pieces);
}

// ---- where it goes ----

const turn = (axis, degrees) => new THREE.Matrix4()[`makeRotation${axis}`]((degrees * Math.PI) / 180);

// From a model's own millimetres to a scene whose board has its middle at `middle` and
// its faces `half` a thickness from 0, as KiCad's 3D viewer has it.
export function modelMatrix(part, model, middle, half) {
    const matrix = new THREE.Matrix4().makeTranslation(part.x - middle.x, middle.y - part.y, part.side === 'bottom' ? -half : half);
    matrix.multiply(turn('Z', part.rotation));
    if (part.side === 'bottom') matrix.multiply(turn('Y', 180)).multiply(turn('Z', 180));
    matrix.multiply(new THREE.Matrix4().makeTranslation(...model.offset));
    matrix.multiply(turn('Z', -model.rotate[2])).multiply(turn('Y', -model.rotate[1])).multiply(turn('X', -model.rotate[0]));
    return matrix.multiply(new THREE.Matrix4().makeScale(...model.scale));
}

// Which models a board needs, each once with every place it goes, those that stand in
// for the most parts first.
export function modelPlaces(board) {
    const places = new Map();
    board.parts.forEach((part, index) => {
        for (const model of part.models ?? []) {
            if (!places.has(model.path)) places.set(model.path, []);
            places.get(model.path).push({ part: index, model });
        }
    });
    return [...places].sort(([, a], [, b]) => b.length - a.length).map(([path, all]) => ({ path, places: all }));
}
