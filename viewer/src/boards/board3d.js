// From FART (see boards/NOTICES.md).

import * as THREE from 'three';
import { compileItems } from './compile.js';
import { modelMatrix } from './models.js';
import { boardOutline, outlinePath } from './outline.js';

// A 3D board built from the same model as the 2D view: the outline extruded to the board's thickness, both faces
// painted from the copper, mask, silkscreen and drill layers, and each part stood up as a box from its footprint
// until its 3D model takes the box's place.

export const MASKS = [
    { name: 'Green', mask: '#1d5e3a', silk: '#f2f2ee' },
    { name: 'Black', mask: '#18191b', silk: '#f2f2ee' },
    { name: 'Blue', mask: '#1d3f86', silk: '#f2f2ee' },
    { name: 'Red', mask: '#8f1d23', silk: '#f2f2ee' },
    { name: 'Purple', mask: '#4b2672', silk: '#f2f2ee' },
    { name: 'Yellow', mask: '#d2a91c', silk: '#1b1b1b' },
    { name: 'White', mask: '#e8e8e3', silk: '#1b1b1b' },
];

export const FINISHES = [
    { name: 'Gold', detail: 'ENIG', color: '#d8b35a' },
    { name: 'Silver', detail: 'HASL', color: '#cdd0d3' },
    { name: 'Copper', detail: 'bare', color: '#c87a4a' },
];

const LAMINATE = '#c6b07a';
const EDGE = '#b9a46e';
const MAX_PX_PER_MM = 30;

function hex(color) {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Copper under the mask shows through a little lighter, or a little darker on pale masks.
function overCopper(mask) {
    const [r, g, b] = hex(mask);
    const light = (r + g + b) / 3 > 140;
    const mix = (c) => Math.round(light ? c * 0.88 : c + (255 - c) * 0.14);
    return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

// Roughness in green and metalness in blue, as three.js reads its roughness and metalness maps.
function surface(roughness, metalness) {
    return `rgb(0, ${Math.round(roughness * 255)}, ${Math.round(metalness * 255)})`;
}

function canvas(width, height) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
}

function drawCompiled(ctx, layer, hairline) {
    for (const chunk of layer.chunks) {
        ctx.globalCompositeOperation = chunk.clear ? 'destination-out' : 'source-over';
        if (chunk.fill) ctx.fill(chunk.fill);
        for (const { w, path } of chunk.strokes) {
            ctx.lineWidth = w;
            ctx.stroke(path);
        }
        if (chunk.hairlines) {
            ctx.lineWidth = hairline;
            ctx.stroke(chunk.hairlines);
        }
    }
    ctx.globalCompositeOperation = 'source-over';
}

function drawHoles(ctx, holes) {
    ctx.fill(holes.holes);
    for (const { w, path } of holes.slots) {
        ctx.lineWidth = w;
        ctx.stroke(path);
    }
}

// One side of the board as a colour picture and a matching roughness/metalness picture.
function paintSide(board, compiled, outline, side, look, p) {
    const prefix = side === 'top' ? 'F.' : 'B.';
    const layersNamed = (name) => board.layers.flatMap((l, i) => (l.name === `${prefix}${name}` ? [compiled.layers[i]] : []));
    const copper = layersNamed('Cu');
    const masks = layersNamed('Mask').filter((l) => l.count > 0);
    const silk = layersNamed('SilkS');
    const copperIndex = board.layers.findIndex((l) => l.name === `${prefix}Cu`);
    const openings = masks.length
        ? masks
        : [
              compileItems(
                  board.items,
                  board.items.flatMap((item, i) => (item.layer === copperIndex && item.kind === 'pad' ? [i] : [])),
              ),
          ];

    const shape = (draw) => {
        const c = canvas(p.width, p.height);
        const ctx = c.getContext('2d');
        p.place(ctx);
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#fff';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        draw(ctx);
        return c;
    };
    const copperArt = shape((ctx) => copper.forEach((l) => drawCompiled(ctx, l, p.hairline)));
    const openArt = shape((ctx) => openings.forEach((l) => drawCompiled(ctx, l, p.hairline)));
    const silkArt = shape((ctx) => silk.forEach((l) => drawCompiled(ctx, l, p.hairline)));

    const combine = (base, cut, op) => {
        const c = canvas(p.width, p.height);
        const ctx = c.getContext('2d');
        ctx.drawImage(base, 0, 0);
        ctx.globalCompositeOperation = op;
        ctx.drawImage(cut, 0, 0);
        return c;
    };
    const exposed = combine(copperArt, openArt, 'destination-in');
    const bare = combine(openArt, copperArt, 'destination-out');
    const printed = combine(silkArt, openArt, 'destination-out');

    const paint = (colors) => {
        const c = canvas(p.width, p.height);
        const ctx = c.getContext('2d');
        const tint = (art, color) => {
            const t = canvas(p.width, p.height);
            const tc = t.getContext('2d');
            tc.drawImage(art, 0, 0);
            tc.globalCompositeOperation = 'source-in';
            tc.fillStyle = color;
            tc.fillRect(0, 0, t.width, t.height);
            ctx.drawImage(t, 0, 0);
        };
        p.place(ctx);
        ctx.fillStyle = colors.base;
        ctx.fill(outline, 'evenodd');
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        tint(copperArt, colors.under);
        tint(exposed, colors.finish);
        tint(bare, colors.bare);
        tint(printed, colors.silk);
        p.place(ctx);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000';
        ctx.strokeStyle = '#000';
        ctx.lineCap = 'round';
        drawHoles(ctx, compiled.holes);
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fill(outline, 'evenodd');
        ctx.globalCompositeOperation = 'source-over';
        return c;
    };

    return {
        color: paint({
            base: look.mask,
            under: overCopper(look.mask),
            finish: look.finish,
            bare: LAMINATE,
            silk: look.silk,
        }),
        surface: paint({
            base: surface(0.62, 0),
            under: surface(0.55, 0),
            finish: surface(0.32, 1),
            bare: surface(0.85, 0),
            silk: surface(0.9, 0),
        }),
    };
}

const SKIPPED = /^(TP|H|MH|FID|LOGO|G\d|REF\*|#|NT|JP\d*$)/i;

function prefixOf(ref) {
    return /^[A-Za-z]+/.exec(ref)?.[0].toUpperCase() ?? '';
}

// Heights and colours are estimates from the reference prefix and footprint size: formats don't say how tall parts are.
function looks(ref, w, d, throughHole, round) {
    const small = Math.min(w, d);
    const large = Math.max(w, d);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    switch (prefixOf(ref)) {
        case 'R':
            return throughHole ? { h: 2.4, color: '#c9b089' } : { h: clamp(small * 0.45, 0.3, 0.9), color: '#1f1f1f' };
        case 'C':
            if (throughHole && round) return { h: clamp(large * 1.6, 5, 13), color: '#1d2b55' };
            return throughHole ? { h: 5, color: '#d9a43a' } : { h: clamp(small * 0.55, 0.3, 1.6), color: '#b59a6b' };
        case 'L':
        case 'FB':
            return { h: clamp(small * 0.6, 0.5, 5), color: '#3a3a3a' };
        case 'D':
        case 'LED':
            return throughHole && round ? { h: 8.6, color: '#f2efe0' } : { h: clamp(small * 0.5, 0.4, 1.2), color: '#ece9dc' };
        case 'Q':
        case 'U':
        case 'IC':
            return throughHole ? { h: 3.4, color: '#222222' } : { h: clamp(small * 0.18, 0.8, 2.2), color: '#222222' };
        case 'J':
        case 'P':
        case 'CN':
        case 'CON':
        case 'USB':
            return { h: throughHole ? 8.5 : clamp(small * 0.5, 2, 7), color: '#2a2a2a' };
        case 'SW':
        case 'S':
        case 'BTN':
        case 'K':
            return { h: throughHole ? clamp(small * 0.6, 3.5, 12) : clamp(small * 0.5, 1.5, 5), color: '#4a4a4a' };
        case 'Y':
        case 'X':
            return { h: 1, color: '#b8bbbe' };
        case 'BT':
        case 'BAT':
            return { h: 4, color: '#9fa3a6' };
        default:
            return { h: clamp(small * 0.35, 0.6, throughHole ? 10 : 3), color: '#3b3b3b' };
    }
}

export function partBoxes(board) {
    const byPart = new Map();
    board.items.forEach((item, i) => {
        if (item.part === undefined) return;
        const list = byPart.get(item.part);
        if (list) list.push(i);
        else byPart.set(item.part, [i]);
    });
    const throughHole = new Set(board.holes.flatMap((h) => (h.plated && h.part !== undefined ? [h.part] : [])));
    const boxes = [];
    board.parts.forEach((part, index) => {
        // (One whose models are all switched off is meant to show nothing.)
        if (SKIPPED.test(part.ref) || part.models?.length === 0) return;
        const items = byPart.get(index) ?? [];
        const prefix = part.side === 'bottom' ? 'B.' : 'F.';
        const on = (suffix) => items.filter((i) => board.items[i].kind !== 'text' && board.layers[board.items[i].layer].name === `${prefix}${suffix}`);
        const fab = on('Fab');
        const body = [fab, on('CrtYd'), on('SilkS'), items].find((list) => list.length > 0);
        if (!body) return;
        const pts = [];
        for (const i of body) {
            const s = board.items[i].shape;
            if (s.t === 'circle') pts.push(s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r);
            else if (s.t === 'line') pts.push(...s.pts);
            else pts.push(...s.rings[0]);
        }
        if (pts.length < 4) return;
        // A footprint's box is tightest in its own frame; try both senses of its rotation and keep the smaller.
        let best = null;
        for (const sign of [1, -1]) {
            const a = (sign * part.rotation * Math.PI) / 180;
            const cos = Math.cos(a);
            const sin = Math.sin(a);
            const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
            for (let i = 0; i < pts.length; i += 2) {
                const dx = pts[i] - part.x;
                const dy = pts[i + 1] - part.y;
                const x = dx * cos - dy * sin;
                const y = dx * sin + dy * cos;
                b.minX = Math.min(b.minX, x);
                b.maxX = Math.max(b.maxX, x);
                b.minY = Math.min(b.minY, y);
                b.maxY = Math.max(b.maxY, y);
            }
            const area = (b.maxX - b.minX) * (b.maxY - b.minY);
            if (!best || area < best.area - 1e-6) best = { a, b, area };
        }
        if (!best) return;
        const w = best.b.maxX - best.b.minX;
        const d = best.b.maxY - best.b.minY;
        if (w < 0.2 || d < 0.2) return;
        const lx = (best.b.minX + best.b.maxX) / 2;
        const ly = (best.b.minY + best.b.maxY) / 2;
        const cos = Math.cos(-best.a);
        const sin = Math.sin(-best.a);
        const round = Math.abs(w - d) < Math.max(w, d) * 0.08 && body === fab && body.some((i) => board.items[i].shape.t === 'circle');
        const { h, color } = looks(part.ref, w, d, throughHole.has(index), round);
        boxes.push({
            part: index,
            cx: part.x + lx * cos - ly * sin,
            cy: part.y + lx * sin + ly * cos,
            w,
            d,
            h,
            angle: -best.a,
            side: part.side,
            color,
            round,
        });
    });
    return boxes;
}

export function buildBoard(board, compiled, maxTexture, look) {
    const outlines = boardOutline(board);
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const o of outlines)
        for (let i = 0; i < o.outer.length; i += 2) {
            b.minX = Math.min(b.minX, o.outer[i]);
            b.maxX = Math.max(b.maxX, o.outer[i]);
            b.minY = Math.min(b.minY, o.outer[i + 1]);
            b.maxY = Math.max(b.maxY, o.outer[i + 1]);
        }
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const width = Math.max(b.maxX - b.minX, 1e-3);
    const height = Math.max(b.maxY - b.minY, 1e-3);
    const thickness = board.thickness && board.thickness > 0.1 && board.thickness < 10 ? board.thickness : 1.6;

    // Model y points down; the scene's y points up, so the board reads the same from above.
    const toShape = (o) => {
        const pt = (ring, i) => new THREE.Vector2(ring[i] - cx, -(ring[i + 1] - cy));
        const ring = (r) => Array.from({ length: r.length / 2 }, (_, k) => pt(r, k * 2));
        const shape = new THREE.Shape(ring(o.outer));
        for (const hole of o.holes) shape.holes.push(new THREE.Path(ring(hole)));
        return shape;
    };
    const shapes = outlines.map(toShape);
    const disposables = [];
    const group = new THREE.Group();

    const body = new THREE.ExtrudeGeometry(shapes, { depth: thickness, bevelEnabled: false, curveSegments: 1 });
    body.translate(0, 0, -thickness / 2);
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const edge = new THREE.MeshStandardMaterial({ color: EDGE, roughness: 0.85, metalness: 0 });
    const block = new THREE.Mesh(body, [hidden, edge]);
    group.add(block);
    disposables.push(body, hidden, edge);

    const face = new THREE.ShapeGeometry(shapes, 1);
    disposables.push(face);
    const scale = Math.min(MAX_PX_PER_MM, maxTexture / Math.max(width, height));
    const painter = {
        width: Math.max(1, Math.ceil(width * scale)),
        height: Math.max(1, Math.ceil(height * scale)),
        place: (ctx) => ctx.setTransform(scale, 0, 0, scale, -b.minX * scale, -b.minY * scale),
        hairline: 1 / scale,
    };
    const outlineShape = outlinePath(outlines);

    const faces = ['top', 'bottom'].map((side) => {
        const material = new THREE.MeshStandardMaterial({
            roughness: 1,
            metalness: 1,
            alphaTest: 0.5,
            side: side === 'top' ? THREE.FrontSide : THREE.BackSide,
        });
        const mesh = new THREE.Mesh(face, material);
        mesh.position.z = side === 'top' ? thickness / 2 + 0.002 : -thickness / 2 - 0.002;
        group.add(mesh);
        disposables.push(material);
        return { side, material, textures: [] };
    });

    const texture = (source, color) => {
        const t = new THREE.CanvasTexture(source);
        if (color) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        t.repeat.set(1 / width, 1 / height);
        t.offset.set(0.5, 0.5);
        return t;
    };

    const repaint = (next) => {
        for (const f of faces) {
            f.textures.forEach((t) => t.dispose());
            const art = paintSide(board, compiled, outlineShape, f.side, next, painter);
            const color = texture(art.color, true);
            const rough = texture(art.surface, false);
            f.textures = [color, rough];
            f.material.map = color;
            f.material.roughnessMap = rough;
            f.material.metalnessMap = rough;
            f.material.needsUpdate = true;
        }
    };
    repaint(look);

    const parts = new THREE.Group();
    const pickable = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 40).rotateX(Math.PI / 2);
    const outline = new THREE.EdgesGeometry(box);
    const rim = new THREE.EdgesGeometry(cylinder, 30);
    const lines = new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.55 });
    disposables.push(box, cylinder, outline, rim, lines);
    const materials = new Map();
    const boxes = new Map();
    for (const p of partBoxes(board)) {
        let material = materials.get(p.color);
        if (!material) {
            material = new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.55, metalness: 0.05 });
            materials.set(p.color, material);
            disposables.push(material);
        }
        const mesh = new THREE.Mesh(p.round ? cylinder : box, material);
        mesh.scale.set(p.w, p.d, p.h);
        mesh.rotation.z = -p.angle;
        const z = thickness / 2 + p.h / 2 + 0.004;
        mesh.position.set(p.cx - cx, -(p.cy - cy), p.side === 'bottom' ? -z : z);
        mesh.userData.part = p.part;
        mesh.add(new THREE.LineSegments(p.round ? rim : outline, lines));
        parts.add(mesh);
        pickable.push(mesh);
        boxes.set(p.part, mesh);
    }
    group.add(parts);

    const finishes = new Map();
    const finish = (opacity) => {
        if (!finishes.has(opacity)) {
            const clear = opacity < 0.99;
            const material = new THREE.MeshStandardMaterial({
                vertexColors: true,
                roughness: 0.5,
                metalness: 0.1,
                side: THREE.DoubleSide,
                ...(clear && { transparent: true, opacity: Math.max(0.15, opacity), depthWrite: false }),
            });
            finishes.set(opacity, material);
            disposables.push(material);
        }
        return finishes.get(opacity);
    };
    // Draws one model (models.js) wherever it goes, in place of its parts' boxes. The
    // copies share its corners.
    const stand = (shapes, places) => {
        for (const { geometry } of shapes) disposables.push(geometry);
        for (const { part, model } of places) {
            const own = boxes.get(part);
            if (own) {
                parts.remove(own);
                pickable.splice(pickable.indexOf(own), 1);
                boxes.delete(part);
            }
            const matrix = modelMatrix(board.parts[part], model, { x: cx, y: cy }, thickness / 2 + 0.004);
            for (const { geometry, opacity } of shapes) {
                const mesh = new THREE.Mesh(geometry, finish(Math.round(opacity * model.opacity * 100) / 100));
                mesh.matrixAutoUpdate = false;
                mesh.matrix.copy(matrix);
                mesh.userData = { part, model: model.path };
                parts.add(mesh);
                pickable.push(mesh);
            }
        }
    };

    return {
        group,
        bounds: { minX: -width / 2, minY: -height / 2, maxX: width / 2, maxY: height / 2 },
        thickness,
        parts,
        pickable,
        // The board itself, which a part on its far side is behind.
        block,
        boxes,
        stand,
        repaint,
        dispose() {
            for (const f of faces) f.textures.forEach((t) => t.dispose());
            disposables.forEach((d) => d.dispose());
        },
    };
}
