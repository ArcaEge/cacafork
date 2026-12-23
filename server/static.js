import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

// Serves a folder of files, read once at the start: only what was there then
// can ever be asked for.

const TYPES = {
    html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png',
    wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', json: 'application/json',
};
const SMALLER = /^(html|js|css|svg|wasm|txt|json)$/;

// The page loads only its own files, but fetches whatever link is pasted.
// OpenCascade makes functions from text as it starts, in a worker that has the
// page's policy. The wss: address is 3Dconnexion's driver, on the visitor's own
// computer: not every browser counts it in the star.
const POLICY = [
    "default-src 'none'", "script-src 'self' blob: 'wasm-unsafe-eval' 'unsafe-eval'", "worker-src 'self' blob:", "style-src 'self'",
    "font-src 'self'", "img-src 'self' blob: data:", 'media-src blob:', 'connect-src * wss://127.51.68.120:* blob:', "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

// A picture only needs its own colours for light and dark.
const PICTURE_POLICY = "default-src 'none'; style-src 'unsafe-inline'";

export async function createStatic(folder) {
    const files = new Map();
    for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const ending = entry.name.split('.').pop();
        files.set(`/${relative(folder, path).split(sep).join('/')}`, { body: await readFile(path), ending, packed: new Map() });
    }
    if (!files.has('/index.html')) throw new Error(`there is no index.html in ${folder}; run "npm run build" first`);
    const packers = {
        br: (body) => promisify(brotliCompress)(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
        gzip: (body) => promisify(gzip)(body),
    };

    return async function serve(request, response, path) {
        const file = files.get(path === '/' ? '/index.html' : path);
        if (!file) return false;
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.writeHead(405, { Allow: 'GET, HEAD' }).end();
            return true;
        }
        const accepted = String(request.headers['accept-encoding'] || '');
        const packing = SMALLER.test(file.ending) ? ['br', 'gzip'].find((one) => new RegExp(`\\b${one}\\b`).test(accepted)) : null;
        // Packed the first time it is asked for, then kept.
        if (packing && !file.packed.has(packing)) file.packed.set(packing, packers[packing](file.body));
        const body = packing ? await file.packed.get(packing) : file.body;
        response.writeHead(200, {
            'Content-Type': TYPES[file.ending] || 'application/octet-stream',
            'Content-Length': body.length,
            ...(packing ? { 'Content-Encoding': packing } : {}),
            Vary: 'Accept-Encoding',
            // Built files have their contents' hash in their names.
            'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
            'Content-Security-Policy': file.ending === 'svg' ? PICTURE_POLICY : POLICY,
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'Cross-Origin-Opener-Policy': 'same-origin',
        });
        response.end(request.method === 'HEAD' ? undefined : body);
        return true;
    };
}
