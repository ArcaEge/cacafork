// Every PCB and schematic format is read into these shapes, in millimetres with y pointing down (KiCad's axes),
// so one renderer draws them all the same way.

export type LayerKind =
  | 'copper'
  | 'mask'
  | 'paste'
  | 'silk'
  | 'adhesive'
  | 'fab'
  | 'courtyard'
  | 'edge'
  | 'margin'
  | 'user'
  | 'holes'

export type Side = 'top' | 'bottom' | 'inner' | 'none'

export interface BoardLayer {
  // KiCad's layer name, such as F.Cu, In1.Cu, B.SilkS or Edge.Cuts. Formats map their own layers onto these.
  name: string
  kind: LayerKind
  side: Side
  // The format's own name for the layer, when it differs.
  label?: string
}

// A teardrop is where a track widens into a pad or via. KiCad keeps it as a zone, and treats it as part of the track.
export type ItemKind = 'track' | 'pad' | 'via' | 'zone' | 'teardrop' | 'graphic' | 'text' | 'dimension' | 'hole'

// A filled polygon (rings: the outline, then any holes), a stroked polyline with round ends and joins, or a circle
// (filled when width is 0, otherwise a ring of that width). Coordinates are flat x,y pairs.
export type Shape =
  | { t: 'poly'; rings: Float64Array[] }
  | { t: 'line'; pts: Float64Array; w: number }
  | { t: 'circle'; x: number; y: number; r: number; w: number }

export interface Item {
  layer: number
  kind: ItemKind
  shape: Shape
  // Clear polarity: erases what was drawn before it on the layer (Gerber %LPC%).
  clear?: boolean
  net?: number
  part?: number
  pad?: string
  // Which of the board's things it is a piece of, where one is drawn from several, such as the strokes of a text.
  thing?: number
}

// What is picked as one: a text, a pad on all its layers, a zone.
export interface Thing {
  locked?: boolean
  // What a text says.
  text?: string
}

// An area that keeps something out, such as copper or vias. It has no copper of its own.
export interface RuleArea {
  name?: string
  layers: number[]
  rings: Float64Array[]
  // How KiCad hatches it: along its edge, all over or not at all, and how far apart the lines are.
  hatch: 'none' | 'edge' | 'full'
  pitch: number
  // What isn't allowed in it.
  bars: string[]
  part?: number
  locked?: boolean
}

export interface Hole {
  x: number
  y: number
  // A round hole has r; a slot also runs from (x, y) to (x2, y2).
  r: number
  x2?: number
  y2?: number
  // How far the copper ring around a plated hole reaches from its centre, for vias and through-hole pads.
  reach?: number
  plated: boolean
  via?: boolean
  part?: number
  pad?: string
  net?: number
  thing?: number
}

export interface Part {
  ref: string
  value?: string
  footprint?: string
  side: 'top' | 'bottom'
  locked?: boolean
  x: number
  y: number
  rotation: number
  bbox?: Bounds
  // The 3D models it is shown with, where the format names any. An empty list is a part that shows none.
  models?: PartModel[]
  // Name and value pairs the format keeps for the part (datasheet, manufacturer part number, attributes).
  props?: [string, string][]
}

// A 3D model's file, and how it is put on its part: scaled, turned (degrees about x, y, then z, clockwise) and moved
// (millimetres), with z up from the board and y away from the reader, as KiCad does it.
export interface PartModel {
  path: string
  offset: [number, number, number]
  scale: [number, number, number]
  rotate: [number, number, number]
  opacity: number
}

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

// The page a design is drawn on, from (0, 0), and the shapes of its border and title block.
export interface Page {
  width: number
  height: number
  shapes: Shape[]
}

export interface Board {
  title: string
  page?: Page
  // Where the grid starts, where it isn't (0, 0).
  grid?: { x: number; y: number }
  layers: BoardLayer[]
  items: Item[]
  holes: Hole[]
  parts: Part[]
  nets: string[]
  things?: Thing[]
  rules?: RuleArea[]
  bounds: Bounds
  thickness?: number
  // Files kept inside the board's own, which a model's path can name as kicad-embed://name.
  embedded?: { name: string; data: string | Uint8Array }[]
  notes: string[]
}

export interface SchShape {
  shape: Shape
  color: string
  // Filled closed shapes behind the lines, such as symbol bodies.
  fill?: string
  role?: 'wire' | 'bus' | 'junction' | 'label' | 'symbol' | 'pin' | 'text' | 'sheet' | 'frame' | 'note'
  net?: number
  part?: number
}

export interface SchPin {
  part: number
  number: string
  name?: string
  x: number
  y: number
  net?: number
}

export interface SchSymbol {
  ref: string
  value?: string
  bbox: Bounds
  props?: [string, string][]
}

// A net name placed on a sheet, for formats whose nets are worked out from the drawing: it joins whatever wire or pin
// is at its point to every other label of the same name.
export interface SheetLabel {
  name: string
  x: number
  y: number
  // Global labels (the default) join across every sheet, local ones within their sheet, and hierarchical ones to the
  // pin of the same name on their sheet's box in the parent.
  scope?: 'global' | 'local' | 'hier'
}

export interface SheetLink {
  bbox: Bounds
  sheet: number
  name: string
  pins?: { name: string; x: number; y: number }[]
}

export interface Sheet {
  name: string
  // Index of the parent sheet in Schematic.sheets, or -1 for a root.
  parent: number
  // The format's own address for the sheet (a KiCad sheet path such as /uuid/uuid) and the file it was read from.
  path: string
  file?: string
  paper: { width: number; height: number } | null
  shapes: SchShape[]
  symbols: SchSymbol[]
  pins: SchPin[]
  links: SheetLink[]
  labels?: SheetLabel[]
  // Pairs of points joined as if by a wire that isn't drawn, as x1, y1, x2, y2.
  ties?: [number, number, number, number][]
  // Sheet names from the root down, for naming nets of local labels as KiCad does.
  namePath?: string[]
  bounds: Bounds
}

export interface Schematic {
  title: string
  sheets: Sheet[]
  nets: string[]
  // KiCad 5 names a net with no label after a pin's number alone; later versions use its name.
  padNetNames?: boolean
  // Altium treats net names that differ only in case as one net.
  netNamesIgnoreCase?: boolean
  notes: string[]
}

export interface Marker {
  x: number
  y: number
  severity: string
}

export interface Design {
  board: Board | null
  schematic: Schematic | null
}

export function emptyBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}

export function grow(b: Bounds, x: number, y: number, pad = 0) {
  if (x - pad < b.minX) b.minX = x - pad
  if (y - pad < b.minY) b.minY = y - pad
  if (x + pad > b.maxX) b.maxX = x + pad
  if (y + pad > b.maxY) b.maxY = y + pad
}

export function shapeBounds(shape: Shape, into: Bounds = emptyBounds()): Bounds {
  if (shape.t === 'circle') {
    grow(into, shape.x, shape.y, shape.r + shape.w / 2)
  } else if (shape.t === 'line') {
    const pad = shape.w / 2
    for (let i = 0; i < shape.pts.length; i += 2) grow(into, shape.pts[i]!, shape.pts[i + 1]!, pad)
  } else {
    const ring = shape.rings[0]
    if (ring) for (let i = 0; i < ring.length; i += 2) grow(into, ring[i]!, ring[i + 1]!)
  }
  return into
}

export function hasArea(b: Bounds) {
  return Number.isFinite(b.minX) && Number.isFinite(b.maxX) && b.maxX >= b.minX && b.maxY >= b.minY
}
