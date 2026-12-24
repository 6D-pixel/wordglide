import { test, expect, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, type Server } from 'node:http';
import { segmentText } from '../src/core.ts';
import { fieldNotes, bodyText, makePdf } from './pdf-fixture.ts';

let context: BrowserContext, worker: Worker, folder: string, server: Server, base: string, extensionId: string;
const pdf = fieldNotes();

test.beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wordglide-pdf-'));
  const extension = join(folder, 'extension');
  await cp(resolve('dist'), extension, { recursive: true });
  // As in reader.spec.ts: the test copy grants the fixture host in place of a toolbar click.
  const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest));
  server = createServer((req, res) => {
    // /paper has no .pdf in its address: the reader must be chosen by content type.
    if (req.url === '/paper' || req.url === '/notes.pdf') { res.setHeader('Content-Type', 'application/pdf'); res.end(pdf); return; }
    if (req.url === '/scan.pdf') { res.setHeader('Content-Type', 'application/pdf'); res.end(makePdf([[]])); return; }
    res.setHeader('Content-Type', 'text/html'); res.end('<p>Not a PDF</p>');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  context = await chromium.launchPersistentContext(join(folder, 'profile'), {
    ...(process.env.WORDGLIDE_BROWSER ? { executablePath: process.env.WORDGLIDE_BROWSER } : { channel: 'chromium' }), headless: true, viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  extensionId = new URL(worker.url()).host;
  await worker.evaluate(async () => { await chrome.storage.local.clear(); });
});
test.afterAll(async () => { await context?.close(); server?.close(); if (folder) await rm(folder, { recursive: true, force: true }); });

// Activate the way the toolbar popup does: a separate popup document asks the worker,
// which acts on the active tab.
async function activateFromPopup(page: Page) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'activate' }));
  return popup;
}
async function tabOf(page: Page) {
  return page.evaluate(async () => (await chrome.tabs.getCurrent())!.id!);
}
async function command(tabId: number, command: any) {
  return worker.evaluate(async ({ tabId, command }) => (await chrome.tabs.sendMessage(tabId, { channel: 'wordglide', command })).snapshot, { tabId, command });
}
// The centre of `word` in the first text span that contains `within` (default: the word).
async function wordPoint(page: Page, word: string, within = word) {
  return page.locator('#wordglide-pdf-text').evaluate(async (root, { word, within }) => {
    for (const span of root.querySelectorAll('span')) {
      const found = span.textContent!.indexOf(within);
      const at = found < 0 ? -1 : span.textContent!.indexOf(word, found);
      if (at < 0) continue;
      span.scrollIntoView({ block: 'center', behavior: 'instant' });
      // Let the scroll event fire now, not later during playback, where it reads as the reader's hand.
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const range = document.createRange(); range.setStart(span.firstChild!, at); range.setEnd(span.firstChild!, at + word.length);
      const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    throw new Error(`Missing word ${word}`);
  }, { word, within });
}

test('a PDF tab opens in the reader, which indexes its body text and skips headers and page numbers', async () => {
  const page = await context.newPage(); await page.goto(`${base}/paper`);
  const popup = await activateFromPopup(page);
  await expect(page).toHaveURL(new RegExp(`^chrome-extension://${extensionId}/reader\\.html\\?file=`));
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  await expect(page.locator('#title')).toHaveText('Field Notes on Attention');
  // The bytes came from the PDF's own tab; the one-time key is gone from the address.
  expect(new URL(page.url()).searchParams.has('key')).toBe(false);
  const tabId = await tabOf(page);
  const state = await command(tabId, { type: 'snapshot' });
  expect(state.status).toBe('ready');
  expect(state.index).toBe(0); expect(state.end).toBe(state.count - 1);
  // The reader points at the first word, and Space is enough to begin.
  await expect(page.locator('.pointer-label')).toHaveText('Press Space to start reading');
  await page.waitForTimeout(1100); await page.screenshot({ path: 'test-results/pdf-pointer.png' });
  await page.keyboard.press('Space');
  expect((await command(tabId, { type: 'snapshot' })).status).toBe('playing');
  await command(tabId, { type: 'stop' });
  expect(state.count).toBe(segmentText(bodyText).length);
  await expect(page.locator('#wordglide-pdf-text')).not.toContainText('FIELD NOTES');
  await popup.close(); await page.close();
});

test('picking and playback work on PDF text, and a hyphen at a page break joins the word', async () => {
  const page = await context.newPage(); await page.goto(`${base}/notes.pdf`);
  const popup = await activateFromPopup(page); await popup.close();
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  const tabId = await tabOf(page);
  await command(tabId, { type: 'pick-start' });
  const atten = await wordPoint(page, 'atten', 'its atten'); await page.mouse.click(atten.x, atten.y);
  let state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('attention');
  await command(tabId, { type: 'pick-end' });
  const detail = await wordPoint(page, 'detail'); await page.mouse.click(detail.x, detail.y);
  await command(tabId, { type: 'settings', settings: { wpm: 600, natural: false, mode: 'highlight' } });
  await command(tabId, { type: 'play' });
  await expect.poll(async () => { const s = await command(tabId, { type: 'snapshot' }); return `${s.status} ${s.status === 'finished' ? '' : s.message}`.trim(); }).toBe('finished');
  state = await command(tabId, { type: 'snapshot' });
  expect(state.word).toBe('detail'); expect(state.end - state.start).toBe(2); // attention, to, detail
  // The highlight sits over the word as drawn on the canvas.
  const target = await wordPoint(page, 'detail');
  await page.waitForTimeout(100);
  const box = await page.locator('[data-wordglide]').evaluate(host => host.shadowRoot!.querySelector('.fragment')!.getBoundingClientRect().toJSON());
  expect(Math.abs(box.left + box.width / 2 - target.x)).toBeLessThan(6);
  expect(Math.abs(box.top + box.height / 2 - target.y)).toBeLessThan(6);
  await page.screenshot({ path: 'test-results/pdf-reader.png' });
  await page.close();
});

test('the popup drives the reader tab like any page', async () => {
  const page = await context.newPage(); await page.goto(`${base}/paper`);
  (await activateFromPopup(page)).close();
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.bringToFront();
  const tabId = await tabOf(page);
  const before = (await command(tabId, { type: 'snapshot' })).settings.wpm;
  await popup.locator('[data-speed="10"]').evaluate((el: HTMLButtonElement) => el.click());
  await expect(popup.locator('#error')).toHaveText('');
  await expect.poll(async () => (await command(tabId, { type: 'snapshot' })).settings.wpm).toBe(before + 10);
  await popup.close(); await page.close();
});

test('a page that is not a PDF still gets the ordinary reader', async () => {
  const page = await context.newPage(); await page.goto(`${base}/article`);
  (await activateFromPopup(page)).close();
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  expect(page.url()).toBe(`${base}/article`);
  await page.close();
});

test('a scanned PDF says so, and a chosen file opens in the reader', async () => {
  const page = await context.newPage(); await page.goto(`${base}/scan.pdf`);
  (await activateFromPopup(page)).close();
  await expect(page.locator('#status')).toContainText('looks scanned');
  await expect(page.locator('[data-wordglide]')).toHaveCount(0);
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  await expect(page.locator('#status')).toBeHidden();
  expect(new URL(page.url()).search).toBe('');
  const state = await command(await tabOf(page), { type: 'snapshot' });
  expect(state.count).toBe(segmentText(bodyText).length);
  await page.close();
});

test('a dark background around the pages keeps the guide colored for the white page, and is remembered', async () => {
  const page = await context.newPage(); await page.goto(`${base}/paper`);
  (await activateFromPopup(page)).close();
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  const tabId = await tabOf(page);
  await command(tabId, { type: 'settings', settings: { color: 'auto', mode: 'cursor' } });
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#theme')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(27, 31, 29)');
  await command(tabId, { type: 'step', delta: 1 });
  // Dark green is the guide color for light surfaces; pale green would mean it read the backdrop.
  await expect.poll(() => page.locator('[data-wordglide]').evaluate(host => (host.shadowRoot!.querySelector('.marker') as HTMLElement).style.color)).toBe('rgb(56, 108, 70)');
  await page.screenshot({ path: 'test-results/pdf-reader-dark.png' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('#theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.close();
});

test('dark page darkens the PDF pages themselves', async () => {
  const page = await context.newPage(); await page.goto(`${base}/paper`);
  (await activateFromPopup(page)).close();
  await expect(page.locator('[data-wordglide]')).toBeAttached();
  const tabId = await tabOf(page);
  await command(tabId, { type: 'settings', settings: { darkPage: true, color: 'auto', mode: 'cursor' } });
  await expect(page.locator('.page').first()).toHaveCSS('filter', 'invert(0.92) hue-rotate(180deg)');
  await expect(page.locator('html')).toHaveCSS('filter', 'none');
  await expect(page.locator('.marker')).toHaveCSS('color', 'rgb(183, 245, 139)');
  await page.screenshot({ path: 'test-results/pdf-dark-page.png' });
  await command(tabId, { type: 'settings', settings: { darkPage: false } });
  await expect(page.locator('.page').first()).toHaveCSS('filter', 'none');
  await page.close();
});

test('a second PDF chosen while the first is loading replaces it', async () => {
  const page = await context.newPage(); await page.goto(`chrome-extension://${extensionId}/reader.html`);
  const long = makePdf(Array.from({ length: 3000 }, () => []));
  await page.locator('#file').setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: long });
  await page.waitForFunction(() => document.querySelector('#status')!.textContent!.startsWith('Reading page'));
  await page.locator('#file').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.locator('[data-wordglide]')).toBeAttached(); await page.waitForTimeout(800);
  await expect(page.locator('#pages')).toHaveCount(1); await expect(page.locator('#status')).toBeHidden();
  await expect(page.locator('#title')).toHaveText('Field Notes on Attention');
  await page.close();
});
