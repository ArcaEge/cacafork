# The files caca reads itself

[unc](https://github.com/ArcaEge/unc) reads the CAD files, and [its docs](https://github.com/ArcaEge/unc/blob/main/docs/formats.md) have a page on how each is laid out. caca reads circuit boards and Krita's pictures by itself. This is what those files hold, what is read, and what to watch for.

The board reader is in `boards/`. Most of it comes from Hack Club's FART, which builds on KiCanvas and tracespace (`boards/NOTICES.md`). What caca added is marked **caca's own**.

## KiCad 6 and after: `.kicad_pcb`, `.kicad_sch`, `.kicad_pro`

[KiCad documents these](https://dev-docs.kicad.org/en/file-formats/). They are lists in brackets, in millimetres with Y down. A `.kicad_pro` is JSON. It leads to the board and schematic of the same name, and has the drawing sheets and the project's own text variables.

- **Sheets.** A schematic names the sheets under it in a property, `Sheetfile` or, in older files, `Sheet file`. The path is from the file it is in.
- **Files inside.** A board can hold 3D models and others in `embedded_files`, as base64 of Zstandard data between two bars. They can be most of the file, so they are taken out before the rest is read.
- **The drawing sheet**, which is the frame and title block, is in neither file. The `.kicad_pro` names a `.kicad_wks` for each, under `pcbnew` and `schematic` as `page_layout_descr_file`. It is a path like a 3D model's (below), or `kicad-embed://` and a name. Empty, or not to be found, it is KiCad's default. Its places are measured from a corner of the page's margins, and `maxlen` and `maxheight` squeeze a text. Pictures in one aren't drawn, and neither are sheets from before KiCad 6 (`page_layout`), which get the default.
- **Rule areas** are zones with a `keepout`, which says what isn't allowed in them. They have no fill, so caca draws their outline and hatching. One in a footprint is in the board's coordinates, not the footprint's.
- **Teardrops** are zones too, with `(attr (teardrop …))`. They are drawn as copper, and a click goes to what is under them.
- **Locked** things have `locked`, or are in a group that has it, or in a group in such a group.
- **Yes and no** can be written `yes`, `(locked yes)` or a bare `locked`, by version.
- **An empty board** beside a schematic is what KiCad makes with a new project, and isn't shown.

### 3D models

A footprint names its models by path. The path can start with `${KIPRJMOD}` (the project's folder), with a variable for KiCad's own library (`${KICAD8_3DMODEL_DIR}` and so on), with `kicad-embed://` for one inside the board, or be a path on its maker's computer. One that isn't there is looked for by its name among the files that came along.

A model can be there as STEP and as VRML (`.wrl`), and either will do. **VRML ones are in tenths of an inch.** Compressed ones (`.stpZ`, `.wrz`) are gzip, whatever they are called.

## KiCad 4 and 5: `.sch` (caca's own)

A text format of its own that starts with `EESchema Schematic File`. `.sch` is Eagle's ending too, so the first line decides. Each line is words with spaces between them. A word can be in quotes, with `\"` for a quote inside.

Lengths are in mils, thousandths of an inch, with Y down. **In the library Y goes up.** Numbers below count the words after the first.

### The schematic

| Line | What it holds |
| --- | --- |
| `$Descr A4 11693 8268` | the paper: its name, width and height |
| `Wire Wire Line`, `Wire Bus Line` | a wire or a bus. The **next line** has x1 y1 x2 y2 |
| `Entry Wire Line` | a bus entry, in the same way |
| `Connection ~ 4500 3200` | a junction at x, y |
| `NoConn ~ 4500 3200` | a no-connect cross |
| `Text Label 4500 3200 0 50 ~ 0` | text: its kind, x, y, which way it goes (0 to 3, a quarter turn each), its size. The **next line** is the text, with `\n` for a line break |
| `$Comp` to `$EndComp` | a symbol |
| `$Sheet` to `$EndSheet` | a sheet inside this one |

The kinds of text are `Label` (of this sheet), `GLabel` (everywhere), `HLabel` (joined to the sheet's pin above) and `Notes`. A label's text runs to the right for 0, but a `GLabel`'s or `HLabel`'s runs to the left for 0 and to the right for 2.

In a `$Comp`:

| Line | What it holds |
| --- | --- |
| `L Device:R R1` | the symbol's name in the library, and its reference |
| `U 1 1 5A3B2C1D` | which unit of it, which of its two drawings, its stamp |
| `P 4500 3200` | where it is |
| `F 0 "R1" H 4570 3246 50 0000 L CNN` | a field: its number (0 reference, 1 value, 2 footprint, 3 datasheet, then the user's own), its text, `H` or `V`, x, y, size, flags (the last digit is 1 when it is hidden), how it is lined up sideways, and up and down with its style |
| `AR Path="/5A3B…/5A3C…" Ref="R7" Part="1"` | its reference on one use of the sheet, see below |
| two lines that begin with a tab | the unit and place again, then a matrix `a b c d` |

The matrix turns and mirrors the symbol, and also takes Y from up to down. A point (px, py) of the library's drawing is at x = X + a px + b py, y = Y + c px + d py. One that isn't turned has `1 0 0 -1`.

In a `$Sheet`: `S x y width height`, `U` and its stamp, `F0 "name" size`, `F1 "file.sch" size`, and from `F2` on its pins: `F2 "SDA" I L 4000 3300 50`, with a name, a kind, which side it is on, x, y and size.

- **A sheet that is used more than once** is one file. A use is known by its path: `/` and the stamps of the `$Sheet`s down to it, from the top. A symbol's path is that, `/` and its own stamp. The `AR` line with that path has its reference there. Without one it is the `L` line's.
- The top sheet is the one that no other names.

### The library

Symbols aren't in the schematic. They are drawn from the library that KiCad saves beside it, whose name ends in `-cache.lib`. Without it there are only wires and labels, and caca draws each symbol as a circle. It starts with `EESchema-LIBRARY`, and a line that starts with `#` is a comment. Look a symbol up by its name with the `:` made a `_`, then as it is, then by what comes after the `:`.

`DEF name reference 0 offset numbers names units L kind` to `ENDDEF` is a symbol. A `~` before the name is not part of it. `offset` is how far inside the pins their names are, or 0 for names above the pins. `numbers` and `names` are `Y` or `N`, for whether they are drawn. `kind` is `P` for a power symbol. `ALIAS` gives it more names. Between `DRAW` and `ENDDRAW` are its shapes:

| Line | What it is |
| --- | --- |
| `S x1 y1 x2 y2 unit convert width fill` | a rectangle |
| `P count unit convert width x1 y1 x2 y2 … fill` | a run of lines |
| `C x y radius unit convert width fill` | a circle |
| `A x y radius start end unit convert width fill` | an arc of less than half a turn, in **tenths of a degree** |
| `T angle x y size hidden unit convert text` | text. An angle of 900 is upright, and `~` stands for a space |
| `X name number x y length direction numbersize namesize unit convert type shape` | a pin |

- A unit or convert of 0 is for all of them. Otherwise it is drawn only for a symbol with that one.
- `fill` is `F` for the line's colour, `f` for the background's and `N` for none. A width of 0 is the usual one.
- A pin's x, y is the end that a wire joins. It goes `length` from there towards the body, in its direction: `R`, `L`, `U` or `D`. A name of `~` is none. A `shape` that starts with `N` means that the pin is hidden.
- **A power symbol's net** is named after its **pin** of type `W`, and not after its value as in later versions. A hidden pin of type `W` on any symbol joins the net of its name everywhere.

## Gerber and drill files

Ucamco publishes [the Gerber specification](https://www.ucamco.com/en/gerber). Drill files are Excellon, which has no one specification. Each file is a layer, and caca puts those of one board together by name and folder.

**Which layer is which.** `TF.FileFunction` says so in files from newer programs. For others it is the ending, and every program has its own: `.gtl` and `.gbl`, Eagle's `.cmp` and `.sol`, or `.gbr` with the layer in the name. Many of those endings are used for other things too, so a file is looked into first. A Gerber file's commands end in `*`, and a drill file has `M48`.

**Clear shapes and repeats** (caca's own). tracespace ignores `%LPC*%`, which makes what follows take away instead of add, and `%SR*%`, which repeats a block. So caca puts a flash of a marker into the file at each change, finds the markers in what comes out, cuts the clear shapes out of those before them and repeats the blocks. A file can change between the two thousands of times, so each shape is cut once, by all that is cleared after it.

**Long files** (caca's own). tracespace starts a command again for every word in it. So caca's `boards/gerberText.js` reads coordinates and pad shapes itself, into the tree tracespace makes, and leaves it the rest. KiCad draws an odd-shaped pad as a macro with up to 4990 corners, and breaks the line after every 20.

**The outline** can come with other drawings on its layer. The first line that closes is taken as the board's edge.

**Drill files** often leave out how many digits are before and after the point. KiCad and others say it in a comment, `FORMAT={3:3…`. Holes with no copper are told by `TF.FileFunction` or by `NPTH` in the name.

Not read: aperture blocks (`%AB*%`).

## Interactive BOMs: `.html`

The page that KiCad's Interactive HTML BOM add-on makes has the board in it, after `var pcbdata = `, and its settings after `var config = `. Either is JSON, or `JSON.parse(LZString.decompressFromBase64("…"))`. To cut out plain JSON, count brackets from the first one, leaving out what is in strings. The data is cut out of the text and parsed. **None of the page's scripts are run.** The add-on's own repository describes the data in `DATAFORMAT.md`.

Lengths are in millimetres with Y down, and angles in degrees. `F` is the front and `B` the back.

| Field of `pcbdata` | What it holds |
| --- | --- |
| `metadata` | `title`, `revision`, `company`, `date` |
| `edges_bbox` | `minx`, `miny`, `maxx`, `maxy` |
| `edges` | drawings: the board's outline |
| `drawings` | `silkscreen` and `fabrication`, each with `F` and `B`, lists of drawings. In older pages they are at the top, without `drawings` |
| `footprints` (`modules` in older pages) | the parts: `ref`, `layer`, `bbox`, `pads`, `drawings` |
| `tracks`, `zones` | `F` and `B`. Only there when the page was made with them |
| `nets` | names |
| `bom` | `both`, `F` and `B`, lists of groups, each a list of `[ref, footprint's number]`. `fields` has the values by the footprint's number, `skipped` the numbers left out |

- **A drawing** has a `type`: `segment` (`start`, `end`), `rect` (the same), `circle` (`start` is the centre, `radius`), `arc` (`start`, `radius`, `startangle`, `endangle`), `curve` (`start`, `cpa`, `cpb`, `end`, a cubic Bézier), `polygon` (`pos`, `angle`, `polygons`). Any can have an `svgpath` in its place, a `width` and `filled`. Text has a `text` with `pos`, `height`, `thickness`, `angle` and `justify`, or no type and an `svgpath` with its strokes. `ref` or `val` set to 1 marks a part's reference or value.
- **A pad** has `layers`, `pos`, `size`, `angle`, a `shape` (`rect`, `oval`, `circle`, `roundrect` with `radius`, `chamfrect` with `chamfpos` and `chamfratio`, or `custom` with `polygons` or an `svgpath`), and maybe `offset`, `net` and `pin1`. With the `type` `th` it has a hole, `drillsize` and `drillshape`.
- **A track** has `start`, `end`, `width` and maybe `net`. With a `drillsize` it is a via, and with a `center`, `radius`, `startangle` and `endangle` an arc.
- **Turning** goes the other way from the angle: a point p of a pad is at `pos` + p turned by −`angle`, with Y down.

**LZString** in base64 is a stream of bits, six to a letter from the usual alphabet, the high one first. Numbers in it have their low bit first. It is LZW with a dictionary that starts with three codes: 0 is "a new letter in 8 bits follows", 1 the same in 16 bits, and 2 the end. The first code has 2 bits and later ones 3 and up, one more each time the dictionary has filled what the bits can count:

```
c = read 2 bits;  w = the letter that follows it;  dictionary = [-, -, -, w]
bits = 3;  left = 4;  out = w
loop:
    c = read bits
    if c == 2: stop
    if c < 2:  add the letter that follows to the dictionary;  c = its number;  left -= 1, and grow
    entry = dictionary[c],  or w + first letter of w  if c is the next number to be given out
    out += entry;  add w + first letter of entry to the dictionary;  left -= 1, and grow
    w = entry
grow: if left == 0:  left = 2 ^ bits;  bits += 1
```

EasyEDA's page has its data after `window.files = `. In it `bom_merge` is JSON again, and its `data` too, with the parts in `designator_info`, and `web` is an SVG of the board, in units of 10 mils.

## Krita: `.kra`, `.krz`

Both are zips of layers in Krita's own form. Krita also saves the finished picture beside them: at full size as `mergedimage.png`, and at most 256 pixels wide or high as `preview.png`. That picture is what caca shows. A `.krz`, a file from an old Krita and some templates only have the small one. The layers aren't read.

## Not read

KiCad's symbol and footprint libraries, which are shown as text, pictures in a schematic, and boards from other programs in their own formats, such as Eagle's `.brd`.
