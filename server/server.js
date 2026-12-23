import http from 'node:http';
import { resolve } from 'node:path';
import { createLcsc } from './lcsc.js';
import { createProxy, DEFAULTS } from './proxy.js';
import { createStatic } from './static.js';

// The built site, its link proxy and its price lookup. Settings, all optional:
//
//   PORT           8080
//   PROXY          "off" to serve the site alone
//   PROXY_MAX_MB   200
//   LCSC           "off" to look up no prices at LCSC
//   TRUST_PROXY    how many reverse proxies stand in front of this one. Their
//                  X-Forwarded-For says who the visitor is; without them the
//                  header is the visitor's own to make up, so it is ignored.

const visitorOf = (request, hops) => {
    const chain = String(request.headers['x-forwarded-for'] || '').split(',').map((one) => one.trim()).filter(Boolean);
    return (hops > 0 && chain.at(-hops)) || request.socket.remoteAddress;
};

export async function createServer({ folder = resolve(import.meta.dirname, '../site/dist'), proxy = createProxy(), lcsc = createLcsc(), hops = 0 } = {}) {
    const serve = await createStatic(folder);
    return http.createServer(async (request, response) => {
        try {
            const { pathname } = new URL(request.url, 'http://site');
            if (pathname === '/proxy' && proxy) { await proxy(request, response, visitorOf(request, hops)); return; }
            if (pathname === '/lcsc' && lcsc) { await lcsc(request, response, visitorOf(request, hops)); return; }
            if (pathname === '/health') { response.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
            if (!await serve(request, response, pathname)) response.writeHead(404, { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' }).end('Not found');
        } catch (error) {
            console.error(error);
            if (response.headersSent) response.destroy(); else response.writeHead(400).end();
        }
    });
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
    const port = Number(process.env.PORT) || 8080;
    const most = Number(process.env.PROXY_MAX_MB);
    const server = await createServer({
        proxy: process.env.PROXY === 'off' ? null : createProxy({ maxBytes: most > 0 ? most * 1048576 : DEFAULTS.maxBytes }),
        lcsc: process.env.LCSC === 'off' ? null : createLcsc(),
        hops: Number(process.env.TRUST_PROXY) || 0,
    });
    server.listen(port, () => console.log(`caca is on port ${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(() => process.exit(0)); server.closeAllConnections(); });
}
