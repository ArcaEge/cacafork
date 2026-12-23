import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'vite';

// Makes viewer/src/boards/reader.js, one file with everything that reads KiCad
// and Gerber files in it, so that a page can serve the viewer as it is.

const here = import.meta.dirname;
const out = resolve(here, '../viewer/src/boards');

// tracespace's plotter gives the ends of a slot-shaped flash at an angle the
// wrong way round. This is the fix fart makes to it.
const BUG = '[y, h] = [u * f / l, u * p / l]';
const FIX = '[y, h] = [u * p / l, u * f / l]';
const plotterFix = {
    name: 'plotter-fix',
    transform(code, id) {
        if (!id.endsWith('tracespace-plotter.js')) return null;
        if (code.split(BUG).length !== 2) throw new Error("boards/build.js: tracespace's plotter has changed, so look at its fix again");
        return { code: code.replace(BUG, FIX), map: null };
    },
};

await build({
    root: here,
    configFile: false,
    logLevel: 'warn',
    define: { DEBUG: 'false' },
    plugins: [plotterFix],
    // KiCanvas's own page template for a drawing sheet, as text.
    build: {
        outDir: out,
        emptyOutDir: false,
        target: 'es2022',
        lib: { entry: join(here, 'reader.js'), formats: ['es'], fileName: () => 'reader.js' },
        rolldownOptions: {
            tsconfig: join(here, 'kicanvas/tsconfig.json'),
            moduleTypes: { '.kicad_wks': 'text' },
            output: { banner: '/*! Made by boards/build.js. Its licences are in reader.licences.txt. */' },
        },
    },
});

// The notices travel with it.
const packages = ['@tracespace/parser', '@tracespace/plotter', '@tracespace/identify-layers', 'clipper2-ts', 'fzstd'];
const notices = [await readFile(join(here, 'NOTICES.md'), 'utf8'), await readFile(join(here, 'kicanvas/LICENSE.md'), 'utf8')];
for (const name of packages) notices.push(`# ${name}\n\n${await readFile(resolve(here, '../node_modules', name, 'LICENSE'), 'utf8')}`);
await writeFile(join(out, 'reader.licences.txt'), `${notices.map((notice) => notice.trim()).join('\n\n---\n\n')}\n`);
