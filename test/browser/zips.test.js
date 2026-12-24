import assert from 'node:assert/strict';
import { mkdir, mkdtemp, open as openFile, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chromium } from 'playwright';
import { createServer } from '../../server/server.js';
import { mtl, objBox, stepBox, stlBox, zipOf } from '../files.js';

// Zips in folders, repos and other zips, in a real browser. Pictures of them go
// in test-results/.

const PICTURES = 'test-results';
const MB = 1048576;
let browser;
let server;
let home;
let folder;
before(async () => {
    await mkdir(PICTURES, { recursive: true });
    folder = await mkdtemp(path.join(tmpdir(), 'caca-zips-'));
    server = await createServer({ proxy: null });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    home = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => {
    await browser?.close();
    server?.closeAllConnections();
    server?.close();
    if (folder) await rm(folder, { recursive: true });
});

const words = (text) => new TextEncoder().encode(text);
const zip = (name, files, options) => ({ name, mimeType: 'application/zip', buffer: Buffer.from(zipOf(files, options)) });
// Deep enough that it waits to be opened, however small it is.
const deep = (bytes) => ({ 'one.zip': zipOf({ 'two.zip': zipOf({ 'three.zip': zipOf({ 'four.zip': zipOf({ 'last.zip': bytes }) }) }) }) });

async function visit() {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 960 } })).newPage();
    page.wrong = [];
    page.on('pageerror', (error) => page.wrong.push(String(error)));
    await page.goto(home);
    return page;
}
const picture = (page, name) => page.screenshot({ path: `${PICTURES}/${name}.png` });
const drawn = (page) => page.locator('.cad-stage > canvas').waitFor({ timeout: 60_000 });
const summary = (page) => page.locator('#summary').textContent();
const zipRow = (page, name) => page.locator('summary.cad-files-row', { hasText: name });
const fileRow = (page, name) => page.locator('button.cad-files-file', { hasText: name });
const selected = (page) => page.locator('.cad-files-tree .is-selected .cad-files-name').textContent();

// A made-up repo on GitHub, where `sizes` are what it says of some files.
async function repo(page, files, sizes = {}) {
    const headers = { 'Access-Control-Allow-Origin': '*' };
    page.got = [];
    await page.route('https://api.github.com/**', (route) => route.fulfill({ headers, json: { tree: Object.entries(files).map(([name, body]) => ({ path: name, type: 'blob', mode: '100644', size: sizes[name] ?? body.length })) } }));
    await page.route('https://raw.githubusercontent.com/**', (route) => {
        const name = decodeURIComponent(new URL(route.request().url()).pathname).replace('/o/r/HEAD/', '');
        page.got.push(name);
        return files[name] ? route.fulfill({ headers, body: Buffer.from(files[name]) }) : route.fulfill({ status: 404, headers });
    });
    await page.fill('#link', 'https://github.com/o/r');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
}

describe('zips in the list of files', () => {
    test('a folder with a zip of 300 MB, which waits for a click', async () => {
        // Written in pieces, with a hole for most of it.
        const inside = zipOf({ 'case/box.step': stepBox([10, 20, 30]), 'case/lid.zip': zipOf({ 'lid.stl': stlBox([1, 2, 3]) }), 'filler.bin': new Uint8Array(300 * MB) });
        const at = path.join(folder, 'project');
        await mkdir(path.join(at, 'parts'), { recursive: true });
        const big = await openFile(path.join(at, 'parts', 'big.zip'), 'w');
        await big.write(inside);
        await big.close();
        await writeFile(path.join(at, 'small.zip'), zipOf({ 'foot.stl': stlBox([8, 8, 4]), 'arm.stl': stlBox([8, 80, 4]) }));
        await writeFile(path.join(at, 'notes.txt'), 'Notes.');
        const page = await visit();
        await page.setInputFiles('#folder', at);
        await page.locator('.cad-files').waitFor();
        assert.match(await summary(page), /^4 files · 300\.\d MB · 3 to preview$/);
        await fileRow(page, 'foot.stl').waitFor();
        await picture(page, 'zip-closed');
        await zipRow(page, 'big.zip').click();
        await fileRow(page, 'lid.stl').waitFor({ timeout: 60_000 });
        // Nothing was on show yet, so what the zip is for is.
        await drawn(page);
        assert.equal(await selected(page), 'box.step');
        assert.match(await summary(page), /^6 files · 300\.\d MB · 5 to preview$/);
        assert.equal(await page.locator('#file').textContent(), 'project');
        await picture(page, 'zip-opened');
        const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download box.step' }).click()]);
        assert.deepEqual(new Uint8Array(await readFile(await saved.path())), stepBox([10, 20, 30]));
        // The search looks in it too.
        await page.getByRole('searchbox').fill('lid');
        await page.locator('.cad-files-key', { hasText: 'lid.stl' }).waitFor();
        assert.deepEqual(page.wrong, []);
        await page.context().close();
    });

    test('a file finds those it needs in a zip that was opened later', async () => {
        const page = await visit();
        await page.setInputFiles('#files', zip('red.zip', { 'box.obj': objBox([10, 20, 30], 'paint.mtl'), 'notes.txt': words('.'), ...deep(zipOf({ 'paint.mtl': mtl(), 'x.txt': words('.') })) }));
        const red = async () => {
            await drawn(page);
            // (Drawn once more for a picture that is sure to have it.)
            await page.waitForTimeout(500);
            const shot = await page.locator('.cad-stage > canvas').screenshot();
            return page.evaluate(async (data) => {
                const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))]));
                const canvas = new OffscreenCanvas(image.width, image.height);
                const brush = canvas.getContext('2d');
                brush.drawImage(image, 0, 0);
                const { data: dots } = brush.getImageData(0, 0, image.width, image.height);
                let count = 0;
                for (let k = 0; k < dots.length; k += 4) if (dots[k] > 90 && dots[k + 1] < dots[k] / 2 && dots[k + 2] < dots[k] / 2) count++;
                return count;
            }, shot.toString('base64'));
        };
        const before = await red();
        await page.getByRole('tab', { name: 'All files' }).click();
        for (const name of ['one.zip', 'two.zip', 'three.zip', 'four.zip']) if (!await zipRow(page, name).evaluate((row) => row.parentNode.open)) await zipRow(page, name).click();
        await zipRow(page, 'last.zip').click();
        await page.locator('.cad-files-file', { hasText: 'paint.mtl' }).waitFor();
        // What was on show stays.
        assert.equal(await selected(page), 'box.obj');
        await fileRow(page, 'box.obj').click();
        const later = await red();
        assert.ok(before < 1000 && later > 5000, `${before} red dots, then ${later}`);
        assert.deepEqual(page.wrong, []);
        await page.context().close();
    });

    test('a repo downloads a big zip when it is picked, from the key files too', async () => {
        const page = await visit();
        const layers = Object.fromEntries(['F_Cu.gtl', 'B_Cu.gbl', 'Edge_Cuts.gm1'].map((name) => [`alarm-${name}`, words('%FSLAX46Y46*%\n%MOMM*%\n%ADD10C,0.2*%\nD10*\nX0Y0D02*\nX10000000Y0D01*\nX10000000Y10000000D01*\nM02*\n')]));
        const files = { 'README.md': words('# Alarm'), ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [`docs/${k}.txt`, words('.')])), 'small.zip': zipOf({ 'a.txt': words('a') }), 'fab/gerbers.zip': zipOf(layers), 'fab/other.zip': zipOf({ 'b.txt': words('b') }) };
        await repo(page, files, { 'fab/gerbers.zip': 20 * MB, 'fab/other.zip': 30 * MB });
        await page.locator('.markdown h1', { hasText: 'Alarm' }).waitFor();
        await page.waitForFunction(() => performance.getEntriesByName('https://raw.githubusercontent.com/o/r/HEAD/README.md').length);
        assert.deepEqual(page.got.sort(), ['README.md', 'small.zip']);
        await page.getByRole('searchbox').fill('a.txt');
        await page.getByText("1 file. Not looked in: 2 zips that aren't open.").waitFor();
        await page.getByRole('searchbox').fill('');
        await picture(page, 'zip-repo-key');
        await page.locator('.cad-files-key', { hasText: 'gerbers.zip' }).click();
        await page.waitForFunction(() => /\.g(tl|bl|m1)$/.test(document.querySelector('.cad-files-tree .is-selected')?.querySelector('.cad-files-name').textContent));
        assert.equal(await selected(page), 'alarm-F_Cu.gtl');
        await picture(page, 'zip-repo-gerbers');
        assert.deepEqual(page.got.sort(), ['README.md', 'fab/gerbers.zip', 'small.zip']);
        // The key files have the layers in place of the zip.
        await page.getByRole('tab', { name: 'Key files' }).click();
        await page.locator('.cad-files-key.is-selected', { hasText: 'gerbers.zip · 3 files' }).waitFor();
        assert.deepEqual(page.wrong, []);
        await page.context().close();
    });

    test('what is wrong with a zip is said where it is, and it can be tried again', async () => {
        const page = await visit();
        const files = { 'readme.md': words('# hi'), 'bad.zip': words('no zip at all, but long enough'), 'gone.zip': null, 'huge.zip': words('?'), 'none.zip': zipOf({}) };
        const later = zipOf({ 'a.txt': words('a') });
        await repo(page, { ...files, 'gone.zip': new Uint8Array() }, { 'gone.zip': 20 * MB, 'huge.zip': 3e9 });
        await page.locator('.cad-files').waitFor();
        await page.unroute('https://raw.githubusercontent.com/**');
        let there = false;
        await page.route('https://raw.githubusercontent.com/**', (route) => {
            const name = new URL(route.request().url()).pathname.replace('/o/r/HEAD/', '');
            const body = name === 'gone.zip' ? there && later : files[name];
            return route.fulfill(body ? { headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(body) } : { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
        });
        const all = page.getByRole('tab', { name: 'All files' });
        await all.click();
        const said = { 'bad.zip': "Couldn't open this zip: it's damaged, or isn't the kind of file its name says.", 'gone.zip': "Couldn't open this zip: the site wouldn't give it (404).", 'huge.zip': "Couldn't open this zip: it's too big for a browser (2.8 GB), so unzip it on your computer first.", 'none.zip': 'This zip is empty.' };
        for (const [name, text] of Object.entries(said)) {
            await zipRow(page, name).click();
            await page.locator('.cad-files-folder', { hasText: name }).getByText(text).waitFor();
        }
        await picture(page, 'zip-wrong');
        there = true;
        await zipRow(page, 'gone.zip').click();
        await zipRow(page, 'gone.zip').click();
        await fileRow(page, 'a.txt').waitFor();
        assert.deepEqual(page.wrong, []);
        await page.context().close();
    });

    test('a zip with only a zip in it, and one that is encrypted', async () => {
        const page = await visit();
        await page.setInputFiles('#files', zip('outer.zip', deep(zipOf({ 'box.stl': stlBox([10, 20, 30]) }))));
        await drawn(page);
        assert.equal(await page.locator('#file').textContent(), 'outer.zip');
        assert.equal(await selected(page), 'box.stl');
        await page.locator('#another').click();
        await page.setInputFiles('#files', zip('locked.zip', { 'a.stl': words('?') }, { encrypted: true }));
        await page.getByText('Those files are encrypted.').waitFor();
        await page.setInputFiles('#files', { name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('no zip at all, but long enough') });
        await page.getByText("Couldn't open that: it's damaged").waitFor();
        await picture(page, 'zip-damaged');
        assert.deepEqual(page.wrong, []);
        await page.context().close();
    });
});
