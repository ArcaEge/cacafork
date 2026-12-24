import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublic } from './addresses.js';

// GET /proxy?url=…: fetches a file for the site's own page, from a site that
// doesn't let other pages do it. The address is whatever a stranger typed, so
// docs/proxy.md says what this must never do, and test/proxy.test.js has a
// case for each.

const MB = 1048576;
export const DEFAULTS = {
    // (Files go through as they come, so a big one takes no memory here.)
    maxBytes: 500 * MB,
    // From the first request to the last byte, and with nothing arriving.
    totalMs: 900_000,
    idleMs: 20_000,
    maxRedirects: 5,
    // For one visitor: how many a minute, and how many at once.
    perMinute: 30,
    perVisitor: 4,
    // For everyone together.
    atOnce: 32,
    ports: ['', '80', '443'],
    isPublic,
    lookup: dns.lookup,
};

export class Refusal extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const UNREACHABLE = 'No site answered at that link.';
const PRIVATE = "That link isn't on the public internet.";

function checked(text, { ports }) {
    let url;
    try { url = new URL(text); } catch { throw new Refusal(400, "That isn't a link."); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Refusal(400, 'Only http and https links can be fetched.');
    if (url.username || url.password) throw new Refusal(400, "Links with a user name or password in them can't be fetched.");
    if (!ports.includes(url.port)) throw new Refusal(400, "Links to unusual ports can't be fetched.");
    return url;
}

// One GET, answered with the response once its headers are here.
function get(url, { isPublic: allowed, lookup, idleMs }, signal) {
    return new Promise((resolve, reject) => {
        // (URL has already turned forms such as 2130706433 and 0x7f.1 into
        // plain addresses.)
        const host = url.hostname.replace(/^\[|\]$/g, '');
        if (isIP(host) && !allowed(host)) { reject(new Refusal(403, PRIVATE)); return; }
        const request = (url.protocol === 'https:' ? https : http).request(url, {
            method: 'GET',
            // A connection of its own, never one opened for another name.
            agent: false,
            signal,
            // The addresses checked here are the ones connected to. Looking
            // the name up and then connecting by name would look it up again,
            // and could get another answer.
            lookup(name, options, done) {
                lookup(name, { ...options, all: true }, (error, addresses) => {
                    if (error) { done(error); return; }
                    if (!addresses.length || !addresses.every(({ address }) => allowed(address))) { done(new Refusal(403, PRIVATE)); return; }
                    if (options.all) done(null, addresses); else done(null, addresses[0].address, addresses[0].family);
                });
            },
            // Nothing of the visitor's goes along.
            headers: { Accept: '*/*', 'Accept-Encoding': 'identity', 'User-Agent': 'caca-file-proxy' },
        });
        // The address really connected to, whatever happened above.
        request.on('socket', (socket) => socket.once('connect', () => {
            if (!allowed(socket.remoteAddress)) request.destroy(new Refusal(403, PRIVATE));
        }));
        request.setTimeout(idleMs, () => request.destroy(new Refusal(504, 'That site took too long to answer.')));
        request.on('response', resolve);
        request.on('error', (error) => reject(error instanceof Refusal || signal.aborted ? error : new Refusal(502, UNREACHABLE)));
        request.end();
    });
}

async function follow(text, options, signal) {
    let url = checked(text, options);
    for (let hops = 0; ; hops++) {
        const response = await get(url, options, signal);
        const { statusCode: status, headers } = response;
        if (status < 300 || status >= 400 || !headers.location) return { response, url };
        response.destroy();
        if (hops >= options.maxRedirects) throw new Refusal(502, 'That link redirects too many times.');
        let next;
        try { next = new URL(headers.location, url).href; } catch { throw new Refusal(502, UNREACHABLE); }
        url = checked(next, options);
    }
}

const nameIn = (header = '') => {
    const encoded = header.match(/filename\*\s*=\s*utf-8''([^;]+)/i)?.[1];
    if (encoded) try { return decodeURIComponent(encoded.trim()); } catch { /* the plain one, then */ }
    // (Node reads headers as Latin-1; sites often send UTF-8.)
    const plain = header.match(/filename\s*=\s*"([^"]*)"/i)?.[1] || header.match(/filename\s*=\s*([^;\s]+)/i)?.[1] || '';
    return Buffer.from(plain, 'latin1').toString('utf8');
};
const nameAt = (url) => { const last = url.pathname.split('/').pop(); try { return decodeURIComponent(last); } catch { return last; } };

// Whether the site's own page is asking. Browsers say so in a header that a
// page can't set; older ones only name the page they came from.
export function sameSite({ headers }) {
    const site = headers['sec-fetch-site'];
    if (site) return site === 'same-origin';
    const from = headers.origin || headers.referer;
    try { return Boolean(from) && new URL(from).host === headers.host; } catch { return false; }
}

// What every answer carries. The file is a stranger's, on this site's own
// address: it must never open as a page here, whatever it says it is.
export const SAFE = {
    'X-Caca-Proxy': '1',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Content-Disposition': 'attachment',
    'Cross-Origin-Resource-Policy': 'same-origin',
};

// Makes the handler: proxy(request, response, visitor), where `visitor` tells
// visitors apart (their address).
export function createProxy(given = {}) {
    const options = { ...DEFAULTS, ...given };
    const recent = new Map();
    const running = new Map();
    let all = 0;
    const sweep = setInterval(() => {
        const old = Date.now() - 60_000;
        for (const [visitor, times] of recent) if (times.at(-1) < old) recent.delete(visitor);
    }, 60_000);
    sweep.unref();

    function admit(visitor) {
        const now = Date.now();
        const times = (recent.get(visitor) || []).filter((time) => time > now - 60_000);
        if (times.length >= options.perMinute) throw new Refusal(429, 'Too many links in a minute. Try again shortly.');
        if (all >= options.atOnce || (running.get(visitor) || 0) >= options.perVisitor) throw new Refusal(429, 'Too many downloads at once. Try again shortly.');
        times.push(now);
        recent.set(visitor, times);
        running.set(visitor, (running.get(visitor) || 0) + 1);
        all++;
        return () => {
            all--;
            const left = running.get(visitor) - 1;
            if (left) running.set(visitor, left); else running.delete(visitor);
        };
    }

    return async function proxy(request, response, visitor = request.socket.remoteAddress) {
        const refuse = (status, message) => {
            if (response.headersSent) { response.destroy(); return; }
            response.writeHead(status, { ...SAFE, 'Content-Type': 'application/json', ...(status === 405 ? { Allow: 'GET' } : {}) });
            response.end(JSON.stringify({ error: message }));
        };
        if (request.method !== 'GET') { refuse(405, 'Only GET is allowed.'); return; }
        if (!sameSite(request)) { refuse(403, "This proxy only serves its own site."); return; }
        let release;
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(new Refusal(504, 'That download took too long.')), options.totalMs);
        response.on('close', () => stop.abort());
        try {
            release = admit(visitor);
            const { response: file, url } = await follow(new URL(request.url, 'http://site').searchParams.get('url') || '', options, stop.signal);
            const { statusCode: status, headers } = file;
            const drop = (code, message) => { file.destroy(); throw new Refusal(code, message); };
            if (status === 404 || status === 410) drop(404, "There's no file at that link.");
            if (status !== 200) drop(502, status === 401 || status === 403 ? "That site doesn't give this file to everyone." : `The site wouldn't give that file (${status}).`);
            if (/^\s*(text\/html|application\/xhtml\+xml)\s*(;|$)/i.test(headers['content-type'] || '')) drop(415, "That link opens a web page, not a file. Paste the file's own download link.");
            const encoding = headers['content-encoding'];
            if (encoding && encoding !== 'identity' && !/^(gzip|br|deflate)$/i.test(encoding)) drop(502, "That site sent the file in a way that can't be read.");
            const length = Number(headers['content-length']) || 0;
            const tooBig = `That file is over ${Math.round(options.maxBytes / MB)} MB. Download it, then drop it here.`;
            if (length > options.maxBytes) drop(413, tooBig);
            response.writeHead(200, {
                ...SAFE,
                'Content-Type': 'application/octet-stream',
                'X-File-Name': encodeURIComponent((nameIn(headers['content-disposition']) || nameAt(url)).slice(0, 255).toWellFormed()),
                ...(length ? { 'Content-Length': length } : {}),
                ...(encoding && encoding !== 'identity' ? { 'Content-Encoding': encoding } : {}),
            });
            let sent = 0;
            for await (const chunk of file) {
                sent += chunk.length;
                // (Past here there is no way to say why, so the download just
                // breaks off.)
                if (sent > options.maxBytes) drop(413, tooBig);
                if (!response.write(chunk)) {
                    await new Promise((resolve) => {
                        const go = () => { response.off('drain', go); response.off('close', go); resolve(); };
                        response.on('drain', go);
                        response.on('close', go);
                    });
                }
                if (stop.signal.aborted) throw stop.signal.reason;
            }
            response.end();
        } catch (error) {
            const reason = stop.signal.aborted && stop.signal.reason instanceof Refusal ? stop.signal.reason : error;
            if (reason instanceof Refusal) refuse(reason.status, reason.message);
            else if (!response.destroyed) refuse(502, 'The download broke off.');
        } finally {
            clearTimeout(timer);
            release?.();
        }
    };
}
