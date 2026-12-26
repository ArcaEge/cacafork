# The files caca reads itself

[unc](https://github.com/ArcaEge/unc) reads the CAD files, and [its docs](https://github.com/ArcaEge/unc/blob/main/docs/formats.md) have a page on how each is laid out. caca reads circuit boards and Krita's pictures by itself. This is what those files hold, what is read, and what to watch for.

The board reader is in `boards/`. Most of it comes from Hack Club's FART, which builds on KiCanvas and tracespace (`boards/NOTICES.md`). What caca added is marked **caca's own**.

## KiCad 6 and after: `.kicad_pcb`, `.kicad_sch`, `.kicad_pro`

[KiCad documents these](https://dev-docs.kicad.org/en/file-formats/). They are lists in brackets, in millimetres with Y down. A `.kicad_pro` is JSON, and only leads to the board and schematic of the same name.

- **Sheets.** A schematic names the sheets under it in a property, `Sheetfile` or, in older files, `Sheet file`. The path is from the file it is in.
- **Files inside.** A board can hold 3D models and others in `embedded_files`, as base64 of Zstandard data between two bars. They can be most of the file, so they are taken out before the rest is read.
- **An empty board** beside a schematic is what KiCad makes with a new project, and isn't shown.

### 3D models

A footprint names its models by path. The path can start with `${KIPRJMOD}` (the project's folder), with a variable for KiCad's own library (`${KICAD8_3DMODEL_DIR}` and so on), with `kicad-embed://` for one inside the board, or be a path on its maker's computer. One that isn't there is looked for by its name among the files that came along.

A model can be there as STEP and as VRML (`.wrl`), and either will do. **VRML ones are in tenths of an inch.** Compressed ones (`.stpZ`, `.wrz`) are gzip, whatever they are called.

## KiCad 4 and 5: `.sch` (caca's own)

A text format of its own that starts with `EESchema Schematic File`. `.sch` is Eagle's ending too, so the first line decides.

- A line begins with what it is: `$Comp` to `$EndComp`, `Wire`, `Text`, `Connection`, `NoConn`, `$Sheet`.
- Lengths are in mils, thousandths of an inch, with Y down. **In the library Y goes up.**
- Symbols aren't in the schematic. They are drawn from the library that KiCad saves beside it, whose name ends in `-cache.lib`. Without it there are only wires and labels.
- A symbol's last lines are a 2 by 2 matrix that turns and mirrors it.
- A sheet that is used more than once has the other names of its parts in `AR` lines, each with the path it is for.
- A power symbol's net is named after its **pin**, and not after its value as in later versions.

## Gerber and drill files

Ucamco publishes [the Gerber specification](https://www.ucamco.com/en/gerber). Drill files are Excellon, which has no one specification. Each file is a layer, and caca puts those of one board together by name and folder.

**Which layer is which.** `TF.FileFunction` says so in files from newer programs. For others it is the ending, and every program has its own: `.gtl` and `.gbl`, Eagle's `.cmp` and `.sol`, or `.gbr` with the layer in the name. Many of those endings are used for other things too, so a file is looked into first. A Gerber file's commands end in `*`, and a drill file has `M48`.

**Clear shapes and repeats** (caca's own). tracespace ignores `%LPC*%`, which makes what follows take away instead of add, and `%SR*%`, which repeats a block. So caca puts a flash of a marker into the file at each change, finds the markers in what comes out, cuts the clear shapes out of those before them and repeats the blocks.

**The outline** can come with other drawings on its layer. The first line that closes is taken as the board's edge.

**Drill files** often leave out how many digits are before and after the point. KiCad and others say it in a comment, `FORMAT={3:3…`. Holes with no copper are told by `TF.FileFunction` or by `NPTH` in the name.

Not read: aperture blocks (`%AB*%`).

## Interactive BOMs: `.html`

The page that KiCad's Interactive HTML BOM add-on makes has the board in it as `var pcbdata =`, either as JSON or as `JSON.parse(LZString.decompressFromBase64("…"))`. EasyEDA's has it after `window.files = `, in units of 10 mils. The data is cut out of the text and parsed. **None of the page's scripts are run.**

## Krita: `.kra`, `.krz`

Both are zips of layers in Krita's own form. Krita also saves the finished picture beside them: at full size as `mergedimage.png`, and at most 256 pixels wide or high as `preview.png`. That picture is what caca shows. A `.krz`, a file from an old Krita and some templates only have the small one. The layers aren't read.

## Not read

KiCad's symbol and footprint libraries, which are shown as text, pictures in a schematic, and boards from other programs in their own formats, such as Eagle's `.brd`.
