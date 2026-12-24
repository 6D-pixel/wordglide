import { test, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, type Server } from 'node:http';

let context: BrowserContext, worker: Worker, folder: string, server: Server, base: string;
const paragraphs = Array.from({ length: 28 }, (_, i) => `<p id="p${i}">Reading is a quiet conversation between the page and your attention. Follow each word across the line, then find the beginning of the next one. A small guide can help you keep a steady rhythm without changing the article.</p>`).join('');
const fixture = `<!doctype html><html><head><meta charset="utf-8"><title>A slower kind of focus</title><style>body{margin:0;color:#283b35;background:#fbfaf6;font-family:Georgia,serif}header{position:sticky;top:0;background:#f0f1e9;padding:18px;z-index:4}main{max-width:580px;margin:50px auto}h1{font-size:42px}p{font-size:21px;line-height:1.8}pre,table{background:#eee}a{color:#3e6d50}</style></head><body><header>FIELD NOTES · A journal of everyday attention</header><nav>Never read this navigation</nav><main><article><h1>A slower kind of focus</h1><p id="first">Start read<em>ing</em> with <a href="#destination">linked words</a> and a little curiosity.</p><p hidden>Invisible words must not appear</p><pre>excluded code</pre><table><tr><td>excluded table</td></tr></table>${paragraphs}<p id="destination">The final word.</p></article></main></body></html>`;

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wordglide-test-'));
  const extension = join(folder, 'extension');
  await cp(resolve('dist'), extension, { recursive: true });
  // The test-only copy grants the local fixture host so automation can inject without
  // simulating a toolbar gesture. The distributed manifest retains activeTab only.
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
  server = createServer((req, res) => {
    // /slow leaves its last script pending, as a stuck ad or tracker does.
    if (req.url === '/stuck.js') return;
    res.setHeader('Content-Type', 'text/html'); res.end(req.url === '/slow' ? fixture.replace('</body>', '<script src="/stuck.js"></script></body>') : fixture);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  context = await chromium.launchPersistentContext(join(folder, 'profile'), {
    ...(process.env.WORDGLIDE_BROWSER ? { executablePath: process.env.WORDGLIDE_BROWSER } : { channel: 'chromium' }), headless: true, viewport: { width: 1280, height: 800 },   // a Chrome Web Store screenshot size; the listing's own shots come from scripts/shots.mjs
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
});
test.afterAll(async () => { await context?.close(); server?.closeAllConnections(); server?.close(); if (folder) await rm(folder, { recursive: true, force: true }); });

async function inject(tabId: number) {
  await worker.evaluate(async id => { await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] }); }, tabId);
}
async function open(prepare?: (page: Page) => Promise<unknown>) {
  await worker.evaluate(() => chrome.storage.local.clear());
  const page = await context.newPage(); await page.goto(base); await prepare?.(page); await page.bringToFront();
  // Fresh page is last matching tab when several tests have run.
  const tabId = await worker.evaluate(async url => {
    const tabs = await chrome.tabs.query({}); return tabs.filter(t => t.url === url + '/').at(-1)!.id!;
  }, base);
  await inject(tabId);
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  await expect(page.locator('.position')).not.toHaveText('No passage selected');
  return { page, tabId };
}
async function command(tabId: number, command: any) {
  return worker.evaluate(async ({ tabId, command }) => (await chrome.tabs.sendMessage(tabId, { channel: 'wordglide', command })).snapshot, { tabId, command });
}
async function point(page: Page, selector: string, word: string) {
  return page.locator(selector).evaluate((el, word) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text; const start = node.data.indexOf(word);
      if (start >= 0) { const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + word.length); const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    }
    throw new Error(`Missing word ${word}`);
  }, word);
}

test('indexes original text, joins inline words, and excludes non-prose', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const p = await point(page, '#first em', 'ing'); await page.mouse.click(p.x, p.y);
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('reading'); expect(state.status).toBe('ready');
  expect(await page.locator('#first').innerHTML()).toContain('read<em>ing</em>');
  expect(state.count).toBeGreaterThan(1000);
  await page.close();
});
test('inclusive start/end, exact playback, and final word dwell', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'pick-end' });
  const last = await point(page, '#first', 'with'); await page.mouse.click(last.x, last.y);
  await command(tabId, { type: 'settings', settings: { wpm: 600, natural: false } });
  const before = Date.now(); await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('finished');
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('with'); expect(state.index).toBe(state.end); expect(state.end - state.start).toBe(2);
  expect(Date.now() - before).toBeGreaterThanOrEqual(290);
  await page.close();
});
test('three modes align to the word and manual wheel pauses without losing position', async () => {
  const { page, tabId } = await open();
  for (const mode of ['cursor', 'highlight', 'outline']) {
    await command(tabId, { type: 'settings', settings: { mode } });
    if (mode === 'cursor') await expect(page.locator('.marker')).toBeVisible();
    else await expect(page.locator(mode === 'outline' ? '.fragment.outline' : '.fragment').first()).toBeVisible();
  }
  await command(tabId, { type: 'play' });
  await page.mouse.move(50, 300); await page.mouse.wheel(0, 130);
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('paused');
  const paused = await command(tabId, { type: 'snapshot' });
  await page.waitForTimeout(200);
  expect((await command(tabId, { type: 'snapshot' })).index).toBe(paused.index);
  await page.close();
});
test('auto-scroll brings an offscreen word into view and playback continues', async () => {
  const { page, tabId } = await open();
  await page.locator('#p8').scrollIntoViewIfNeeded();
  await command(tabId, { type: 'pick-start' });
  const p = await point(page, '#p8', 'Reading'); await page.mouse.click(p.x, p.y);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(100);
  const initial = await command(tabId, { type: 'snapshot' });
  await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).index).toBeGreaterThan(initial.index);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  await page.close();
});
test('DOM edits preserve valid anchors and teardown permits clean reactivation', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'play' });
  await page.locator('#p2').evaluate(el => el.append(document.createTextNode(' An added sentence.')));
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('paused');
  await command(tabId, { type: 'dispose' });
  await expect(page.locator('[data-wordglide]')).toHaveCount(0);
  await inject(tabId);
  await expect(page.locator('[data-wordglide]')).toHaveCount(1);
  await inject(tabId);
  await expect(page.locator('[data-wordglide]')).toHaveCount(1);
  await page.close();
});
test('screenshots of toolbar and popup', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'settings', settings: { mode: 'cursor', wpm: 250 } });
  await page.screenshot({ path: 'test-results/reader.png' });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await expect(popup.locator('.brand strong')).toHaveText('WordGlide');
  await popup.locator('body').screenshot({ path: 'test-results/popup.png' });
  await popup.close(); await page.close();
});

test('preselected text defines both inclusive boundaries', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'dispose' });
  await page.locator('#first a').evaluate(el => {
    const r = document.createRange(); r.selectNodeContents(el); const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
  });
  await inject(tabId);
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('linked'); expect(state.end - state.start).toBe(1);
  await page.close();
});

test('wrapped words draw multiple fragments and update when the page reflows', async () => {
  const { page, tabId } = await open();
  await page.locator('#first').evaluate(el => { el.innerHTML = '<span id="wrap" style="display:inline-block;width:60px;overflow-wrap:anywhere">extraordinarily</span> simple'; });
  await page.waitForTimeout(250);
  await command(tabId, { type: 'pick-start' });
  const rect = await page.locator('#wrap').evaluate(el => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getClientRects()[0]; return { x: b.left + 8, y: b.top + 5 }; });
  await page.mouse.click(rect.x, rect.y);
  await command(tabId, { type: 'settings', settings: { mode: 'outline' } });
  await expect.poll(() => page.locator('.fragment').count()).toBeGreaterThan(1);
  await page.locator('#wrap').evaluate(el => { el.style.width = '250px'; });
  await expect(page.locator('.fragment')).toHaveCount(1);
  await page.close();
});

test('rejects reversed endpoints and preserves keyboard input in editable fields', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const p = await point(page, '#first', 'with'); await page.mouse.click(p.x, p.y);
  await command(tabId, { type: 'pick-end' });
  const before = await point(page, '#first', 'Start'); await page.mouse.click(before.x, before.y);
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('picking-end');
  await expect(page.locator('.hint')).toContainText('after your start');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const input = document.createElement('input'); input.id = 'typing'; document.body.prepend(input); });
  await page.locator('#typing').fill('hello'); await page.keyboard.press('Space');
  await expect(page.locator('#typing')).toHaveValue('hello ');
  expect((await command(tabId, { type: 'snapshot' })).status).not.toBe('playing');
  await page.close();
});

test('disabled auto-scroll pauses for offscreen content', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'settings', settings: { autoScroll: false } });
  await page.evaluate(() => scrollTo(0, 2000)); await page.waitForTimeout(100);
  await command(tabId, { type: 'play' });
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.status).toBe('paused'); expect(state.message).toContain('outside');
  expect(await page.evaluate(() => scrollY)).toBe(2000);
  await page.close();
});

test('modal pauses and reduced motion keeps cursor at the word', async () => {
  const { page, tabId } = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await command(tabId, { type: 'play' });
  await page.evaluate(() => { const d = document.createElement('dialog'); d.textContent = 'A dialog'; document.body.append(d); d.showModal(); });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('paused');
  expect((await command(tabId, { type: 'snapshot' })).message).toContain('dialog');
  await page.close();
});

test('root replacement removes stale guides even while paused', async () => {
  const { page } = await open();
  await page.locator('main').evaluate(el => el.remove());
  await expect(page.locator('[data-wordglide]')).toHaveCount(0);
  await page.close();
});

test('includes headings inside article headers', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'dispose' });
  await page.locator('article').evaluate(el => {
    const title = el.querySelector('h1')!; const header = document.createElement('header');
    title.replaceWith(header); header.append(title);
  });
  await inject(tabId);
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('A'); expect(state.count).toBeGreaterThan(1000);
  await page.close();
});

test('indexes ten thousand words within the initialization budget', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'dispose' });
  await page.locator('main').evaluate(el => {
    el.replaceChildren();
    for (let i = 0; i < 200; i++) { const p = document.createElement('p'); p.textContent = Array(50).fill('reader').join(' '); el.append(p); }
  });
  const began = Date.now();
  await inject(tabId);
  const state = await command(tabId, { type: 'snapshot' });
  const elapsed = Date.now() - began;
  expect(state.count).toBe(10000); expect(elapsed).toBeLessThan(1000);
  console.log(`10,000-word initialization: ${elapsed}ms`);
  await page.close();
});

test('popup controls route through the worker to the article and persist settings', async () => {
  const { page, tabId } = await open();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  // A real action popup does not replace the active tab. Keep the article active
  // while driving the separate popup document through its DOM.
  await page.bringToFront();
  await popup.locator('[data-speed="10"]').evaluate((el: HTMLButtonElement) => el.click());
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).settings.wpm).toBe(260);
  const stored = await worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  expect(stored).toMatchObject({ wpm: 260 });
  await popup.close();
  await command(tabId, { type: 'play' });
  const initial = (await command(tabId, { type: 'snapshot' })).index;
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).index).toBeGreaterThan(initial);
  await page.close();
});

for (const mode of ['cursor', 'highlight', 'outline']) {
  test(`${mode} moves through intermediate positions on the same line`, async () => {
    const { page, tabId } = await open();
    await command(tabId, { type: 'pick-start' });
    const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
    await command(tabId, { type: 'pick-end' });
    const last = await point(page, '#first', 'with'); await page.mouse.click(last.x, last.y);
    await command(tabId, { type: 'settings', settings: { mode, wpm: 120, natural: false } });
    const selector = mode === 'cursor' ? '.marker' : '.fragment';
    const samples = page.evaluate(async selector => {
      const shadow = document.querySelector('[data-wordglide]')!.shadowRoot!;
      const points: number[] = []; const began = performance.now();
      while (performance.now() - began < 1650) {
        await new Promise(requestAnimationFrame);
        const el = shadow.querySelector(selector)!;
        points.push(new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
      }
      return points;
    }, selector);
    await command(tabId, { type: 'play' });
    const points = await samples;
    const movements = points.slice(1).map((x, i) => x - points[i]);
    // Two transitions must contain several distinct frames, not two teleports.
    expect(movements.filter(dx => dx > .1).length).toBeGreaterThan(6);
    expect(Math.min(...movements)).toBeGreaterThan(-.1);
    expect((await command(tabId, { type: 'snapshot' })).status).toBe('finished');
    await page.close();
  });
}

test('pause freezes an in-flight transition and resume never rewinds it', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'settings', settings: { wpm: 120, natural: false } });
  await command(tabId, { type: 'play' });
  await page.waitForFunction(() => document.querySelector('[data-wordglide]')!.shadowRoot!.querySelector('.word')!.textContent === 'reading');
  await command(tabId, { type: 'pause' });
  const x = () => page.locator('.marker').evaluate(el => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41);
  const frozen = await x(); await page.waitForTimeout(160); expect(await x()).toBeCloseTo(frozen, 1);
  await command(tabId, { type: 'play' });
  expect(await x()).toBeGreaterThanOrEqual(frozen - .1);
  await page.close();
});

test('cursor shape, size and thickness controls persist independently of WPM', async () => {
  const { page, tabId } = await open();
  await expect(page.locator('.marker')).toHaveAttribute('data-shape', 'hand');
  await page.locator('[data-shape="dot"]').filter({ has: page.locator('span') }).click();
  await page.getByRole('slider', { name: 'Cursor size', exact: true }).fill('30');
  let state = await command(tabId, { type: 'snapshot' });
  expect(state.settings).toMatchObject({ cursorShape: 'dot', cursorSize: 30, wpm: 250 });
  await expect(page.locator('.marker')).toHaveCSS('width', '30px');
  await expect(page.locator('.marker svg circle')).toHaveCount(1);
  await page.locator('button[data-shape="hand"]').click();
  await page.getByRole('slider', { name: 'Stroke thickness', exact: true }).fill('3.5');
  await expect(page.locator('.marker svg')).toHaveCSS('stroke-width', '3.5px');
  state = await command(tabId, { type: 'snapshot' }); expect(state.settings.wpm).toBe(250);
  await command(tabId, { type: 'dispose' });
  await inject(tabId);
  const restored = await command(tabId, { type: 'snapshot' });
  expect(restored.settings).toMatchObject({ cursorShape: 'hand', cursorSize: 30, thickness: 3.5 });
  await page.screenshot({ path: 'test-results/appearance.png' });
  await page.close();
});

test('the tutorial opens from ?, can be left, and never covers the controls by itself', async () => {
  const { page, tabId } = await open();
  await expect(page.locator('.welcome')).toBeHidden();
  await page.getByRole('button', { name: 'How to use WordGlide' }).click();
  await expect(page.getByRole('region', { name: 'Welcome to WordGlide' })).toBeVisible();
  await expect(page.locator('.intro-start')).toHaveText('Choose my start word');
  await page.screenshot({ path: 'test-results/welcome.png' });
  await page.locator('.intro-dismiss').click();
  await expect(page.locator('.welcome')).toBeHidden();
  await command(tabId, { type: 'play' });
  await expect(page.locator('[data-command="play"]')).toHaveText('Ⅱ Pause');
  await command(tabId, { type: 'pause' });
  await expect(page.locator('[data-command="play"]')).toHaveText('▶ Resume');
  await page.getByRole('button', { name: 'Expand reading controls' }).click();
  await page.getByRole('button', { name: 'How to use WordGlide' }).click();
  await expect(page.locator('.welcome')).toBeVisible();
  await page.locator('.practice summary').click();
  await expect(page.locator('.tour-next')).toBeDisabled();
  await page.locator('[data-tour-word="1"]').click();
  await page.locator('.tour-next').click();
  await expect(page.locator('.tour-next')).toBeDisabled();
  await page.getByRole('slider', { name: 'Practice words per minute' }).fill('300');
  await page.locator('.tour-next').click();
  await page.getByRole('button', { name: 'Play practice', exact: true }).click();
  await expect(page.locator('[data-tour-word="2"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Pause practice', exact: true }).click();
  await expect(page.locator('.tour-progress')).toHaveText('Practice complete');
  expect((await command(tabId, { type: 'snapshot' })).settings.wpm).toBe(250);
  await page.locator('.intro-start').click();
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('picking-start');
  await command(tabId, { type: 'dispose' });
  await inject(tabId);
  await expect(page.locator('.reader-controls')).toBeVisible();
  await expect(page.locator('.welcome')).toBeHidden();
  await page.close();
});

test('popup tutorial does not require page access and keeps existing preferences', async () => {
  await worker.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.local.set({ settings: { wpm: 320, mode: 'cursor', natural: false, autoScroll: true } }); });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await popup.getByRole('button', { name: 'How to use WordGlide' }).click();
  await expect(popup.locator('.welcome')).toBeVisible();
  await expect(popup.locator('.intro-start')).toHaveText('Choose my start word');
  await popup.locator('body').screenshot({ path: 'test-results/welcome-popup.png' });
  await popup.locator('.practice summary').click();
  await popup.locator('[data-tour-word="0"]').click();
  await popup.locator('.tour-next').click();
  await popup.getByRole('slider', { name: 'Practice words per minute' }).fill('300');
  await popup.locator('.tour-next').click();
  await popup.locator('.tour-play').click();
  await expect(popup.locator('[data-tour-word="1"]')).toHaveAttribute('aria-pressed', 'true');
  await popup.locator('.tour-play').click();
  await expect(popup.locator('.tour-progress')).toHaveText('Practice complete');
  await expect(popup.locator('#error')).toBeEmpty();
  await popup.locator('.intro-dismiss').click();
  await expect(popup.getByRole('spinbutton', { name: 'Words per minute' })).toHaveValue('320');
  await expect(popup.locator('button[data-shape="hand"]')).toHaveAttribute('aria-pressed', 'true');
  await popup.reload();
  await expect(popup.locator('.welcome')).toBeHidden();
  await popup.close();
});

test('dot sweeps from the leading edge, continues late in each word, and has a fading trail', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', wpm: 60, natural: false } });
  const x = () => page.locator('.marker').evaluate(el => el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2);
  const left = await x(); expect(left).toBeLessThan(first.x - 10);
  await command(tabId, { type: 'play' });
  await page.waitForTimeout(180); const early = await x();
  expect(early).toBeGreaterThan(left);
  await expect(page.locator('.trail-dot').first()).toBeAttached();
  await page.waitForTimeout(350); const middle = await x();
  await page.waitForTimeout(200); const late = await x();
  expect(middle).toBeGreaterThan(early + 5); expect(late).toBeGreaterThan(middle + 5);
  await page.screenshot({ path: 'test-results/dot-trail.png' });
  await command(tabId, { type: 'pause' }); const frozen = await x();
  await expect(page.locator('.trail-dot')).toHaveCount(0);
  await page.waitForTimeout(160); expect(await x()).toBeCloseTo(frozen, 1);
  await command(tabId, { type: 'play' }); expect(await x()).toBeGreaterThanOrEqual(frozen - 1);
  await page.close();
});

test('dot respects reduced motion and color selection survives reactivation', async () => {
  const { page, tabId } = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[data-color="blue"]').click();
  await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', wpm: 60, natural: false } });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(37, 99, 235)');
  const x = () => page.locator('.marker').evaluate(el => el.getBoundingClientRect().left);
  await command(tabId, { type: 'play' }); const first = await x();
  await page.waitForTimeout(250); expect(await x()).toBeCloseTo(first, 1);
  await expect(page.locator('.trail-dot')).toHaveCount(0);
  await command(tabId, { type: 'dispose' });
  await inject(tabId);
  expect((await command(tabId, { type: 'snapshot' })).settings.color).toBe('blue');
  await page.close();
});

test('highlight groups cover up to four words and retain per-word timing and inclusive end', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'pick-end' });
  const last = await point(page, '#first a', 'words'); await page.mouse.click(last.x, last.y);
  await page.locator('[data-mode="highlight"]').click();
  await page.getByRole('combobox', { name: 'Words at a time' }).selectOption('4');
  await command(tabId, { type: 'settings', settings: { wpm: 600, natural: false } });
  const linked = await point(page, '#first a', 'linked');
  const r = await page.locator('.fragment').first().boundingBox();
  expect(r!.x).toBeLessThan(first.x); expect(r!.x + r!.width).toBeGreaterThan(linked.x);
  expect(r!.x + r!.width).toBeLessThan(last.x);
  const initial = await command(tabId, { type: 'play' }); const began = Date.now();
  await page.waitForTimeout(230);
  expect((await command(tabId, { type: 'snapshot' })).index).toBe(initial.index);
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('finished');
  const finished = await command(tabId, { type: 'snapshot' });
  expect(finished.word).toBe('words'); expect(finished.index).toBe(finished.end);
  expect(Date.now() - began).toBeGreaterThanOrEqual(480);
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).toMatchObject({ groupSize: 4 });
  await page.close();
});

test('group sizes increase coverage and stop at paragraph boundaries', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  const widths: number[] = [];
  for (const groupSize of [1, 2, 3, 4]) {
    await command(tabId, { type: 'settings', settings: { mode: 'highlight', groupSize } });
    widths.push((await page.locator('.fragment').first().boundingBox())!.width);
  }
  expect(widths.every((w, i) => !i || w > widths[i - 1])).toBe(true);
  await page.screenshot({ path: 'test-results/group-highlight.png' });
  await command(tabId, { type: 'pick-start' });
  const last = await point(page, '#first', 'curiosity'); await page.mouse.click(last.x, last.y);
  await expect(page.locator('.fragment')).toHaveCount(1);
  expect((await page.locator('.fragment').boundingBox())!.height).toBeLessThan(40);
  await page.close();
});

test('dot line returns clear old trails without diagonal travel', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const last = await point(page, '#first', 'curiosity'); await page.mouse.click(last.x, last.y);
  await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', wpm: 120, natural: false } });
  const samples = page.evaluate(async () => {
    const shadow = document.querySelector('[data-wordglide]')!.shadowRoot!;
    const points: { y: number; trailY: number[] }[] = []; const began = performance.now();
    // A long word gets proportionally more time, so "curiosity" outlasts one base duration.
    while (performance.now() - began < 1500) {
      await new Promise(requestAnimationFrame);
      points.push({ y: shadow.querySelector('.marker')!.getBoundingClientRect().top, trailY: [...shadow.querySelectorAll('.trail-dot')].map(el => el.getBoundingClientRect().top) });
    }
    return points;
  });
  await command(tabId, { type: 'play' });
  const points = await samples;
  const changes = points.slice(1).map((p, i) => p.y - points[i].y).filter(d => Math.abs(d) > .1);
  expect(changes.length).toBe(1); expect(changes[0]).toBeGreaterThan(50);
  expect(points.every(p => p.trailY.every(y => Math.abs(y - p.y) < 12))).toBe(true);
  await page.close();
});

for (const cursorShape of ['hand', 'arrow']) {
  test(`${cursorShape} keeps gliding throughout the word and resumes in place`, async () => {
    const { page, tabId } = await open();
    await command(tabId, { type: 'pick-start' });
    const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
    await command(tabId, { type: 'settings', settings: { cursorShape, wpm: 60, natural: false } });
    const x = () => page.locator('.marker').evaluate(el => el.getBoundingClientRect().left);
    await command(tabId, { type: 'play' });
    await page.waitForTimeout(200); const early = await x();
    await page.waitForTimeout(250); const middle = await x();
    await page.waitForTimeout(250); const late = await x();
    expect(middle).toBeGreaterThan(early + 5); expect(late).toBeGreaterThan(middle + 5);
    await command(tabId, { type: 'pause' }); const frozen = await x();
    await page.waitForTimeout(120); expect(await x()).toBeCloseTo(frozen, 1);
    await command(tabId, { type: 'play' }); expect(await x()).toBeGreaterThanOrEqual(frozen - 1);
    await expect(page.locator('.trail-dot')).toHaveCount(0);
    await page.close();
  });
}

test('dot edge stays close to text at every size and controls fit a small panel', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  const bottom = await page.locator('#first').evaluate(el => {
    const range = document.createRange(); range.setStart(el.firstChild!, 0); range.setEnd(el.firstChild!, 5);
    return range.getBoundingClientRect().bottom;
  });
  for (const cursorSize of [1, 12, 30]) {
    await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', cursorSize } });
    const box = (await page.locator('.marker').boundingBox())!;
    const visibleTop = box.y;
    expect(visibleTop - bottom).toBeCloseTo(1, 1);
  }
  await command(tabId, { type: 'settings', settings: { cursorShape: 'hand', cursorSize: 24 } });
  const panel = (await page.locator('.shell').boundingBox())!;
  expect(panel.width).toBeLessThanOrEqual(280); expect(panel.height).toBeLessThan(520);
  await expect(page.getByRole('button', { name: 'Set end word' })).toBeInViewport();
  await page.screenshot({ path: 'test-results/compact-controls.png' });
  await page.close();
});

test('on-page tutorial teaches actual selection and Space pause/resume and Escape', async () => {
  const { page, tabId } = await open();
  await page.getByRole('button', { name: 'How to use WordGlide' }).click();
  await page.locator('.tour-current').click();
  await expect(page.locator('.page-tour-title')).toHaveText('Tutorial · 1/5');
  const tourBox = (await page.locator('.page-tour').boundingBox())!;
  expect(tourBox.y).toBe(12); expect(tourBox.x + tourBox.width / 2).toBeCloseTo(640, 0);
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await expect(page.locator('.page-tour-title')).toHaveText('Tutorial · 2/5');
  await expect(page.locator('.speed')).toHaveClass(/tour-target/);
  await page.getByRole('spinbutton', { name: 'Words per minute' }).fill('200');
  await page.keyboard.press('Enter');
  await expect(page.locator('.page-tour-title')).toHaveText('Tutorial · 3/5');
  for (const [key, step, status] of [['Space', '4', 'playing'], ['Space', '5', 'paused']] as const) {
    await page.keyboard.press(key);
    await expect(page.locator('.page-tour-title')).toHaveText(`Tutorial · ${step}/5`);
    expect((await command(tabId, { type: 'snapshot' })).status).toBe(status);
  }
  await page.keyboard.press('Space');
  await expect(page.locator('.page-tour-title')).toHaveText('You’re ready');
  await page.keyboard.press('Escape');
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('paused');
  await page.screenshot({ path: 'test-results/on-page-tour.png' });
  await page.locator('.page-tour').getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.locator('.page-tour')).toBeHidden();
  await page.close();
});

test('example blog opens only after consent and waits for extension activation', async () => {
  const { page } = await open();
  await page.getByRole('button', { name: 'How to use WordGlide' }).click();
  const url = 'https://quospiculum250256.substack.com/p/what-happens-when-you-pay-over-lightning';
  // Offline stand-in: verify tab opening without contacting an external site.
  await context.route(url, route => route.fulfill({ contentType: 'text/html', body: '<p>Example article</p>' }));
  const before = context.pages().length;
  await expect(page.locator('.tour-example')).toBeVisible();
  expect(context.pages().length).toBe(before);
  const opened = context.waitForEvent('page');
  await page.locator('.tour-example').click();
  const blog = await opened;
  await expect(blog).toHaveURL(url);
  await expect(blog.locator('[data-wordglide]')).toHaveCount(0);
  await expect.poll(async () => await worker.evaluate(async () => (await chrome.storage.session.get('tutorialTab')).tutorialTab)).toEqual(expect.any(Number));
  await blog.close(); await page.close(); await context.unroute(url);
});

test('auto-scroll uses many intermediate positions with gentle start and stop', async () => {
  const { page, tabId } = await open();
  await page.locator('#p8').scrollIntoViewIfNeeded();
  await command(tabId, { type: 'pick-start' });
  const target = await point(page, '#p8', 'Reading'); await page.mouse.click(target.x, target.y);
  // Wait for this scroll's event to be delivered before playing: arriving after play,
  // it reads as the page moving on its own and pauses playback (seen on CI runners).
  await page.evaluate(() => new Promise<void>(resolve => { addEventListener('scroll', () => resolve(), { once: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }));
  const samples = page.evaluate(async () => {
    const positions: number[] = []; const began = performance.now();
    while (performance.now() - began < 2300) { await new Promise(requestAnimationFrame); positions.push(scrollY); }
    return positions;
  });
  await command(tabId, { type: 'settings', settings: { wpm: 60 } });
  await command(tabId, { type: 'play' });
  const positions = await samples;
  const deltas = positions.slice(1).map((y, i) => y - positions[i]).filter(d => d > 0);
  expect(deltas.length).toBeGreaterThan(25);
  expect(deltas[0]).toBeLessThan(Math.max(...deltas) / 3);
  expect(deltas.at(-1)!).toBeLessThan(Math.max(...deltas) / 3);
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await page.close();
});

test('popup starts a pending on-page tutorial and hands focus back to the article', async () => {
  const { page, tabId } = await open();
  await worker.evaluate(async id => { await chrome.storage.session.set({ tutorialTab: id }); }, tabId);
  await command(tabId, { type: 'dispose' });
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await page.bringToFront();
  const closed = popup.waitForEvent('close');
  await popup.locator('.tour-current').evaluate((el: HTMLButtonElement) => el.click());
  await closed;
  await expect(page.locator('.page-tour-title')).toHaveText('Tutorial · 1/5');
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('picking-start');
  expect(await worker.evaluate(async () => (await chrome.storage.session.get('tutorialTab')).tutorialTab)).toBeUndefined();
  await page.locator('.page-tour').getByRole('button', { name: 'Exit tutorial' }).click();
  await expect(page.locator('.page-tour')).toBeHidden();
  await page.close();
});

test('automatic color follows article backgrounds while manual color persists', async () => {
  const { page, tabId } = await open();
  await expect(page.locator('[data-color="auto"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(56, 108, 70)');
  await page.evaluate(() => { document.body.style.backgroundColor = '#111'; document.body.style.color = '#eee'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(183, 245, 139)');
  await page.locator('[data-color="blue"]').click();
  await page.evaluate(() => { document.body.style.backgroundColor = '#fff'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(37, 99, 235)');
  await command(tabId, { type: 'dispose' });
  await inject(tabId);
  await expect(page.locator('[data-color="blue"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-color="auto"]').click();
  await page.evaluate(() => { document.body.style.backgroundColor = '#111'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(183, 245, 139)');
  await page.evaluate(() => { document.querySelector('article')!.style.backgroundColor = '#fff'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(56, 108, 70)');
  await page.screenshot({ path: 'test-results/auto-color.png' });
  await page.close();
});

test('circular translucent control drags without opening and expanded controls also drag', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'settings', settings: { wpm: 60 } });
  await command(tabId, { type: 'play' });
  const handle = page.getByRole('button', { name: 'Expand reading controls' });
  await expect(handle).toHaveText('↗'); await expect(handle).toHaveCSS('opacity', '0.65');
  const first = (await handle.boundingBox())!;
  expect(first.width).toBe(40); expect(first.height).toBe(40);
  await page.mouse.move(first.x + 20, first.y + 20); await page.mouse.down();
  await page.mouse.move(first.x - 160, first.y - 150, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('.shell')).toHaveClass(/collapsed/);
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  const moved = (await handle.boundingBox())!; expect(moved.x).toBeLessThan(first.x - 100);
  await handle.click();
  await expect(page.locator('.shell')).not.toHaveClass(/collapsed/);
  const grip = (await page.getByRole('button', { name: 'Move reading controls' }).boundingBox())!;
  const before = (await page.locator('.shell').boundingBox())!;
  await page.mouse.move(grip.x + 20, grip.y + 10); await page.mouse.down();
  await page.mouse.move(grip.x - 80, grip.y - 60, { steps: 8 }); await page.mouse.up();
  expect((await page.locator('.shell').boundingBox())!.x).toBeLessThan(before.x - 50);
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('toolbarPosition')).toolbarPosition)).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
  await page.close();
});

test('popup hides and restores the controls without removing the guide', async () => {
  const { page, tabId } = await open();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  await page.bringToFront();
  const visibility = popup.getByRole('checkbox', { name: 'Show page controls' });
  await visibility.evaluate((el: HTMLInputElement) => el.click());
  await expect(page.locator('.shell')).toBeHidden();
  await command(tabId, { type: 'play' });
  await expect(page.locator('.marker')).toBeVisible();
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await visibility.evaluate((el: HTMLInputElement) => el.click());
  await expect(page.locator('.shell')).toBeVisible();
  await expect(visibility).toBeChecked();
  await popup.close(); await page.close();
});

test('new lines get a short settling pause before the cursor sweeps again', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const last = await point(page, '#first', 'curiosity'); await page.mouse.click(last.x, last.y);
  await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', wpm: 120, natural: false } });
  await command(tabId, { type: 'play' });
  await page.waitForFunction(() => document.querySelector('[data-wordglide]')!.shadowRoot!.querySelector('.word')!.textContent === 'Reading');
  const x = () => page.locator('.marker').evaluate(el => el.getBoundingClientRect().left);
  const first = await x();
  await page.waitForTimeout(60); expect(await x()).toBeCloseTo(first, 1);
  await page.waitForTimeout(180); expect(await x()).toBeGreaterThan(first + 2);
  await page.close();
});

test('a saved toolbar position still steps aside for the words being read', async () => {
  const { page, tabId } = await open();
  const linked = await point(page, '#first', 'linked');
  await command(tabId, { type: 'dispose' });
  await worker.evaluate(async position => { await chrome.storage.local.set({ toolbarPosition: position }); }, { x: linked.x - 20, y: linked.y - 20 });
  await inject(tabId);
  await expect(page.locator('.position')).not.toHaveText('No passage selected');
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#first', 'Start'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'pick-end' });
  const last = await point(page, '#first', 'curiosity'); await page.mouse.click(last.x, last.y);
  await command(tabId, { type: 'settings', settings: { wpm: 600, natural: false } });
  await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).status).toBe('finished');
  const box = (await page.locator('.shell').boundingBox())!;
  const covers = linked.x >= box.x && linked.x <= box.x + box.width && linked.y >= box.y && linked.y <= box.y + box.height;
  expect(covers).toBe(false);
  await page.close();
});
test('picking survives a page update, and an empty area keeps area picking open', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  await page.locator('#p2').evaluate(el => el.append(document.createTextNode(' An added sentence.')));
  await page.waitForTimeout(400);
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('picking-start');
  await expect(page.locator('.hint')).toBeVisible();
  const p = await point(page, '#first', 'with'); await page.mouse.click(p.x, p.y);
  expect((await command(tabId, { type: 'snapshot' })).word).toBe('with');
  await page.evaluate(() => { const empty = document.createElement('div'); empty.id = 'empty'; empty.style.cssText = 'height:80px;width:300px;margin:20px'; document.body.prepend(empty); });
  await command(tabId, { type: 'pick-area' });
  await page.locator('#empty').click();
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('picking-area');
  await expect(page.locator('.hint')).toContainText('No readable prose');
  await page.close();
});
test('a clamped WPM entry shows the real speed, and hash changes keep the reader', async () => {
  const { page, tabId } = await open();
  const wpm = page.getByRole('spinbutton', { name: 'Words per minute' });
  await wpm.fill('5000'); await wpm.press('Enter');
  expect((await command(tabId, { type: 'snapshot' })).settings.wpm).toBe(1000);
  await expect(wpm).toHaveValue('1000'); await expect(wpm).toBeFocused();
  await command(tabId, { type: 'settings', settings: { wpm: 120 } });
  await command(tabId, { type: 'play' });
  await page.evaluate(() => { history.replaceState(null, '', '#section-2'); location.hash = 'section-3'; });
  await page.waitForTimeout(300);
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await page.close();
});
test('Space on a focused page button activates the button, not the reader', async () => {
  const { page, tabId } = await open();
  await page.evaluate(() => { const b = document.createElement('button'); b.id = 'page-button'; b.textContent = 'Like'; b.onclick = () => { b.dataset.clicked = 'yes'; }; document.body.prepend(b); b.focus(); });
  await page.keyboard.press('Space');
  await expect(page.locator('#page-button')).toHaveAttribute('data-clicked', 'yes');
  expect((await command(tabId, { type: 'snapshot' })).status).not.toBe('playing');
  await page.close();
});
test('automatic color reads oklch and other non-rgb backgrounds', async () => {
  const { page } = await open();
  await page.evaluate(() => { document.body.style.backgroundColor = 'oklch(0.2 0.02 250)'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(183, 245, 139)');
  await page.evaluate(() => { document.body.style.backgroundColor = 'lab(96 0 5)'; });
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(56, 108, 70)');
  await page.close();
});
test('the dot keeps an even speed across short and long words', async () => {
  const { page, tabId } = await open();
  await command(tabId, { type: 'pick-start' });
  const first = await point(page, '#p0', 'Reading'); await page.mouse.click(first.x, first.y);
  await command(tabId, { type: 'settings', settings: { cursorShape: 'dot', wpm: 250, natural: false } });
  const samples = page.evaluate(() => new Promise<number[][]>(done => {
    const marker = document.querySelector('[data-wordglide]')!.shadowRoot!.querySelector<HTMLElement>('.marker')!;
    const out: number[][] = [];
    const observer = new MutationObserver(() => {
      const m = /translate3d\(([-\d.]+)px, ?([-\d.]+)px/.exec(marker.style.transform);
      if (m) out.push([document.timeline.currentTime as number, +m[1], +m[2]]);
    });
    observer.observe(marker, { attributes: true, attributeFilter: ['style'] });
    setTimeout(() => { observer.disconnect(); done(out); }, 2500);
  }));
  await command(tabId, { type: 'play' });
  const frames = (await samples).filter((p, i, all) => all[i + 1]?.[0] !== p[0]);
  const speeds = frames.slice(1).map((p, i) => Math.abs(p[2] - frames[i][2]) > 1 || p[0] <= frames[i][0] ? NaN : (p[1] - frames[i][1]) / (p[0] - frames[i][0]));
  const moving = speeds.filter(v => v > 0).sort((a, b) => a - b);
  const mean = moving.reduce((a, b) => a + b, 0) / moving.length;
  const steady = (v: number) => v > .3 * mean;  // excludes the new-line settling hold
  const jumps = speeds.slice(1).flatMap((v, i) => steady(v) && steady(speeds[i]) ? [Math.abs(v - speeds[i]) / mean] : []).sort((a, b) => a - b);
  expect(moving.length).toBeGreaterThan(60);
  expect(moving[Math.floor(moving.length * .1)] / mean).toBeGreaterThan(.6);
  expect(moving[Math.floor(moving.length * .9)] / mean).toBeLessThan(1.5);
  expect(jumps[Math.floor(jumps.length * .95)]).toBeLessThan(.12);
  await page.close();
});

const pointer = (page: Page) => page.locator('.pointer');
test('opening selects the page, points at the title, and one Space starts reading', async () => {
  const { page, tabId } = await open();
  const state = await command(tabId, { type: 'snapshot' });
  expect(state).toMatchObject({ status: 'ready', word: 'A', index: 0, start: 0, end: state.count - 1 });
  await expect(pointer(page)).toBeVisible();
  await expect(page.locator('.pointer-label')).toHaveText('Press Space to start reading');
  await page.waitForTimeout(700); await page.screenshot({ path: 'test-results/pointer-drawing.png' });
  // The moving end of the line lands on the word, and the ring sits around it.
  const word = await point(page, 'h1', 'A');
  await expect.poll(async () => {
    const box = (await page.locator('.pointer-head').boundingBox())!;
    return Math.hypot(box.x + box.width / 2 - word.x, box.y + box.height / 2 - word.y);
  }).toBeLessThan(45);
  const ring = (await page.locator('.pointer-ring').boundingBox())!;
  expect(ring.x).toBeLessThan(word.x); expect(ring.x + ring.width).toBeGreaterThan(word.x);
  await page.waitForTimeout(500); await page.screenshot({ path: 'test-results/pointer-landed.png' });
  await expect(page.locator('.pointer-line')).toHaveCSS('opacity', '0');
  await page.keyboard.press('Space');
  await expect(pointer(page)).toBeHidden();
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await page.close();
});
test('the start word can still be changed, and picking ends the pointer', async () => {
  const { page, tabId } = await open();
  await page.getByRole('button', { name: 'Set start word' }).click();
  await expect(pointer(page)).toBeHidden();
  const p = await point(page, '#first', 'with'); await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Space');
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.status).toBe('playing'); expect(state.start).toBeGreaterThan(0); expect(state.word).toBe('with');
  await page.close();
});
test('a reader who has scrolled starts from the paragraph in view, not back at the top', async () => {
  const { page, tabId } = await open(page => page.locator('#p9').evaluate(el => scrollTo(0, el.getBoundingClientRect().top + scrollY - 100)));
  const before = await page.evaluate(() => scrollY), p9 = await point(page, '#p9', 'Reading');
  await expect(page.locator('.pointer-ring')).toBeVisible();
  const ring = (await page.locator('.pointer-ring').boundingBox())!;
  expect(Math.abs(ring.y + ring.height / 2 - p9.y)).toBeLessThan(4);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  // An end picked nearby keeps that place.
  const index = (await command(tabId, { type: 'snapshot' })).index;
  await command(tabId, { type: 'pick-end' });
  const p10 = await point(page, '#p10', 'conversation'); await page.mouse.click(p10.x, p10.y);
  expect(await command(tabId, { type: 'snapshot' })).toMatchObject({ index, start: index });
  await page.close();
});
test('a title below the fold is scrolled to, and Space during that scroll still plays', async () => {
  const prepare = (page: Page) => page.evaluate(() => { const hero = document.createElement('div'); hero.style.height = '1800px'; document.querySelector('main')!.before(hero); });
  const { page } = await open(prepare);
  await expect(page.locator('.pointer')).toBeVisible();
  await expect(page.locator('h1')).toBeInViewport();
  await page.close();
  const early = await open(prepare);
  await expect.poll(() => early.page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await early.page.keyboard.press('Space');
  await early.page.waitForTimeout(1500);
  expect((await command(early.tabId, { type: 'snapshot' })).status).toBe('playing');
  await early.page.close();
});
test('reduced motion shows the word and the label without a drawn line', async () => {
  const { page } = await open(page => page.emulateMedia({ reducedMotion: 'reduce' }));
  await expect(page.locator('.pointer-label')).toBeVisible(); await expect(page.locator('.pointer-ring')).toBeVisible();
  await expect(page.locator('.pointer-line')).toBeHidden();
  expect(await page.locator('.pointer').evaluate(el => el.getAnimations({ subtree: true }).filter(a => (a.effect as KeyframeEffect).target instanceof SVGElement).length)).toBe(0);
  await page.close();
});
test('Space works even when the page had focused its own search box', async () => {
  const { page, tabId } = await open(page => page.evaluate(() => { const i = document.createElement('input'); document.body.prepend(i); i.focus(); }));
  await page.keyboard.press('Space');
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await page.close();
});
const filler = 'The quiet part of the morning is the best time to read something long and slow. '.repeat(6);
for (const [name, body, first] of [
  ['plain divs', `<div id="menu"><a href="#">Home</a> <a href="#">About</a></div><div id="wrap"><div class="content"><h1>Morning pages</h1><div>${filler}</div><div>${filler}</div></div></div>`, 'Morning'],
  ['a table layout', `<table><tr><td width="80"><a href="#">Menu</a></td><td><font>${filler}<br><br>${filler}</font></td></tr></table>`, 'The'],
  ['bare paragraphs', `<h1>Bare page</h1><p>${filler}</p><p>${filler}</p>`, 'Bare'],
  ['a teaser card beside the text', `<article><h3>Teaser</h3><p>${filler.slice(0, 90)}</p></article><div class="story"><h1>Real story</h1>${`<p>${filler}</p>`.repeat(4)}</div>`, 'Real'],
]) test(`finds the text by itself in ${name}`, async () => {
  const { page, tabId } = await open(page => page.evaluate(html => { document.body.innerHTML = html; }, body));
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.status).toBe('ready'); expect(state.word).toBe(first); expect(state.count).toBeGreaterThan(150);
  await page.close();
});
test('the real toolbar popup activates the page and closes itself', async () => {
  const { page, tabId } = await open(); await command(tabId, { type: 'dispose' });
  await expect(page.locator('[data-wordglide]')).toHaveCount(0);
  await page.bringToFront();
  await worker.evaluate(() => (chrome.action as unknown as { openPopup(): Promise<void> }).openPopup());
  await expect(page.locator('.pointer')).toBeVisible();
  await expect.poll(() => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['POPUP' as chrome.runtime.ContextType] })).length)).toBe(0);
  await page.keyboard.press('Space');
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await page.close();
});

test('outline groups words like highlight, and the highlight color can be changed', async () => {
  const { page, tabId } = await open();
  await page.locator('[data-mode="cursor"]').click();
  await expect(page.locator('.group-option')).toBeHidden(); await expect(page.locator('.highlight-colors')).toBeHidden();
  await page.locator('[data-mode="outline"]').click();
  await expect(page.locator('.highlight-colors')).toBeHidden();
  const one = (await page.locator('.fragment.outline').boundingBox())!.width;
  await page.getByRole('combobox', { name: 'Words at a time' }).selectOption('3');
  expect((await page.locator('.fragment.outline').boundingBox())!.width).toBeGreaterThan(one * 2);
  await page.screenshot({ path: 'test-results/outline-group.png' });
  await command(tabId, { type: 'settings', settings: { wpm: 600, natural: false } });
  await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).index).toBeGreaterThanOrEqual(3);
  await command(tabId, { type: 'pause' });
  await page.getByRole('button', { name: 'Expand reading controls' }).click();
  await page.locator('[data-mode="highlight"]').click();
  await expect(page.locator('.fragment').first()).toHaveCSS('background-color', 'rgba(237, 201, 97, 0.333)');
  await page.locator('[data-highlight="blue"]').click();
  await expect(page.locator('.fragment').first()).toHaveCSS('background-color', 'rgba(90, 169, 247, 0.333)');
  await expect(page.locator('[data-highlight="blue"]')).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/highlight-blue.png' });
  await command(tabId, { type: 'dispose' }); await inject(tabId);
  expect((await command(tabId, { type: 'snapshot' })).settings).toMatchObject({ highlightColor: 'blue', groupSize: 3 });
  await page.close();
});
// The rendered color at a point: a filter does not show in computed styles.
async function pixel(page: Page, x: number, y: number) {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  return worker.evaluate(async png => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(1, 1).getContext('2d')!; canvas.drawImage(bitmap, 0, 0);
    return [...canvas.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png);
}
test('dark page darkens a light article, keeps pictures and controls as they are, and undoes itself', async () => {
  // A skin tone. The filters clip fully saturated colors, so a pure red comes back a little off.
  const { page, tabId } = await open(page => page.evaluate(async () => {
    const paint = document.createElement('canvas'); paint.width = paint.height = 4;
    const ink = paint.getContext('2d')!; ink.fillStyle = 'rgb(196,140,110)'; ink.fillRect(0, 0, 4, 4);
    const i = document.createElement('img'); i.src = paint.toDataURL(); i.style.cssText = 'position:absolute;left:0;top:300px;width:100px;height:100px';
    document.body.append(i); await i.decode();
  }));
  const panel = (await page.locator('.shell').boundingBox())!;
  const at = { page: [200, 500], image: [50, 350], panel: [panel.x + 130, panel.y + 60] } as const;
  const light = { image: await pixel(page, ...at.image), panel: await pixel(page, ...at.panel), header: (await page.locator('header').boundingBox())! };
  const html = await page.evaluate(() => document.documentElement.outerHTML.split('<head')[0]);
  await page.getByRole('checkbox', { name: 'Dark page' }).click();
  expect(Math.max(...await pixel(page, ...at.page))).toBeLessThan(50);
  expect(await pixel(page, ...at.panel)).toEqual(light.panel);
  (await pixel(page, ...at.image)).forEach((v, i) => expect(Math.abs(v - light.image[i])).toBeLessThan(25));
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(183, 245, 139)');
  await page.screenshot({ path: 'test-results/dark-page.png' });
  // The filter must not unstick the page's own header, or move the guide off its word.
  await page.evaluate(() => new Promise<void>(resolve => { addEventListener('scroll', () => resolve(), { once: true }); window.scrollTo({ top: 900, behavior: 'instant' }); }));
  expect((await page.locator('header').boundingBox())!.y).toBe(0);
  await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).index).toBeGreaterThan(1);
  await command(tabId, { type: 'dispose' });
  expect(await page.evaluate(() => document.documentElement.outerHTML.split('<head')[0])).toBe(html);
  expect(Math.min(...await pixel(page, ...at.page))).toBeGreaterThan(200);
  await inject(tabId);
  await expect.poll(async () => Math.max(...await pixel(page, ...at.page))).toBeLessThan(50);
  await page.close();
});
test('a page that is already dark is left alone, and one that turns dark is not inverted', async () => {
  const { page, tabId } = await open(page => page.evaluate(() => { document.body.style.background = '#111'; }));
  await expect(page.getByRole('checkbox', { name: 'Dark page (already dark)' })).toBeDisabled();
  await command(tabId, { type: 'settings', settings: { darkPage: true } });
  await expect(page.locator('html')).not.toHaveAttribute('data-wordglide-dark');
  await page.evaluate(() => { document.body.style.background = '#fff'; });
  await expect(page.locator('html')).toHaveAttribute('data-wordglide-dark');
  await page.evaluate(() => { document.body.style.background = '#111'; });
  await expect(page.locator('html')).not.toHaveAttribute('data-wordglide-dark');
  await page.close();
});

// Regressions from the 0.8.0 review.
const html = (body: string, css = '') => (page: Page) => page.evaluate(({ body, css }) => { document.head.querySelector('style')!.textContent = css; document.body.innerHTML = body; }, { body, css });
const status = async (tabId: number) => (await command(tabId, { type: 'snapshot' })).status;
test('a page whose body has its own overflow still scrolls while reading', async () => {
  const { page, tabId } = await open(html(`<main><h1>Tall body</h1>${`<p>${filler}</p>`.repeat(30)}</main>`, 'html,body{height:100%;margin:0}body{overflow-x:hidden}p{font-size:22px}'));
  await command(tabId, { type: 'pick-start' });
  await page.evaluate(() => document.querySelectorAll('p')[3].scrollIntoView({ block: 'end', behavior: 'instant' })); await page.waitForTimeout(100);
  const p = await page.locator('p').nth(3).boundingBox(); await page.mouse.click(p!.x + 20, p!.y + p!.height - 14);
  const before = await page.evaluate(() => scrollY);
  await command(tabId, { type: 'settings', settings: { wpm: 1000, natural: false } }); await command(tabId, { type: 'play' });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 100);
  expect(await status(tabId)).toBe('playing');
  await page.close();
});
test('text the browser never draws is passed over', async () => {
  const { page, tabId } = await open(html(`<article><h1>Media</h1><p>One two</p><video>Your browser does not support video</video><div id="shadow">Never slotted words</div><p>${filler}</p></article>`));
  await command(tabId, { type: 'dispose' });
  await page.evaluate(() => { document.querySelector('#shadow')!.attachShadow({ mode: 'open' }).innerHTML = '<b></b>'; }); await inject(tabId);
  await command(tabId, { type: 'settings', settings: { wpm: 1000, natural: false } }); await command(tabId, { type: 'play' });
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).index).toBeGreaterThan(9);
  expect(await status(tabId)).toBe('playing');
  await page.close();
});
test('edits to the last line keep the place, and text that arrives later is read too', async () => {
  const { page, tabId } = await open(html(`<article><h1>Live</h1><p>${filler}</p><p id="time">Updated 5 minutes ago</p></article>`));
  for (let i = 0; i < 4; i++) await command(tabId, { type: 'step', delta: 1 });
  await page.evaluate(() => { document.querySelector('#time')!.textContent = 'Updated 6 minutes ago'; }); await page.waitForTimeout(400);
  expect(await command(tabId, { type: 'snapshot' })).toMatchObject({ index: 4, status: 'paused' });
  await page.evaluate(text => { document.querySelector('article')!.insertAdjacentHTML('beforeend', `<p>${text}</p>`); }, filler); await page.waitForTimeout(400);
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.index).toBe(4); expect(state.end).toBe(state.count - 1); expect(state.count).toBeGreaterThan(180);
  await page.close();
});
test('a heading hidden from sight is not the start word', async () => {
  for (const css of ['position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)', 'position:absolute;left:-9999px']) {
    const { page, tabId } = await open(html(`<main><h1 style="${css}">Secret title</h1><p>${filler}</p><p>${filler}</p></main>`));
    expect((await command(tabId, { type: 'snapshot' })).word).toBe('The');
    await page.close();
  }
});
test('opening below the text starts at its end, not back at the top', async () => {
  const { page } = await open(async page => { await html(`<main><h1>Top</h1>${`<p>${filler}</p>`.repeat(8)}</main><footer style="height:1800px">Footer</footer>`)(page); await page.evaluate(() => scrollTo(0, 99999)); });
  await expect(page.locator('.pointer')).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await page.close();
});
test('expanding the panel after it stepped aside keeps it on screen', async () => {
  const { page, tabId } = await open(html(`<main style="margin-left:900px"><h1 style="margin-top:500px">Right side</h1><p>${filler}</p></main>`));
  await expect(page.locator('.shell')).toHaveClass(/collapsed/);
  await page.getByRole('button', { name: 'Expand reading controls' }).click();
  const box = (await page.locator('.shell').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(1280); expect(box.y + box.height).toBeLessThanOrEqual(800);
  await command(tabId, { type: 'dispose' }); await page.close();
});
test('Space presses a keyboard-focused control, and plays after a mouse click', async () => {
  const { page, tabId } = await open();
  await page.locator('[data-mode="highlight"]').click();
  await page.locator('[data-highlight="orange"]').click();
  await page.keyboard.press('Tab'); await page.keyboard.press('Space');
  expect((await command(tabId, { type: 'snapshot' })).settings.highlightColor).toBe('purple'); expect(await status(tabId)).not.toBe('playing');
  await page.getByRole('checkbox', { name: 'Dark page' }).click(); await page.keyboard.press('Space');
  expect(await command(tabId, { type: 'snapshot' })).toMatchObject({ status: 'playing', settings: { darkPage: true } });
  await page.close();
});
test('page scripts cannot press the controls', async () => {
  const { page, tabId } = await open(); const before = context.pages().length;
  await page.evaluate(() => { const root = document.querySelector('[data-wordglide]')!.shadowRoot!; for (const el of root.querySelectorAll<HTMLElement>('.tour-example,[data-setting="darkPage"],.close')) el.click(); });
  await page.waitForTimeout(200);
  expect(context.pages().length).toBe(before);
  expect((await command(tabId, { type: 'snapshot' })).settings.darkPage).toBe(false);
  await page.close();
});
test('a setting saved in one tab survives a change in another', async () => {
  const a = await open(); const page = await context.newPage(); await page.goto(base + '/?b');
  const b = await worker.evaluate(async () => (await chrome.tabs.query({})).find(t => t.url?.endsWith('/?b'))!.id!); await inject(b);
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
  await command(b, { type: 'settings', settings: { highlightColor: 'pink' } });
  await expect.poll(stored).toMatchObject({ highlightColor: 'pink' });
  await command(a.tabId, { type: 'settings', settings: { wpm: 320 } });
  await expect.poll(stored).toMatchObject({ highlightColor: 'pink', wpm: 320 });
  await page.close(); await a.page.close();
});
test('dark page settles, and follows a page theme however it is switched', async () => {
  const { page, tabId } = await open(html(`<h1>Themes</h1><p>${filler}</p><p>${filler}</p>`, 'html{background:#fff;color:#111;transition:background-color .3s}html[data-bs-theme=dark]{background:#111;color:#eee}body.dim{background:#111;color:#eee;transition:background-color .5s}'));
  await page.getByRole('checkbox', { name: 'Dark page' }).click();
  const dark = page.locator('html[data-wordglide-dark]'); await expect(dark).toHaveCount(1); await page.waitForTimeout(500);
  expect(await page.evaluate(() => new Promise<number>(done => { let n = 0; new MutationObserver(r => { n += r.length; }).observe(document.documentElement, { attributes: true, childList: true, subtree: true }); setTimeout(() => done(n), 1000); }))).toBe(0);
  await page.evaluate(() => document.documentElement.setAttribute('data-bs-theme', 'dark')); await expect(dark).toHaveCount(0);
  await page.evaluate(() => document.documentElement.removeAttribute('data-bs-theme')); await expect(dark).toHaveCount(1);
  await page.evaluate(() => document.body.classList.add('dim')); await expect(dark).toHaveCount(0);
  await command(tabId, { type: 'dispose' }); await page.close();
});
test('a dark gradient counts as dark, and see-through embeds stay readable', async () => {
  const gradient = await open(html(`<h1>Night</h1><p>${filler}</p>`, 'body{background:linear-gradient(#111,#222);color:#eee}'));
  await expect(gradient.page.getByRole('checkbox', { name: 'Dark page (already dark)' })).toBeDisabled(); await gradient.page.close();
  const { page } = await open(html(`<h1>Embed</h1><p>${filler}</p><iframe style="position:absolute;left:700px;top:10px;width:200px;height:100px;border:0" srcdoc="Comments"></iframe>`, 'p{width:400px}'));
  await page.getByRole('checkbox', { name: 'Dark page' }).click();
  expect(Math.min(...await pixel(page, 850, 80))).toBeGreaterThan(200);
  await page.close();
});
async function realPopup(page: Page) {
  await page.bringToFront();
  await worker.evaluate(() => (chrome.action as unknown as { openPopup(): Promise<void> }).openPopup());
}
const popups = () => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['POPUP' as chrome.runtime.ContextType] })).length);
test('the popup stays open to explain a page without text, and does not wait for a slow page', async () => {
  const empty = await context.newPage(); await empty.goto(base + '/empty'); await empty.evaluate(() => { document.body.innerHTML = ''; });
  await realPopup(empty); await expect(empty.locator('[data-wordglide]')).toBeAttached(); await empty.waitForTimeout(500);
  expect(await popups()).toBe(1); await empty.close();
  const slow = await context.newPage(); await slow.goto(base + '/slow', { waitUntil: 'commit' }); await expect(slow.locator('h1')).toBeVisible();
  await realPopup(slow);
  await expect(slow.locator('.pointer')).toBeVisible({ timeout: 4500 }); await expect.poll(popups).toBe(0);
  await slow.close();
});

test('a rating is asked for at a pause on the third use, and never again once answered', async () => {
  const visit = async (rating: object) => {
    const opened = await open(); await worker.evaluate(rating => chrome.storage.local.set({ rating }), rating);
    await command(opened.tabId, { type: 'settings', settings: { wpm: 1000, natural: false, mode: 'highlight', groupSize: 4 } });
    await opened.page.keyboard.press('Space');
    await expect.poll(async () => (await command(opened.tabId, { type: 'snapshot' })).index, { timeout: 12000 }).toBeGreaterThan(54);
    await expect(opened.page.locator('.rate')).toBeHidden();
    await opened.page.keyboard.press('Space'); await opened.page.waitForTimeout(900);
    return opened;
  };
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get('rating')).rating);
  const second = await visit({ uses: 1 });
  await expect(second.page.locator('.rate')).toBeHidden(); expect(await stored()).toMatchObject({ uses: 2 });
  await second.page.close();
  const third = await visit({ uses: 2 }), card = third.page.locator('.rate');
  await expect(card).toBeVisible(); await third.page.screenshot({ path: 'test-results/rate.png' });
  await expect.poll(stored).toMatchObject({ uses: 3, asked: 1, askAt: 13 });
  await third.page.keyboard.press('Space'); await expect(card).toBeHidden();
  await third.page.close();
  const again = await visit({ uses: 12, asked: 1, askAt: 13 });
  await context.route('https://chromewebstore.google.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Store' }));
  const store = context.waitForEvent('page');
  await again.page.getByRole('button', { name: 'Rate WordGlide' }).click();
  await expect(await store).toHaveURL(/ibghkeejkgpilefhjnddglhkbjcpggdd\/reviews$/); await (await store).close();
  await expect.poll(stored).toMatchObject({ done: true });
  await context.unroute('https://chromewebstore.google.com/**'); await again.page.close();
});
