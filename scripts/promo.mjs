/* =========================================================================
   Store promo tiles: small 440×280 and marquee 1400×560.

   The store wants them full-bleed and opaque — JPEG or a 24-bit PNG with no
   alpha — and it shows the small one at a fraction of its size, so each tile
   carries one idea: the name, with the guide gliding under it.

   Same palette as the toolbar mark (scripts/icons.mjs), for the same reasons:

     ground  #F9EDCA   the colour guide.ts leaves on a highlighted word
     ink     #241B14
     dot     #DC2626   core.ts palette.red

   The small tile is drawn: at that size the real trail (16 marks at 30% and
   fading) is a smear, so it uses the icon's four bolder marks instead. The
   marquee has room for the product itself, so its right half is the real
   extension running on a page of text, shot mid-sweep the way store shot 2 is.

   The wordmark's letters come from the woff2 beside the icon script, so the
   tiles do not depend on the rendering machine's fonts for the name.

     npm run promo
   ========================================================================= */

import { chromium } from '@playwright/test';
import { mkdtemp, cp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:http';

const OUT = 'store/promo';
const GROUND = '#F9EDCA', INK = '#241B14', DOT = '#DC2626', SOFT = '#6B5843';
// scripts/icons.mjs's trail: each mark a step further back and fainter.
const FADE = [0.62, 0.42, 0.27, 0.16];

const face = (await readFile(new URL('plex-sans-600.woff2', import.meta.url))).toString('base64');

/* The name with the guide under it. `size` is the type size; the dot hangs
   below the letters (never on the baseline) and sits most of the way along,
   as if the reader were finishing the word. */
const wordmark = (size) => {
  const dot = size * 0.15, mark = dot * 12 / 32, gap = size * 0.24;
  return `<div class="mark" style="font-size:${size}px">WordGlide<span class="guide" style="--dot:${dot}px;--mark:${mark}px;--gap:${gap}px">${
    FADE.map((o, i) => `<i style="--i:${i + 1};opacity:${o}"></i>`).join('')}<b></b></span></div>`;
};

const css = `
  @font-face { font-family: "Plex Sans"; font-weight: 600; src: url(data:font/woff2;base64,${face}) format("woff2"); }
  * { box-sizing: border-box }
  html, body { margin: 0; overflow: hidden; background: ${GROUND}; color: ${INK} }
  .mark { position: relative; display: inline-block; font: 600 1em/1 "Plex Sans", sans-serif; letter-spacing: -.012em; padding-bottom: .42em }
  .guide { position: absolute; left: 76%; top: 1.06em }
  .guide b, .guide i { position: absolute; border-radius: 50%; background: ${DOT} }
  .guide b { width: calc(var(--dot) * 2); height: calc(var(--dot) * 2); left: calc(var(--dot) * -1); top: 0 }
  .guide i { width: calc(var(--mark) * 2); height: calc(var(--mark) * 2); left: calc(var(--gap) * var(--i) * -1 - var(--mark)); top: calc(var(--dot) - var(--mark)) }
  .tagline { font: italic 400 1em/1.3 Georgia, "Iowan Old Style", serif; color: ${SOFT} }
`;

const small = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
  body { width: 440px; height: 280px; display: grid; place-content: center; text-align: center }
  .tagline { font-size: 25px; margin-top: 2px }
</style></head><body>${wordmark(66)}<div class="tagline">Find your reading rhythm.</div></body></html>`;

/* The marquee's right half is an <article>, so the extension reads it and
   nothing else; the name on the left sits outside it. */
const marquee = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>WordGlide</title><style>${css}
  body { width: 1400px; height: 560px; display: grid; grid-template-columns: 560px 1fr; align-items: center; padding: 0 70px 0 96px; gap: 40px }
  .brand .tagline { font-size: 34px; margin-top: 6px }
  .brand p { font: 400 21px/1.5 Georgia, "Iowan Old Style", serif; color: ${SOFT}; margin: 26px 0 0; max-width: 430px }
  article { background: #fffdf8; border-radius: 22px; padding: 44px 50px 40px; box-shadow: 0 1px 2px #241b1414, 0 18px 50px #6b584324 }
  article p { margin: 0; font: 400 25px/1.85 Georgia, "Iowan Old Style", serif; color: #22282c }
</style></head><body>
  <div class="brand">${wordmark(96)}<div class="tagline">Find your reading rhythm.</div>
    <p>A gentle word-by-word guide for the article you are already reading.</p></div>
  <article><p id="lede">Run a finger under the line and the eye has something to follow instead of something to search for. The words stay exactly where the author put them; only your eye changes.</p></article>
</body></html>`;

/* ── the browser-test harness, as in scripts/shots.mjs ───────────────────── */

const folder = await mkdtemp(join(tmpdir(), 'wordglide-promo-'));
const extension = join(folder, 'extension');
await cp(resolve('dist'), extension, { recursive: true });
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
manifest.host_permissions = ['http://127.0.0.1/*'];
await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
const pages = { '/small': small, '/marquee': marquee };
const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(pages[req.url] ?? ''); });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const context = await chromium.launchPersistentContext(join(folder, 'profile'), {
  channel: 'chromium', headless: true, viewport: { width: 1400, height: 560 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
const send = (tabId, command) => worker.evaluate(
  async ({ tabId, command }) => (await chrome.tabs.sendMessage(tabId, { channel: 'wordglide', command })).snapshot,
  { tabId, command });

await mkdir(OUT, { recursive: true });
const written = [];
// No omitBackground: an opaque page screenshots as 8-bit RGB, the format the store asks for.
const save = async (tab, name, width, height) => {
  const path = `${OUT}/${name}.png`;
  await tab.screenshot({ path, clip: { x: 0, y: 0, width, height } });
  written.push({ path, width, height });
  console.log(path);
};

{
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 440, height: 280 });
  await tab.goto(`${base}/small`);
  await tab.evaluate(() => document.fonts.ready);
  await save(tab, 'small-440x280', 440, 280);
  await tab.close();
}

{
  await worker.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.local.set({ onboardingSeen: true }); });
  const tab = await context.newPage();
  await tab.goto(`${base}/marquee`);
  await tab.bringToFront();
  await tab.evaluate(() => document.fonts.ready);
  const tabId = await worker.evaluate(async (url) => (await chrome.tabs.query({})).filter((t) => t.url === url).at(-1).id, `${base}/marquee`);
  await worker.evaluate(async (id) => { await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }); }, tabId);
  await tab.waitForSelector('[data-wordglide]', { state: 'attached' });
  await send(tabId, { type: 'settings', settings: { mode: 'cursor', cursorShape: 'dot', cursorSize: 18, color: 'red', wpm: 550, natural: false, autoScroll: false, showControls: false } });
  await send(tabId, { type: 'pick-start' });
  const at = await tab.locator('#lede').evaluate((el) => {
    const range = document.createRange(), text = el.firstChild, i = text.data.indexOf('follow');
    range.setStart(text, i); range.setEnd(text, i + 6);
    const box = range.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await tab.mouse.click(at.x, at.y);
  await tab.mouse.move(0, 0);
  await send(tabId, { type: 'play' });
  // Shoot once the trail is long and the dot is mid-line, not settling at a line start.
  await tab.waitForFunction(() => {
    const shadow = document.querySelector('[data-wordglide]').shadowRoot;
    const marker = shadow.querySelector('.marker').getBoundingClientRect();
    const card = document.querySelector('article').getBoundingClientRect();
    if (shadow.querySelectorAll('.trail-dot').length < 10 || marker.left < card.left + 260 || marker.right > card.right - 120) return false;
    // Under a letter, not in the gap between two words.
    const above = document.caretRangeFromPoint(marker.left + marker.width / 2, marker.top - 14);
    return !!above && /\S/.test(above.startContainer.textContent?.[above.startOffset] ?? '');
  }, null, { polling: 'raf', timeout: 10000 });
  await save(tab, 'marquee-1400x560', 1400, 560);
  await tab.close();
}

await context.close();
server.close();
await rm(folder, { recursive: true, force: true });

// The store rejects anything but the exact canvas, and a PNG with alpha.
for (const { path, width, height } of written) {
  const head = await readFile(path);
  const w = head.readUInt32BE(16), h = head.readUInt32BE(20), depth = head[24], type = head[25];
  if (w !== width || h !== height || depth !== 8 || type !== 2) {
    console.error(`${path}: ${w}×${h}, ${depth}-bit, colour type ${type} — the store needs ${width}×${height} 24-bit RGB`);
    process.exit(1);
  }
}
console.log(`\nPromo tiles in ${OUT}/ — 24-bit RGB PNG, no alpha.`);
