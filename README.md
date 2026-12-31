<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img alt="caca" src="docs/images/logo.svg" height="72">
  </picture>
</h1>

**Cool Awesome CAD Audit**

> [!WARNING]
> this is entirely vibecoded, do with that what you will. no promises on quality, I just needed a quick tool

Online viewer for Fusion, FreeCAD, SolidWorks, STEP, IGES, BREP, STL, 3MF, OBJ, PLY, glTF, DXF and G-code files, in beta (so they may be drawn wrong or not open) for Parasolid (x_t and x_b), Inventor, CATIA, NX, Creo, Solid Edge, Rhino, SketchUp, Alibre, IronCAD, Shapr3D, SolidCraft, ACIS, eDrawings, 3DXML and OpenUSD files, and for KiCad boards and schematics, Gerber files and interactive BOMs (ibom.html), with KiCad's parts in 3D, on their own, in a folder or in a zip (or a zip in any of those), from a link or from a repo. Also opens Markdown, code and CSV files (with what a parts list adds up to, looking up LCSC parts' prices), and the pictures, SVG, Krita, sound and video files that come with them. Supports loading bodies, timeline (played through, or the design at any step of it), measuring, the gaps between two parts, sections, overhangs and an exploded view, and turning it all with a SpaceMouse. Uses [unc](https://github.com/ArcaEge/unc) to read + parse the files and compute timeline operations, this acts as the frontend to that. The circuit board viewer is borrowed from Hack Club's [fart](https://github.com/hackclub/fart) ([boards/NOTICES.md](boards/NOTICES.md)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/viewer-dark.png">
  <img alt="A motor bracket open in caca, with its parts on the left and its timeline along the bottom" src="docs/images/viewer-light.png">
</picture>

| | |
| --- | --- |
| ![The bracket cut in half, with the cut faces hatched](docs/images/section.png) Cut it open | ![The motor pulled out of the bracket](docs/images/exploded.png) Pull it apart |
| ![The bracket as it was after its sixth step, with that step's settings](docs/images/timeline.png) Go back through its timeline | ![A round edge picked, with its diameter, radius and length](docs/images/measure.png) Measure it |
| ![A zip's files listed beside the bracket from it](docs/images/zip.png) Look through a zip | ![The bracket see-through, with the ways to draw it in a menu](docs/images/display.png) See inside it |
| ![A zip's readme laid out, with a table, a callout and code in colours](docs/images/markdown.png) Read its notes | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/start-dark.png"><img alt="The start page, with a bracket drawn in dashed lines and its sizes" src="docs/images/start.png"></picture> Drop a file in, or paste a link |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/code-dark.png"><img alt="A sketch for an Arduino, with its lines numbered and in colours" src="docs/images/code.png"></picture> Read its code | ![Two gears, lit like a studio](docs/images/gears.png) Turn it around |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/repo-dark.png"><img alt="caca's own repo, with its files listed beside the bracket from it" src="docs/images/repo.png"></picture> Look through a git repo | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/key-files-dark.png"><img alt="A project's readme, designs, boards and other key files in groups, beside the bracket from it" src="docs/images/key-files.png"></picture> Find the files that matter |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png"><img alt="A circuit board with one of its nets lit up, and the pads it joins listed" src="docs/images/board.png"></picture> Follow a net on a board | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/schematic-dark.png"><img alt="The board's schematic" src="docs/images/schematic.png"></picture> Read its schematic |
| ![The same board in 3D](docs/images/board-3d.png) See it made | ![An interactive BOM, with its parts in a table under the board](docs/images/ibom.png) Look up its parts |
| ![A zip of Gerber files as one board, with its layers listed](docs/images/gerbers.png) Check its Gerbers | |

## Run it

```sh
docker run -p 8080:8080 ghcr.io/arcaege/caca
```

Then open http://localhost:8080. [docs/hosting.md](docs/hosting.md) has the settings, and how to host it as plain static files.

## Use the viewer in your own page

```sh
npm install @arcaege/caca @arcaege/unc three
```

```js
import { createUnc } from '@arcaege/unc';
import { kindOf, mount } from '@arcaege/caca';
import '@arcaege/caca/viewer.css';

const unc = createUnc();
mount(document.querySelector('#viewer'), {
    app: kindOf('bracket.step').app,
    open: (options) => unc.open('/files/bracket.step', options),
});
```

See [docs/using-the-viewer.md](docs/using-the-viewer.md) and [docs/theming.md](docs/theming.md).

## Work on it

```sh
npm install
npm run dev
```

### Vibecoding

You like vibecoding? I won't judge, this entire thing is vibecoded. Here's some docs to point your agent at:

[AGENTS.md](AGENTS.md) says where things are, and [docs/how-it-fits-together.md](docs/how-it-fits-together.md) why.
