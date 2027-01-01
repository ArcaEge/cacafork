import * as THREE from 'three';
import { measure } from '@arcaege/unc';
import { vector } from './text.js';
import { FINISH } from './light.js';
import { raycastBlocks } from './picking.js';
import { SOLID } from './shade.js';

// What unc gives, as three.js objects.

// A body mesh's volume and centroid in its own coordinates, and whether it is
// closed, worked out once, however many copies of the body there are.
const masses = new WeakMap();
export function massOf(geometry) {
    const { position } = geometry.attributes;
    if (!masses.has(position)) masses.set(position, measure.massOf(position.array));
    return masses.get(position);
}

// The centre of mass of the shown bodies in `object`, in world space, or the
// centre of their bounding box if any of them isn't closed.
export function centreOfMass(object) {
    const box = new THREE.Box3();
    const sum = new THREE.Vector3();
    let volume = 0;
    let closed = true;
    object.updateMatrixWorld(true);
    object.traverseVisible((mesh) => {
        if (!mesh.isMesh || !mesh.userData.body) return;
        box.expandByObject(mesh);
        const mass = massOf(mesh.geometry);
        if (!mass.closed) { closed = false; return; }
        sum.addScaledVector(vector(mass.centroid).applyMatrix4(mesh.matrixWorld), mass.volume);
        volume += mass.volume;
    });
    if (box.isEmpty()) box.setFromObject(object);
    return closed && volume > 0 ? sum.divideScalar(volume) : box.getCenter(new THREE.Vector3());
}

// Has see-through bodies drawn in one order from wherever they are seen, the
// largest first, so that what is small shows through what it is in or on.
// three.js goes by how far off their middles are, and where two swap places as the
// view turns, all of the one is suddenly over the other.
export function drawInOrder(meshes, on) {
    const sizes = new Map(on ? meshes.map((mesh) => {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        return [mesh, mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis()];
    }) : []);
    // (After the grid, which is at -1, and before their edges, at 0.)
    const sorted = on ? [...meshes].sort((a, b) => sizes.get(b) - sizes.get(a)) : meshes;
    sorted.forEach((mesh, k) => { mesh.renderOrder = on ? (k + 1) / (sorted.length + 1) - 1 : 0; });
}

// A body's corners, normals and edges, as attributes.
function shapeOf(body) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(body.triangles, 3));
    const hasNormals = body.normals && body.normals.some((value) => value !== 0);
    if (hasNormals) geometry.setAttribute('normal', new THREE.BufferAttribute(body.normals, 3));
    else geometry.computeVertexNormals();
    const { position, normal } = geometry.attributes;
    return { position, normal, edges: body.edges ? new THREE.BufferAttribute(body.edges, 3) : null };
}
// Copies of a body share its attributes, so a screw that is in a design a
// hundred times is in memory, and on the graphics card, once.
const shared = new WeakMap();
function sharedShape(body) {
    if (!shared.has(body)) shared.set(body, shapeOf(body));
    return shared.get(body);
}

// Lets go of what an object takes on the graphics card, but for what others
// share: three.js would go on drawing them from buffers that are gone.
function letGoOfShape(part) {
    if (part.userData.shares) for (const name of ['position', 'normal', 'color']) part.geometry.deleteAttribute(name);
    part.geometry?.dispose();
}
export function letGo(object) {
    object.traverse((part) => {
        letGoOfShape(part);
        part.material?.dispose();
    });
}

// One colour for each corner, from sRGB as unc gives it. Copies of a body that
// are painted alike have the same list, and share this too.
const linears = new WeakMap();
function cornerColours(colors) {
    if (!linears.has(colors)) {
        const linear = new Float32Array(colors.length);
        const c = new THREE.Color();
        for (let k = 0; k < linear.length; k += 3) {
            c.setRGB(colors[k], colors[k + 1], colors[k + 2], THREE.SRGBColorSpace);
            linear[k] = c.r; linear[k + 1] = c.g; linear[k + 2] = c.b;
        }
        linears.set(colors, new THREE.BufferAttribute(linear, 3));
    }
    return linears.get(colors);
}

// `paint` is themeOf's: it gives a material one of the theme's colours.
export function bodyObject(body, label, paint) {
    // One that unc says is a copy is drawn as the body it is of, moved.
    const { of = body, matrix = null } = body.copy || {};
    const shape = body.copy ? sharedShape(of) : shapeOf(body);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', shape.position);
    geometry.setAttribute('normal', shape.normal);
    // The appearance colour its program paints it with (sRGB), one per vertex
    // when faces have their own; the theme's otherwise.
    const color = new THREE.Color();
    if (body.color) color.setRGB(...body.color, THREE.SRGBColorSpace);
    if (body.colors) geometry.setAttribute('color', cornerColours(body.colors));
    geometry.userData = {};
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        color: body.colors ? 0xffffff : color, vertexColors: Boolean(body.colors),
        ...FINISH, side: THREE.DoubleSide,
        // Pushed back a little so the edges drawn on its faces stay visible.
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        // A see-through appearance (glass, clear plastic), where the file
        // gives one.
        ...(typeof body.opacity === 'number' && body.opacity < 0.99
            ? { transparent: true, opacity: Math.max(0.15, body.opacity), depthWrite: false } : {}),
    }));
    if (!body.color && !body.colors) paint(mesh.material, 'body');
    mesh.raycast = raycastBlocks;
    mesh.userData = { body: true, source: body, faceStarts: body.faceStarts, surfaces: (body.copy ? of.faceSurfaces : body.faceSurfaces) || null, label: `Face of ${label}` };
    if (!mesh.material.transparent) mesh.layers.enable(SOLID);
    group.add(mesh);
    if (shape.edges) {
        const edges = new THREE.BufferGeometry();
        edges.setAttribute('position', shape.edges);
        const line = new THREE.LineSegments(edges, paint(new THREE.LineBasicMaterial(), 'edge'));
        line.userData = { starts: body.edgeStarts, label: `Edge of ${label}` };
        group.add(line);
    }
    // (Not the group's, which is what gets moved.)
    if (matrix) {
        for (const object of group.children) {
            new THREE.Matrix4().fromArray(matrix).decompose(object.position, object.quaternion, object.scale);
            object.userData.shares = true;
        }
    }
    return group;
}

// The body whose corners an object of bodyObject's is drawn from.
export function bodyOf(object) {
    const body = object.children[0]?.userData.source;
    return body?.copy?.of ?? body;
}

// Rounder meshes, by the corners they were made of: a body that a step of the
// timeline leaves as it was has the same ones at each.
const rounder = new WeakMap();

// Draws these objects, which are all of `body` or copies of it, with the mesh
// that `round(body, most)` gives, or as they are where that is null. Gives how
// many triangles there are more.
export function roundObjects(body, objects, round) {
    const key = body.triangles;
    if (!rounder.has(key)) {
        const made = round(body);
        rounder.set(key, made && {
            made, colors: new WeakMap(body.colors ? [[body.colors, made.colors]] : []),
            position: new THREE.BufferAttribute(made.triangles, 3), normal: new THREE.BufferAttribute(made.normals, 3),
            edges: made.edges && new THREE.BufferAttribute(made.edges, 3),
        });
    }
    const found = rounder.get(key);
    if (!found) return 0;
    const { made, colors, position, normal, edges } = found;
    for (const object of objects) {
        const [mesh, line] = object.children;
        const { source } = mesh.userData;
        // Copies share what is on the graphics card, as in bodyObject.
        const own = (attribute) => (source.copy ? attribute : new THREE.BufferAttribute(attribute.array, 3));
        object.children.forEach(letGoOfShape);
        mesh.geometry.setAttribute('position', own(position));
        mesh.geometry.setAttribute('normal', own(normal));
        if (source.colors) {
            // A copy can be painted in its own colours. They are divided as the
            // body is, whatever they are.
            if (!colors.has(source.colors)) colors.set(source.colors, round({ ...body, colors: source.colors }, made.triangles.length / 9).colors);
            mesh.geometry.setAttribute('color', cornerColours(colors.get(source.colors)));
        }
        Object.assign(mesh.userData, { faceStarts: made.faceStarts, found: made.faceSurfaces });
        if (line && edges) {
            line.geometry.setAttribute('position', own(edges));
            line.userData.starts = made.edgeStarts;
        }
        for (const { geometry } of object.children) { geometry.boundingBox = null; geometry.boundingSphere = null; }
    }
    return (made.triangles.length - key.length) / 9;
}

export function sketchObject(sketch, label, paint) {
    if (!sketch.lines) return new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(sketch.lines, 3));
    const line = new THREE.LineSegments(geometry, sketch.color === undefined || sketch.color === null
        ? paint(new THREE.LineBasicMaterial(), 'sketch') : new THREE.LineBasicMaterial({ color: sketch.color }));
    line.userData = { starts: sketch.lineStarts, label: `Curve in ${label}` };
    return line;
}

// A plane known only by where it lies (`origin`, `normal` and `x`, as Onshape
// and FreeCAD give it) as a quad to draw, a little bigger than the design and
// level with its middle.
export function planeQuad(plane, box) {
    const normal = new THREE.Vector3(...plane.normal).normalize();
    const across = new THREE.Vector3(...plane.x);
    across.addScaledVector(normal, -across.dot(normal)).normalize();
    const up = normal.clone().cross(across);
    const origin = new THREE.Vector3(...plane.origin);
    const middle = box.isEmpty() ? origin.clone() : box.getCenter(new THREE.Vector3());
    middle.addScaledVector(normal, origin.clone().sub(middle).dot(normal));
    const half = (box.isEmpty() ? 2 : box.getSize(new THREE.Vector3()).length()) * 0.4;
    const corner = (a, b) => middle.clone().addScaledVector(across, a * half).addScaledVector(up, b * half).toArray();
    const [a, b, c, d] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    return {
        name: plane.name,
        fill: new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]),
        outline: new Float32Array([...a, ...b, ...b, ...c, ...c, ...d, ...d, ...a]),
    };
}

// A construction plane: a see-through quad and its
// outline, which can be measured like an edge.
export function planeObject(plane, paint) {
    const group = new THREE.Group();
    const fill = new THREE.BufferGeometry();
    fill.setAttribute('position', new THREE.BufferAttribute(plane.fill, 3));
    group.add(new THREE.Mesh(fill, paint(new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
    }), 'plane')));
    if (plane.outline) {
        const outline = new THREE.BufferGeometry();
        outline.setAttribute('position', new THREE.BufferAttribute(plane.outline, 3));
        const line = new THREE.LineSegments(outline, paint(new THREE.LineBasicMaterial(), 'plane'));
        line.userData = { starts: new Uint32Array([0]), label: `Edge of ${plane.name || 'a construction plane'}` };
        group.add(line);
    }
    return group;
}
