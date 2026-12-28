import { appendFile, copyFile, mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { defineConfig } from 'vite';
import { about } from './about.js';

const root = import.meta.dirname;
const require = createRequire(import.meta.url);
const occt = dirname(require.resolve('occt-import-js/package.json'));
const unc = dirname(require.resolve('@arcaege/unc/package.json'));

// OpenCascade, copied beside the page as it is, licences included: unc loads
// it by address, in a worker, when a file needs it.
const OCCT = ['occt-import-js.js', 'occt-import-js.wasm', 'license.occt-import-js.txt', 'license.occt.txt'];
const openCascade = {
    name: 'open-cascade',
    async writeBundle({ dir }) {
        await mkdir(join(dir, 'occt'), { recursive: true });
        await Promise.all(OCCT.map((name) => copyFile(join(occt, 'dist', name), join(dir, 'occt', name))));
    },
    configureServer(server) {
        server.middlewares.use('/occt', (request, response, next) => {
            const name = OCCT.find((one) => request.url === `/${one}`);
            if (!name) return next();
            response.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
            import('node:fs').then((fs) => fs.createReadStream(join(occt, 'dist', name)).pipe(response));
        });
    },
};

// The board reader and unc's cadmpeg come built, so their licences are added to
// the rest.
const builtLicences = {
    name: 'built-licences',
    writeBundle: { sequential: true, order: 'post', async handler({ dir }) {
        const files = [resolve(root, '../viewer/src/boards/reader.licences.txt'), join(unc, 'src/kernels/cadmpeg/licences.txt')];
        // (unc has the second since 0.2.0.)
        const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch((error) => { if (file === files[0]) throw error; return ''; })));
        await appendFile(join(dir, 'licences.txt'), texts.map((text) => `\n\n${text}`).join(''));
    } },
};

export default defineConfig({
    root,
    // Relative addresses, so the built site works in any folder.
    base: './',
    plugins: [openCascade, builtLicences, about()],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 1200, license: { fileName: 'licences.txt' } },
    worker: { format: 'es' },
    // unc finds its workers and WebAssembly beside its own files, which
    // bundling it for development would move.
    optimizeDeps: { exclude: ['@arcaege/unc', '@arcaege/caca'], include: ['fzstd'] },
});
