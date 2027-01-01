/*
    From FART, with caca's changes: reads KiCad boards and schematics into the shared PCB model by
    letting KiCanvas's painters draw into a renderer that records shapes.
*/

import { Color } from "./base/color";
import { Angle, Matrix3, Vec2 } from "./base/math";
import { Arc, Circle, Polygon, Polyline } from "./graphics/shapes";
import { RenderLayer, Renderer } from "./graphics/renderer";
import { KicadPCB, KicadSch } from "./kicad";
import * as board_items from "./kicad/board";
import * as schematic_items from "./kicad/schematic";
import { DrawingSheet } from "./kicad/drawing-sheet";
import { Project } from "./kicanvas/project";
import type { IFileSystem } from "./kicanvas/services/vfs";
import theme from "./kicanvas/themes/kicad-default";
import { StrokeFont, TextAttributes } from "./kicad/text";
import { BoardPainter } from "./viewers/board/painter";
import {
    copper_layers_between,
    LayerSet as BoardLayerSet,
} from "./viewers/board/layers";
import { SchematicPainter } from "./viewers/schematic/painter";
import { LayerSet as SchematicLayerSet } from "./viewers/schematic/layers";
import { DrawingSheetPainter } from "./viewers/drawing-sheet/painter";
import { schematicNets, type SheetNets } from "./nets";
import { unescape_string } from "./kicad/common";
import { boardVersion, KICAD6_BOARD, upgradeBoard } from "./legacy";
import type { ViewLayer } from "./viewers/base/view-layers";
import type { ViewLayerSet } from "./viewers/base/view-layers";
import type { BaseTheme } from "./kicad";
import type { EmbeddedFile } from "./kicad/common";
import type {
    Board,
    BoardLayer,
    Bounds,
    Design,
    Hole,
    Item,
    ItemKind,
    LayerKind,
    Part,
    PartModel,
    RuleArea,
    SchShape,
    SchSymbol,
    Schematic,
    Shape,
    Sheet,
    SheetLink,
    Side,
    Thing,
} from "../model";

type Recorded = { shape: Shape; color: Color; fill: boolean };

class RecordLayer extends RenderLayer {
    override dispose(): void {}
    override clear(): void {}
    override render(): void {}
}

// Turns every circle, arc, line and polygon KiCanvas draws into model shapes.
class Recorder extends Renderer {
    sink: ((shape: Recorded) => void) | null = null;
    #layer: RecordLayer | null = null;

    constructor() {
        super(null!);
    }

    override set background_color(_color: Color) {}
    override async setup() {}
    override async dispose() {}
    override update_canvas_size(): void {}
    override clear_canvas(): void {}
    override start_layer(name: string): void {
        this.#layer = new RecordLayer(this, name);
    }
    override end_layer(): RenderLayer {
        return this.#layer!;
    }
    override get layers(): Iterable<RenderLayer> {
        return [];
    }
    override remove_layer(): void {}

    override circle(
        circle_or_center: Circle | Vec2,
        radius?: number,
        color?: Color,
    ): void {
        const c = super.prep_circle(circle_or_center, radius, color);
        this.sink?.({
            shape: {
                t: "circle",
                x: c.center.x,
                y: c.center.y,
                r: c.radius,
                w: 0,
            },
            color: c.color || Color.transparent_black,
            fill: true,
        });
    }

    override arc(
        arc_or_center: Arc | Vec2,
        radius?: number,
        start_angle?: Angle,
        end_angle?: Angle,
        width?: number,
        color?: Color,
    ): void {
        super.prep_arc(
            arc_or_center,
            radius,
            start_angle,
            end_angle,
            width,
            color,
        );
    }

    override line(
        line_or_points: Polyline | Vec2[],
        width?: number,
        color?: Color,
    ): void {
        const l = super.prep_line(line_or_points, width, color);
        if (l.points.length < 2) return;
        this.sink?.({
            shape: { t: "line", pts: flat(l.points), w: l.width },
            color: l.color || Color.transparent_black,
            fill: false,
        });
    }

    override polygon(polygon_or_points: Polygon | Vec2[], color?: Color): void {
        const p = super.prep_polygon(polygon_or_points, color);
        if (p.points.length < 3) return;
        this.sink?.({
            shape: { t: "poly", rings: [flat(p.points)] },
            color: p.color || Color.transparent_black,
            fill: true,
        });
    }
}

function flat(points: Vec2[]) {
    const out = new Float64Array(points.length * 2);
    for (let i = 0; i < points.length; i++) {
        out[i * 2] = points[i]!.x;
        out[i * 2 + 1] = points[i]!.y;
    }
    return out;
}

function emptyBounds(): Bounds {
    return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function growShape(b: Bounds, shape: Shape) {
    const add = (x: number, y: number, pad: number) => {
        b.minX = Math.min(b.minX, x - pad);
        b.minY = Math.min(b.minY, y - pad);
        b.maxX = Math.max(b.maxX, x + pad);
        b.maxY = Math.max(b.maxY, y + pad);
    };
    if (shape.t === "circle") add(shape.x, shape.y, shape.r + shape.w / 2);
    else if (shape.t === "line")
        for (let i = 0; i < shape.pts.length; i += 2)
            add(shape.pts[i]!, shape.pts[i + 1]!, shape.w / 2);
    else
        for (const ring of shape.rings)
            for (let i = 0; i < ring.length; i += 2)
                add(ring[i]!, ring[i + 1]!, 0);
}

const SKIPPED_LAYER = /NetName$|^:(Anchors|Grid|Overlay|Markers|DrawingSheet)$/;
const HOLE_LAYER = /^:(Pad:Holes|NonPlatedHoles|Via:Holes|.*:BBViaHoles)$/;
const HOLE_WALL_LAYER = /^:(Pad:HoleWalls|Via:HoleWalls|.*:BBViaHoleWalls)$/;

function boardLayer(name: string): BoardLayer | null {
    if (name === ":Pads:Front") return boardLayer("F.Cu");
    if (name === ":Pads:Back") return boardLayer("B.Cu");
    const zone = /^:(.+\.Cu):Zones$/.exec(name);
    if (zone) return boardLayer(zone[1]!);
    if (name.startsWith(":")) return null;
    const side: Side = name.startsWith("F.")
        ? "top"
        : name.startsWith("B.")
          ? "bottom"
          : /^In\d+\.Cu$/.test(name)
            ? "inner"
            : "none";
    let kind: LayerKind = "user";
    if (name.endsWith(".Cu")) kind = "copper";
    else if (name.endsWith(".Mask")) kind = "mask";
    else if (name.endsWith(".Paste")) kind = "paste";
    else if (name.endsWith(".SilkS")) kind = "silk";
    else if (name.endsWith(".Adhes")) kind = "adhesive";
    else if (name.endsWith(".Fab")) kind = "fab";
    else if (name.endsWith(".CrtYd")) kind = "courtyard";
    else if (name === "Edge.Cuts") kind = "edge";
    else if (name === "Margin") kind = "margin";
    return { name, kind, side };
}

// Records which board item is being painted, from the footprint down to the pad.
class TaggingBoardPainter extends BoardPainter {
    stack: unknown[] = [];

    override paint_item(layer: ViewLayer, item: unknown, ...rest: any[]) {
        this.stack.push(item);
        try {
            super.paint_item(layer, item, ...rest);
        } finally {
            this.stack.pop();
        }
    }
}

// The 3D models a footprint shows, in millimetres and degrees, or undefined when it names none. One it
// has switched off is left out, so a footprint can have an empty list.
function footprintModels(fp: board_items.Footprint): PartModel[] | undefined {
    if (!fp.models.length) return undefined;
    const three = (given: { xyz: unknown[] } | undefined, other: number) =>
        [0, 1, 2].map((k) => {
            const value = Number(given?.xyz?.[k] ?? other);
            return Number.isFinite(value) ? value : other;
        }) as [number, number, number];
    return fp.models
        .filter((model) => model.filename && !model.hide)
        .map((model) => ({
            path: model.filename,
            offset: model.offset
                ? three(model.offset, 0)
                : (three(model.at, 0).map((v) => v * 25.4) as [number, number, number]),
            scale: three(model.scale, 1),
            rotate: three(model.rotate, 0),
            opacity: model.opacity ?? 1,
        }));
}

function footprintProps(fp: board_items.Footprint): [string, string][] {
    const props: [string, string][] = [];
    for (const [name, prop] of Object.entries(fp.properties ?? {})) {
        if (
            name === "Reference" ||
            name === "Value" ||
            name.startsWith("ki_") ||
            !prop?.value
        )
            continue;
        if (/^\$\{[^}]+\}$/.test(prop.value.trim())) continue;
        props.push([name, prop.value]);
    }
    if (fp.descr && !props.some(([name]) => name === "Description"))
        props.push(["Description", fp.descr]);
    const attr = fp.attr;
    const type = attr?.smd ? "SMD" : attr?.through_hole ? "Through hole" : "";
    if (type) props.push(["Type", type]);
    if (attr?.exclude_from_bom) props.push(["Excluded from BOM", "yes"]);
    if (attr?.board_only) props.push(["Board only", "yes"]);
    props.push(["Pads", String(fp.pads.length)]);
    return props;
}

// What is locked by the groups it is in, by id.
function lockedByGroup(groups: board_items.Group[]) {
    const byId = new Map(groups.map((group) => [group.unique_id, group]));
    const locked = new Set<string>();
    const lock = (group: board_items.Group) => {
        for (const id of group.members ?? []) {
            if (locked.has(id)) continue;
            locked.add(id);
            const inner = byId.get(id);
            if (inner) lock(inner);
        }
    };
    for (const group of groups) if (group.locked) lock(group);
    return locked;
}

const BARRED = {
    tracks: "tracks",
    vias: "vias",
    pads: "pads",
    copperpour: "copper",
    footprints: "footprints",
} as const;

// The drawing sheet around a board or schematic: the one its project or the file itself names, or KiCad's own where
// it names none, or one that isn't there or can't be read.
export type FrameOf = (
    what: "board" | "schematic",
    embedded: EmbeddedFile[],
) => string | null;

function drawingSheet(
    frame: string | null,
    document: KicadPCB | KicadSch,
    place: DrawingSheet["place"],
) {
    let sheet: DrawingSheet | null = null;
    try {
        if (frame) sheet = new DrawingSheet(frame);
    } catch (e) {
        console.warn("drawing sheet", e);
    }
    sheet ??= DrawingSheet.default();
    sheet.document = document;
    sheet.place = place;
    return sheet;
}

const versionOf = (doc: { generator_version?: string }) =>
    `KiCad ${doc.generator_version ?? ""}`.trim();

// The page a board is drawn on, with its border and title block.
function readPage(
    pcb: KicadPCB,
    frame: string | null,
    gfx: Recorder,
    layers: ViewLayerSet,
    colours: BaseTheme,
): Board["page"] {
    const { width, height } = pcb.paper ?? {};
    if (!width || !height) return undefined;
    const shapes: Shape[] = [];
    const sheet = drawingSheet(frame, pcb, {
        number: "1",
        count: "1",
        path: "",
        version: versionOf(pcb),
    });
    gfx.sink = ({ shape }) => shapes.push(shape);
    // (Without the edge of the paper, which the viewer draws in a colour of its own.)
    new DrawingSheetPainter(gfx, layers, colours).paint({
        *items() {
            yield* sheet.drawings;
        },
    });
    return { width, height, shapes };
}

function readBoard(pcb: KicadPCB, title: string, frame: string | null): Board {
    const gfx = new Recorder();
    const layerSet = new BoardLayerSet(pcb, theme.board);
    const painter = new TaggingBoardPainter(gfx, layerSet, theme.board);

    const layers: BoardLayer[] = [];
    const layerIndex = new Map<string, number>();
    const items: Item[] = [];
    const holes: Hole[] = [];
    const parts: Part[] = [];
    const things: Thing[] = [];
    const rules: RuleArea[] = [];
    const partIndex = new Map<board_items.Footprint, number>();
    const nets: string[] = [];
    const netByName = new Map<string, number>();
    const numbered = new Map<number, string>();
    const bounds = emptyBounds();

    for (const net of pcb.nets)
        if (net.name) numbered.set(net.number, net.name);

    // KiCad 10 writes (net "GND") where older files wrote (net 3 "GND"), so a net can arrive as a number, a name,
    // or a Net whose positional fields were read the wrong way round.
    const netOf = (value: unknown): number | undefined => {
        let name: string | undefined;
        if (typeof value === "number") name = numbered.get(value);
        else if (typeof value === "string") name = value;
        else if (value && typeof value === "object") {
            const net = value as { number?: unknown; name?: unknown };
            name =
                typeof net.name === "string" && net.name
                    ? net.name
                    : typeof net.number === "string"
                      ? net.number
                      : typeof net.number === "number"
                        ? numbered.get(net.number)
                        : undefined;
        }
        if (!name) return undefined;
        name = unescape_string(name);
        let index = netByName.get(name);
        if (index === undefined) {
            index = nets.length;
            nets.push(name);
            netByName.set(name, index);
        }
        return index;
    };

    const byGroup = lockedByGroup(pcb.groups);
    const isLocked = (item: { locked?: boolean; unique_id?: string }) =>
        item.locked === true || byGroup.has(item.unique_id ?? "");

    const thingIndex = new Map<object, number>();
    const thingOf = (item: {
        locked?: boolean;
        unique_id?: string;
        shown_text?: string;
    }) => {
        let index = thingIndex.get(item);
        if (index !== undefined) return index;
        index = things.length;
        const thing: Thing = {};
        if (isLocked(item)) thing.locked = true;
        if (item.shown_text) thing.text = item.shown_text;
        things.push(thing);
        thingIndex.set(item, index);
        return index;
    };

    for (const fp of pcb.footprints) {
        partIndex.set(fp, parts.length);
        const bbox = fp.bbox;
        parts.push({
            ref: fp.reference || "",
            value: fp.value || undefined,
            footprint: fp.library_link || undefined,
            side: fp.layer === "B.Cu" ? "bottom" : "top",
            ...(isLocked(fp) && { locked: true }),
            x: fp.at.position.x,
            y: fp.at.position.y,
            rotation: fp.at.rotation ?? 0,
            props: footprintProps(fp),
            models: footprintModels(fp),
            bbox: bbox
                ? { minX: bbox.x, minY: bbox.y, maxX: bbox.x2, maxY: bbox.y2 }
                : undefined,
        });
    }

    const layerFor = (name: string) => {
        let index = layerIndex.get(name);
        if (index !== undefined) return index;
        const layer = boardLayer(name);
        if (!layer) return -1;
        index = layerIndex.get(layer.name);
        if (index === undefined) {
            index = layers.length;
            layers.push(layer);
            layerIndex.set(layer.name, index);
        }
        layerIndex.set(name, index);
        return index;
    };

    // Physical layers in board order, so copper is listed even when empty.
    for (const l of pcb.layers) layerFor(l.canonical_name);

    // KiCanvas passes over rule areas, as they have no fill. (A footprint's are placed on the board too, not on the
    // footprint.)
    const addRule = (zone: board_items.Zone, part?: number) => {
        const names = (zone.layers ?? [zone.layer]).flatMap((name) => {
            const [side, kind] = [name.split(".")[0], name.slice(name.indexOf("."))];
            if (side === "F&B") return [`F${kind}`, `B${kind}`];
            if (side !== "*") return [name];
            return pcb.layers
                .map((l) => l.canonical_name)
                .filter((one) => name === "*" || one.endsWith(kind));
        });
        const rings = (zone.polygons ?? [])
            .map((polygon) => flat(polygon.polyline))
            .filter((ring) => ring.length >= 6);
        const on = [...new Set(names.map(layerFor))].filter((k) => k >= 0);
        if (!rings.length || !on.length) return;
        const keepout = zone.keepout;
        const rule: RuleArea = {
            layers: on,
            rings,
            hatch: zone.hatch?.style ?? "edge",
            pitch: zone.hatch?.pitch || 0.5,
            bars: (Object.keys(BARRED) as (keyof typeof BARRED)[])
                .filter((key) => keepout[key] === "not_allowed")
                .map((key) => BARRED[key]),
        };
        if (zone.name) rule.name = zone.name;
        if (part !== undefined) rule.part = part;
        if (isLocked(zone)) rule.locked = true;
        rules.push(rule);
    };
    for (const zone of pcb.zones) if (zone.keepout) addRule(zone);
    for (const fp of pcb.footprints)
        for (const zone of fp.zones)
            if (zone.keepout) addRule(zone, partIndex.get(fp));

    const context = () => {
        let part: number | undefined;
        let pad: board_items.Pad | undefined;
        let net: unknown;
        let kind: ItemKind = "graphic";
        // The outermost but for the footprint is what it is a piece of: a pad's own shapes are the pad's.
        let whole: object | undefined;
        for (const item of painter.stack) {
            if (item instanceof board_items.Footprint) {
                part = partIndex.get(item);
                continue;
            }
            whole ??= item as object;
            if (item instanceof board_items.Pad) {
                pad = item;
                kind = "pad";
                net = item.net;
            } else if (
                item instanceof board_items.LineSegment ||
                item instanceof board_items.ArcSegment
            ) {
                kind = "track";
                net = item.net;
            } else if (item instanceof board_items.Zone) {
                kind = item.attr?.teardrop ? "teardrop" : "zone";
                net = item.net_name || item.net;
            } else if (
                item instanceof board_items.GrText ||
                item instanceof board_items.FpText ||
                item instanceof board_items.SymbolProperty
            ) {
                kind = "text";
            } else if (item instanceof board_items.Dimension) {
                kind = "dimension";
            }
        }
        // (A footprint's drawings are picked as the footprint.)
        const own = whole && (part === undefined || kind !== "graphic");
        return {
            part,
            thing: own ? thingOf(whole!) : undefined,
            pad,
            kind,
            net: net === 0 ? undefined : netOf(net),
        };
    };

    let current = "";
    gfx.sink = ({ shape }) => {
        if (SKIPPED_LAYER.test(current) || HOLE_WALL_LAYER.test(current))
            return;
        const ctx = context();
        if (HOLE_LAYER.test(current)) {
            const plated = !current.startsWith(":NonPlated");
            const reach = ctx.pad
                ? Math.max(ctx.pad.size.x, ctx.pad.size.y) / 2
                : 0;
            const hole: Hole =
                shape.t === "circle"
                    ? { x: shape.x, y: shape.y, r: shape.r, plated }
                    : shape.t === "line" && shape.pts.length >= 4
                      ? {
                            x: shape.pts[0]!,
                            y: shape.pts[1]!,
                            x2: shape.pts[shape.pts.length - 2]!,
                            y2: shape.pts[shape.pts.length - 1]!,
                            r: shape.w / 2,
                            plated,
                        }
                      : { x: 0, y: 0, r: 0, plated };
            if (hole.r <= 0) return;
            if (plated && reach > hole.r) hole.reach = reach;
            if (ctx.part !== undefined) hole.part = ctx.part;
            if (ctx.pad) hole.pad = ctx.pad.number;
            if (ctx.net !== undefined) hole.net = ctx.net;
            if (ctx.thing !== undefined) hole.thing = ctx.thing;
            holes.push(hole);
            growShape(bounds, shape);
            return;
        }
        const layer = layerFor(current);
        if (layer < 0) return;
        // An unplated hole is a pad as big as its drill, which leaves no copper.
        if (
            ctx.pad?.type === "np_thru_hole" &&
            layers[layer]!.kind === "copper" &&
            Math.max(ctx.pad.size.x, ctx.pad.size.y) <=
                (ctx.pad.drill?.diameter ?? 0) + 1e-6
        )
            return;
        const item: Item = { layer, kind: ctx.kind, shape };
        if (ctx.kind === "graphic" && layers[layer]!.kind === "copper")
            item.kind = "graphic";
        if (ctx.net !== undefined) item.net = ctx.net;
        if (ctx.part !== undefined) item.part = ctx.part;
        if (ctx.pad) item.pad = ctx.pad.number;
        if (ctx.thing !== undefined) item.thing = ctx.thing;
        items.push(item);
        if (layers[layer]!.kind === "edge" || layers[layer]!.kind === "copper")
            growShape(bounds, shape);
    };

    const copper = pcb.layers
        .map((l) => l.canonical_name)
        .filter((name) => name.endsWith(".Cu"));
    // KiCanvas draws a via as its hole alone, once for each layer.
    const addVia = (via: board_items.Via) => {
        const { x, y } = via.at.position;
        const [from, to] = via.layers ?? [];
        const through = via.type !== "blind" && via.type !== "micro";
        const joined =
            through || !from || !to ? copper : [...copper_layers_between(from, to)];
        const net = via.net === 0 ? undefined : netOf(via.net);
        const tags = {
            thing: thingOf(via),
            ...(net !== undefined && { net }),
        };
        const shape: Shape = { t: "circle", x, y, r: via.size / 2, w: 0 };
        for (const name of joined)
            items.push({ layer: layerFor(name), kind: "via", shape, ...tags });
        holes.push({
            x,
            y,
            r: via.drill / 2,
            reach: via.size / 2,
            plated: true,
            via: true,
            ...tags,
        });
        growShape(bounds, shape);
    };

    for (const item of pcb.items()) {
        if (item instanceof board_items.Via) {
            addVia(item);
            continue;
        }
        const p = painter.painter_for(item);
        if (!p) continue;
        for (const name of p.layers_for(item))
            layerSet.by_name(name)?.items.push(item);
    }
    for (const layer of layerSet.in_display_order()) {
        current = layer.name;
        if (SKIPPED_LAYER.test(current) || HOLE_WALL_LAYER.test(current))
            continue;
        gfx.start_layer(layer.name);
        for (const item of layer.items) painter.paint_item(layer, item);
        gfx.end_layer();
    }

    if (!Number.isFinite(bounds.minX))
        for (const item of items) growShape(bounds, item.shape);

    const origin = pcb.setup?.grid_origin;
    return {
        title,
        page: readPage(pcb, frame, gfx, layerSet, theme.board),
        ...(origin && { grid: { x: origin.x, y: origin.y } }),
        layers,
        items,
        holes,
        parts,
        nets,
        things,
        rules,
        bounds,
        thickness: pcb.general?.thickness,
        embedded: [pcb, ...pcb.footprints].flatMap((one) =>
            one.embedded_files
                .filter((file) => file.type === "model" && file.data)
                .map(({ name, data }) => ({ name, data: data! })),
        ),
        notes: [],
    };
}

const SCHEMATIC_SKIPPED = /^:(Grid|Overlay|Markers|Interactive)/;

class TaggingSchematicPainter extends SchematicPainter {
    stack: unknown[] = [];

    override paint_item(layer: ViewLayer, item: unknown, ...rest: any[]) {
        this.stack.push(item);
        try {
            super.paint_item(layer, item, ...rest);
        } finally {
            this.stack.pop();
        }
    }
}

function visible(layer: ViewLayer) {
    try {
        return layer.visible;
    } catch {
        return true;
    }
}

function role(layerName: string): SchShape["role"] {
    if (/Wire/i.test(layerName)) return "wire";
    if (/Bus/i.test(layerName)) return "bus";
    if (/Junction/i.test(layerName)) return "junction";
    if (/Label/i.test(layerName)) return "label";
    if (/Pin/i.test(layerName)) return "pin";
    if (/Symbol/i.test(layerName)) return "symbol";
    if (/Sheet/i.test(layerName)) return "sheet";
    if (/DrawingSheet/i.test(layerName)) return "frame";
    if (/Note/i.test(layerName)) return "note";
    return "text";
}

function readSheet(
    sch: KicadSch,
    sheetPath: string,
    name: string,
    parent: number,
    frame: string | null,
    place: DrawingSheet["place"],
    nets?: SheetNets,
): { sheet: Sheet; children: { path: string; link: SheetLink }[] } {
    sch.update_hierarchical_data(sheetPath || undefined);
    const gfx = new Recorder();
    // As KiCanvas's own viewer does: a stroke width of 0 means KiCad's default line width.
    gfx.state.stroke_width = schematic_items.DefaultValues.line_width;
    const layerSet = new SchematicLayerSet(theme.schematic);
    const painter = new TaggingSchematicPainter(gfx, layerSet, theme.schematic);
    const shapes: SchShape[] = [];
    const symbols: SchSymbol[] = [];
    const symbolIndex = new Map<unknown, number>();
    const children: { path: string; link: SheetLink }[] = [];
    const sheetBounds = new Map<schematic_items.SchematicSheet, Bounds>();
    const bounds = emptyBounds();

    for (const symbol of sch.symbols.values()) {
        symbolIndex.set(symbol, symbols.length);
        const props: [string, string][] = [];
        for (const [key, prop] of symbol.properties)
            if (prop.text && !prop.hide) props.push([key, prop.text]);
        symbols.push({
            ref: symbol.reference || "",
            value: symbol.value || undefined,
            bbox: emptyBounds(),
            props,
        });
    }

    let current = "";
    gfx.sink = ({ shape, color, fill }) => {
        if (color.is_transparent_black || color.a === 0) return;
        let symbol: number | undefined;
        let sheet: schematic_items.SchematicSheet | undefined;
        let net: number | undefined;
        for (const item of painter.stack) {
            if (item instanceof schematic_items.SchematicSymbol)
                symbol = symbolIndex.get(item);
            else if (item instanceof schematic_items.SchematicSheet)
                sheet = item;
            net = nets?.items.get(item) ?? net;
        }
        const css = color.to_css();
        const out: SchShape =
            fill && shape.t !== "line"
                ? { shape, color: css, fill: css, role: role(current) }
                : { shape, color: css, role: role(current) };
        if (net !== undefined) out.net = net;
        if (symbol !== undefined) {
            out.part = symbol;
            growShape(symbols[symbol]!.bbox, shape);
        }
        if (sheet) {
            let b = sheetBounds.get(sheet);
            if (!b) sheetBounds.set(sheet, (b = emptyBounds()));
            growShape(b, shape);
        }
        shapes.push(out);
        growShape(bounds, shape);
    };

    for (const item of sch.items()) {
        const p = painter.painter_for(item);
        if (!p) continue;
        for (const layerName of p.layers_for(item))
            layerSet.by_name(layerName)?.items.push(item);
    }
    for (const layer of layerSet.in_display_order()) {
        current = layer.name;
        if (SCHEMATIC_SKIPPED.test(current) || !visible(layer)) continue;
        gfx.start_layer(layer.name);
        for (const item of layer.items) painter.paint_item(layer, item);
        gfx.end_layer();
    }

    const border = drawingSheet(frame, sch, place);
    current = ":DrawingSheet";
    const sheetLayer = layerSet.by_name(":DrawingSheet");
    if (sheetLayer) {
        const before = shapes.length;
        new DrawingSheetPainter(gfx, layerSet, theme.schematic).paint(border);
        for (let i = before; i < shapes.length; i++) shapes[i]!.role = "frame";
    }

    const paper =
        sch.paper?.width && sch.paper.height
            ? { width: sch.paper.width, height: sch.paper.height }
            : null;
    if (paper) {
        bounds.minX = Math.min(bounds.minX, 0);
        bounds.minY = Math.min(bounds.minY, 0);
        bounds.maxX = Math.max(bounds.maxX, paper.width);
        bounds.maxY = Math.max(bounds.maxY, paper.height);
    }

    for (const sub of sch.sheets) {
        const at = sub.at?.position;
        const size = sub.size;
        const bbox =
            at && size
                ? {
                      minX: at.x,
                      minY: at.y,
                      maxX: at.x + size.x,
                      maxY: at.y + size.y,
                  }
                : (sheetBounds.get(sub) ?? emptyBounds());
        children.push({
            path: `${sheetPath}/${sub.uuid}`,
            link: {
                bbox,
                sheet: -1,
                name: sub.sheetname ?? sub.sheetfile ?? "Sheet",
            },
        });
    }

    return {
        sheet: {
            name,
            parent,
            path: sheetPath,
            file: sch.filename,
            paper,
            shapes,
            symbols,
            pins: nets?.pins ?? [],
            links: children.map((c) => c.link),
            bounds,
        },
        children,
    };
}

class MemoryFileSystem implements IFileSystem {
    constructor(private files: Map<string, string>) {}
    *list() {
        yield* this.files.keys();
    }
    async setup() {}
    async get(path: string) {
        const text = this.files.get(path);
        if (text === undefined) throw new Error(`Missing ${path}`);
        return new File([text], path);
    }
    async has(path: string) {
        return this.files.has(path);
    }
    async download() {}
}

async function readSchematic(
    project: Project,
    title: string,
    frameOf: FrameOf,
): Promise<Schematic | null> {
    const pages = [...project.pages()].filter((p) => p.type === "schematic");
    if (pages.length === 0) return null;
    const sheets: Sheet[] = [];
    const byPath = new Map<string, number>();
    const pending: { path: string; link: SheetLink; from: number }[] = [];

    const root = project.root_schematic_page ?? pages[0]!;
    const ordered = [root, ...pages.filter((p) => p !== root)];
    const parentOf = new Map<string, number>();

    const docs = ordered.filter((p) => p.document instanceof KicadSch);
    const pageByPath = new Map(docs.map((p) => [p.sheet_path, p]));
    const namesOf = (page: (typeof docs)[number]): string[] => {
        if (
            page === root ||
            page.sheet_path.split("/").filter(Boolean).length <= 1
        )
            return [];
        const up = pageByPath.get(
            page.sheet_path.slice(0, page.sheet_path.lastIndexOf("/")),
        );
        return [
            ...(up && up !== page ? namesOf(up) : []),
            page.name ?? page.filename,
        ];
    };
    let connected: ReturnType<typeof schematicNets> | null = null;
    try {
        connected = schematicNets(
            docs.map((p) => ({
                sch: p.document as KicadSch,
                path: p.sheet_path,
                names: namesOf(p),
            })),
        );
    } catch (e) {
        console.warn("schematic nets", e);
    }

    const frame = frameOf(
        "schematic",
        docs.flatMap((p) => (p.document as KicadSch).embedded_files ?? []),
    );
    for (const page of docs) {
        const doc = page.document as KicadSch;
        const parent = parentOf.get(page.sheet_path) ?? -1;
        const { sheet, children } = readSheet(
            doc,
            page.sheet_path,
            page === root ? "Root" : (page.name ?? page.filename),
            parent,
            frame,
            {
                number: page.page || String(docs.indexOf(page) + 1),
                count: String(docs.length),
                path: `/${namesOf(page).join("/")}`,
                version: versionOf(doc),
            },
            connected?.sheets[docs.indexOf(page)],
        );
        const index = sheets.length;
        sheet.name =
            page === root
                ? doc.filename.replace(/\.kicad_sch$/, "")
                : (page.name ?? page.filename);
        sheets.push(sheet);
        byPath.set(page.sheet_path, index);
        for (const child of children) {
            parentOf.set(child.path, index);
            pending.push({ ...child, from: index });
        }
    }

    for (const { path, link, from } of pending) {
        const target = byPath.get(path);
        if (target !== undefined) {
            link.sheet = target;
            if (sheets[target]!.parent < 0 && target !== from)
                sheets[target]!.parent = from;
        }
    }
    for (const sheet of sheets)
        sheet.links = sheet.links.filter((l) => l.sheet >= 0);

    return { title, sheets, nets: connected?.nets ?? [], notes: [] };
}

export async function extractKiCad(
    sources: { name: string; text: string }[],
    frameOf: FrameOf = () => null,
    variables: Record<string, string> = {},
): Promise<Design> {
    const files = new Map(
        sources.map((s) => {
            const version = s.name.endsWith(".kicad_pcb")
                ? boardVersion(s.text)
                : 0;
            return [
                s.name,
                version > 0 && version < KICAD6_BOARD
                    ? upgradeBoard(s.text)
                    : s.text,
            ];
        }),
    );
    const project = new Project();
    await project.load(new MemoryFileSystem(files));
    project.settings.text_variables = variables;
    const pcb = [...project.boards()][0];
    const title = (pcb?.filename ?? sources[0]?.name ?? "Design").replace(
        /\.kicad_(pcb|sch|pro)$/,
        "",
    );
    return {
        board: pcb ? readBoard(pcb, title, frameOf("board", pcb.embedded_files)) : null,
        schematic: await readSchematic(project, title, frameOf),
    };
}

// Draws text with KiCad's stroke font as model lines, for formats that only give text and a size.
export function strokeText(
    text: string,
    x: number,
    y: number,
    options: {
        size: number;
        thickness?: number;
        angle?: number;
        h?: "left" | "center" | "right";
        v?: "top" | "center" | "bottom";
        mirror?: boolean;
        italic?: boolean;
    },
): Float64Array[] {
    const lines: Float64Array[] = [];
    const attrs = new TextAttributes();
    const scale = 10000;
    attrs.size = new Vec2(options.size * scale, options.size * scale);
    attrs.stroke_width = (options.thickness ?? options.size / 8) * scale;
    attrs.h_align = options.h ?? "left";
    attrs.v_align = options.v ?? "bottom";
    attrs.angle = Angle.from_degrees(options.angle ?? 0);
    attrs.mirrored = options.mirror ?? false;
    attrs.italic = options.italic ?? false;
    attrs.multiline = text.includes("\n");
    const gfx = new Recorder();
    gfx.sink = ({ shape }) => {
        if (shape.t === "line") lines.push(shape.pts);
    };
    gfx.state.push();
    gfx.state.matrix = Matrix3.identity();
    StrokeFont.default().draw(gfx, text, new Vec2(x * scale, y * scale), attrs);
    gfx.state.pop();
    return lines;
}
