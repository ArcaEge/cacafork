import { SAFE, sameSite } from './proxy.js';

// GET /lcsc?parts=C96446,C14663: what LCSC asks for those parts, for the total
// above a parts list. LCSC doesn't let other pages ask it. docs/prices.md says
// where the prices come from and what is sent.

const MB = 1048576;
export const LCSC = {
    // What LCSC's own site reads a part's prices from. It has no batches.
    address: (part) => `https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=${part}`,
    fetch: globalThis.fetch,
    perRequest: 25,
    // How many LCSC is asked for at a time, and in a minute for everyone and
    // for one visitor. (Its API for customers allows 200 a minute.)
    atOnce: 4,
    perMinute: 200,
    perVisitor: 120,
    timeoutMs: 10_000,
    // How long a price is kept, how many are, and how long LCSC is left alone
    // after it turned a request away.
    keepMs: 3_600_000,
    keep: 10_000,
    restMs: 600_000,
};

export const PART = /^C[1-9]\d{0,11}$/;

// LCSC doesn't want to be asked, or not now.
class TurnedAway extends Error {}

// A part's prices out of LCSC's answer: { min, step, stock, prices: [[from, each]] },
// in US dollars, with `stock` null when it doesn't say, or null when it sells no such part, or undefined when the answer
// isn't one.
export function pricesIn(answer, part) {
    if (answer?.code !== 200) return undefined;
    const { result } = answer;
    if (!result) return null;
    if (result.productCode !== part) return undefined;
    const whole = (value) => (Number.isInteger(value) && value > 0 ? value : 1);
    const prices = (Array.isArray(result.productPriceList) ? result.productPriceList : [])
        .map(({ ladder, usdPrice }) => [Number(ladder), Number(usdPrice)])
        .filter(([from, each]) => from > 0 && each > 0 && Number.isFinite(from) && Number.isFinite(each))
        .sort((a, b) => a[0] - b[0]);
    // None of LCSC's own isn't none at all when another seller has some there.
    const { stockNumber } = result;
    const stock = Number.isInteger(stockNumber) && stockNumber >= 0 && !(stockNumber === 0 && result.hasThirdPartyStock) ? stockNumber : null;
    return prices.length ? { min: whole(result.minBuyNumber), step: whole(result.split), stock, prices } : null;
}

// Makes the handler: lcsc(request, response, visitor), as createProxy does.
export function createLcsc(given = {}) {
    const options = { ...LCSC, ...given };
    const kept = new Map();
    // Parts being asked for now, so that two visitors' lists ask once.
    const asking = new Map();
    const waiting = [];
    let running = 0;
    let restUntil = 0;
    // Who had LCSC asked, and when, in the last minute.
    let recent = [];

    async function ask(part) {
        if (Date.now() < restUntil) throw new TurnedAway();
        const answer = await options.fetch(options.address(part), {
            headers: { Accept: 'application/json', 'User-Agent': 'caca-price-lookup' },
            redirect: 'manual',
            signal: AbortSignal.timeout(options.timeoutMs),
        });
        const isJson = /\bjson\b/i.test(answer.headers.get('content-type') || '');
        // Told to stop, or shown a page to prove it's a person: neither is
        // something to get around.
        if ([401, 403, 429].includes(answer.status) || (answer.status >= 300 && answer.status < 400) || (answer.ok && !isJson)) {
            await answer.body?.cancel();
            restUntil = Date.now() + options.restMs;
            throw new TurnedAway();
        }
        if (!answer.ok || Number(answer.headers.get('content-length')) > MB) {
            await answer.body?.cancel();
            return undefined;
        }
        return pricesIn(await answer.json(), part);
    }

    async function inTurn(part) {
        if (running >= options.atOnce) await new Promise((resolve) => { waiting.push(resolve); });
        else running++;
        try {
            return await ask(part);
        } finally {
            // The place goes straight to the next one.
            const next = waiting.shift();
            if (next) next(); else running--;
        }
    }

    function priceOf(part) {
        if (!asking.has(part)) {
            asking.set(part, inTurn(part).then((found) => {
                if (found === undefined) return found;
                if (kept.size >= options.keep) kept.delete(kept.keys().next().value);
                kept.set(part, { found, until: Date.now() + options.keepMs });
                return found;
            }).finally(() => asking.delete(part)));
        }
        return asking.get(part);
    }

    return async function lcsc(request, response, visitor = request.socket.remoteAddress) {
        const answer = (status, body, headers = {}) => {
            response.writeHead(status, { ...SAFE, 'Content-Type': 'application/json', ...headers });
            response.end(JSON.stringify(body));
        };
        if (request.method !== 'GET') { answer(405, { error: 'Only GET is allowed.' }, { Allow: 'GET' }); return; }
        if (!sameSite(request)) { answer(403, { error: 'Prices are only looked up for this site.' }); return; }
        const parts = [...new Set((new URL(request.url, 'http://site').searchParams.get('parts') || '').split(','))];
        if (parts.length > options.perRequest || !parts.every((part) => PART.test(part))) { answer(400, { error: "Those aren't LCSC part numbers." }); return; }

        const now = Date.now();
        const found = {};
        const missing = [];
        for (const part of parts) {
            const known = kept.get(part);
            if (known && known.until > now) found[part] = known.found; else missing.push(part);
        }
        if (missing.length && now >= restUntil) {
            recent = recent.filter(({ time }) => time > now - 60_000);
            const theirs = recent.filter((one) => one.visitor === visitor);
            const full = [[recent, options.perMinute], [theirs, options.perVisitor]].filter(([asked, most]) => asked.length + missing.length > most);
            if (full.length) {
                // When enough of them are a minute old.
                const wait = Math.max(...full.map(([asked, most]) => asked[Math.min(asked.length, asked.length + missing.length - most) - 1].time)) + 60_000 - now;
                answer(429, { error: 'Too many prices in a minute.' }, { 'Retry-After': Math.max(1, Math.ceil(wait / 1000)) });
                return;
            }
            for (let k = 0; k < missing.length; k++) recent.push({ visitor, time: now });
        }
        // One that got no answer is left out, which isn't the same as null.
        const results = await Promise.allSettled(missing.map(priceOf));
        results.forEach(({ value }, k) => { if (value !== undefined) found[missing[k]] = value; });
        answer(200, { parts: found, stopped: results.some(({ reason }) => reason instanceof TurnedAway) });
    };
}
