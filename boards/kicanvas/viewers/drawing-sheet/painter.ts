/*
    Copyright (c) 2023 Alethea Katherine Flowers.
    Published under the standard MIT License.
    Full text available at: https://opensource.org/licenses/MIT
*/

/**
 * Painters for drawing sheet items.
 *
 * Each item class has a corresponding Painter implementation.
 */

import { Angle, BBox, Matrix3, Vec2 } from "../../base/math";
import { Polyline, Renderer } from "../../graphics";
import type { BaseTheme } from "../../kicad";
import * as drawing_sheet from "../../kicad/drawing-sheet";
import { EDAText, StrokeFont } from "../../kicad/text";
import { DocumentPainter, ItemPainter } from "../base/painter";
import { ViewLayer, ViewLayerNames, ViewLayerSet } from "../base/view-layers";

function offset_point(
    sheet: drawing_sheet.DrawingSheet,
    point: Vec2,
    anchor: drawing_sheet.Coordinate["anchor"],
    constrain = true,
) {
    const tl = sheet.top_left;
    const tr = sheet.top_right;
    const bl = sheet.bottom_left;
    const br = sheet.bottom_right;
    const bbox = sheet.margin_bbox;

    switch (anchor) {
        case "ltcorner":
            point = tl.add(point);
            break;
        case "rbcorner":
            point = br.sub(point);
            break;
        case "lbcorner":
            point = bl.add(new Vec2(point.x, -point.y));
            break;
        case "rtcorner":
            point = tr.add(new Vec2(-point.x, point.y));
            break;
    }

    if (constrain && !bbox.contains_point(point)) {
        return;
    }

    return point;
}

/** Whether an item is drawn on the sheet's page, as some are only on the first or never there. */
function is_on_page(item: drawing_sheet.DrawingSheetItem) {
    const first = item.parent.place.number === "1";
    if (item.option === "page1only") return first;
    if (item.option === "notonpage1") return !first;
    return true;
}

class LinePainter extends ItemPainter {
    classes = [drawing_sheet.Line];

    override layers_for(item: unknown): string[] {
        return [ViewLayerNames.drawing_sheet];
    }

    paint(layer: ViewLayer, l: drawing_sheet.Line) {
        if (!is_on_page(l)) return;
        const sheet = l.parent;
        const [incrx, incry] = [l.incrx ?? 0, l.incry ?? 0];

        for (let i = 0; i < l.repeat; i++) {
            const offset = new Vec2(incrx * i, incry * i);
            const [start, end] = [
                offset_point(
                    sheet,
                    l.start.position.add(offset),
                    l.start.anchor,
                    i > 0,
                ),
                offset_point(
                    sheet,
                    l.end.position.add(offset),
                    l.end.anchor,
                    i > 0,
                ),
            ];

            if (!start || !end) {
                return;
            }

            this.gfx.line(
                new Polyline(
                    [start, end],
                    l.linewidth || sheet.setup.linewidth,
                    layer.color,
                ),
            );
        }
    }
}

class RectPainter extends ItemPainter {
    classes = [drawing_sheet.Rect];

    override layers_for(item: unknown): string[] {
        return [ViewLayerNames.drawing_sheet];
    }

    paint(layer: ViewLayer, r: drawing_sheet.Rect) {
        if (!is_on_page(r)) return;
        const sheet = r.parent;
        const [incrx, incry] = [r.incrx ?? 0, r.incry ?? 0];

        for (let i = 0; i < r.repeat; i++) {
            const offset = new Vec2(incrx * i, incry * i);
            const [start, end] = [
                offset_point(
                    sheet,
                    r.start.position.add(offset),
                    r.start.anchor,
                    i > 0,
                ),
                offset_point(
                    sheet,
                    r.end.position.add(offset),
                    r.end.anchor,
                    i > 0,
                ),
            ];

            if (!start || !end) {
                return;
            }

            const bbox = BBox.from_points([start, end]);

            this.gfx.line(
                Polyline.from_BBox(
                    bbox,
                    r.linewidth || sheet.setup.linewidth,
                    layer.color,
                ),
            );
        }
    }
}

class PolygonPainter extends ItemPainter {
    classes = [drawing_sheet.Polygon];

    override layers_for(item: unknown): string[] {
        return [ViewLayerNames.drawing_sheet];
    }

    paint(layer: ViewLayer, p: drawing_sheet.Polygon) {
        if (!is_on_page(p)) return;
        const [incrx, incry] = [p.incrx ?? 0, p.incry ?? 0];
        const turned = Matrix3.rotation(Angle.from_degrees(p.rotate));

        for (let i = 0; i < p.repeat; i++) {
            const offset = new Vec2(incrx * i, incry * i);
            const pos = offset_point(
                p.parent,
                p.pos.position.add(offset),
                p.pos.anchor,
                i > 0,
            );

            if (!pos) {
                return;
            }

            for (const contour of p.contours) {
                const points = contour.map((point) =>
                    turned.transform(point).add(pos),
                );
                this.gfx.polygon(points, layer.color);
                if (p.linewidth) {
                    this.gfx.line(
                        [...points, points[0]!],
                        p.linewidth,
                        layer.color,
                    );
                }
            }
        }
    }
}

class TbTextPainter extends ItemPainter {
    classes = [drawing_sheet.TbText];

    override layers_for(item: unknown): string[] {
        return [ViewLayerNames.drawing_sheet];
    }

    paint(layer: ViewLayer, t: drawing_sheet.TbText) {
        if (!is_on_page(t)) return;
        const edatext = new EDAText(t.shown_text);

        edatext.h_align = "left";
        edatext.v_align = "center";
        edatext.text_angle = Angle.from_degrees(t.rotate);

        for (const justify of t.justify) {
            switch (justify) {
                case "center":
                case "left":
                case "right":
                    edatext.h_align = justify;
                    break;
                case "top":
                case "bottom":
                    edatext.v_align = justify;
                    break;
            }
        }

        edatext.attributes.bold = t.font?.bold ?? false;
        edatext.attributes.italic = t.font?.italic ?? false;
        edatext.attributes.color = layer.color;
        edatext.attributes.size = (
            t.font?.size ?? t.parent.setup.textsize
        ).multiply(10000);
        edatext.attributes.stroke_width =
            (t.font?.linewidth ?? t.parent.setup.textlinewidth) * 10000;

        // One that is too long or too tall for its place is squeezed into it.
        if (t.maxlen > 0 || t.maxheight > 0) {
            const box = edatext.get_text_box();
            const [w, h] = [box.w / 10000, box.h / 10000];
            const size = edatext.attributes.size;
            edatext.attributes.size = new Vec2(
                size.x * (t.maxlen > 0 && w > t.maxlen ? t.maxlen / w : 1),
                size.y *
                    (t.maxheight > 0 && h > t.maxheight ? t.maxheight / h : 1),
            );
        }

        const [incrx, incry] = [t.incrx ?? 0, t.incry ?? 0];

        for (let i = 0; i < t.repeat; i++) {
            const offset = new Vec2(incrx * i, incry * i);
            const pos = offset_point(
                t.parent,
                t.pos.position.add(offset),
                t.pos.anchor,
                i > 0,
            );

            if (!pos) {
                return;
            }

            if (t.incrlabel && t.text.length == 1) {
                const incr = t.incrlabel * i;
                const chrcode = t.text.charCodeAt(0);

                if (
                    chrcode >= "0".charCodeAt(0) &&
                    chrcode <= "9".charCodeAt(0)
                ) {
                    edatext.text = `${incr + chrcode - "0".charCodeAt(0)}`;
                } else {
                    edatext.text = String.fromCharCode(chrcode + incr);
                }
            }

            edatext.text_pos = pos?.multiply(10000);

            this.gfx.state.push();
            StrokeFont.default().draw(
                this.gfx,
                edatext.shown_text,
                edatext.text_pos,
                edatext.attributes,
            );
            this.gfx.state.pop();
        }
    }
}

export class DrawingSheetPainter extends DocumentPainter {
    constructor(gfx: Renderer, layers: ViewLayerSet, theme: BaseTheme) {
        super(gfx, layers, theme);
        this.painter_list = [
            new LinePainter(this, gfx),
            new RectPainter(this, gfx),
            new PolygonPainter(this, gfx),
            new TbTextPainter(this, gfx),
        ];
    }

    override *paintable_layers(): Generator<ViewLayer, void, unknown> {
        yield this.layers.by_name(ViewLayerNames.drawing_sheet)!;
    }
}
