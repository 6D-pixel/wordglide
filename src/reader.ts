// WordGlide's PDF reader. Chrome's own viewer draws PDF text where no extension can
// reach it, so this page draws the pages with PDF.js and lays the text over them as
// real, transparent DOM text. The ordinary page runtime (content.js) then reads that
// text exactly as it reads an article.
//
// The text layer covers every page from the start, so a word's Range never detaches;
// only the page canvases come and go as you scroll. Canvases live outside the text
// layer, so drawing them is not a "passage changed" mutation for the runtime.
import { getDocument, GlobalWorkerOptions, Util, type PDFDocumentLoadingTask, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildLines, buildParagraphs, dropMargins, looksScanned, needsSpace, type PdfItem, type PdfPage } from './pdf-layout.ts';

GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdfjs/pdf.worker.min.mjs');
const GAP = 16; // px between pages, independent of zoom
const params = new URLSearchParams(location.search);
const source = params.get('file') ?? '';
const viewer = document.querySelector<HTMLElement>('#viewer')!;
const status = document.querySelector<HTMLElement>('#status')!;
const titleEl = document.querySelector<HTMLElement>('#title')!;
const original = document.querySelector<HTMLAnchorElement>('#original')!;
const picker = document.querySelector<HTMLInputElement>('#file')!;

let current: { loading: PDFDocumentLoadingTask; pages: PDFPageProxy[]; sizes: PdfPage[]; canvases: HTMLCanvasElement[]; tasks: (RenderTask | undefined)[]; drawn: number[]; visible: Set<number>; observer: IntersectionObserver } | undefined;
let scale = 1;
// Each open replaces the one before it, even one still loading.
let opening = 0;
let pending: PDFDocumentLoadingTask | undefined;

function say(message: string, kind: 'info' | 'error' = 'info') {
  status.hidden = !message; status.textContent = message; status.dataset.kind = kind;
}
function fileName(url: string) {
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || '') || 'PDF'; } catch { return 'PDF'; }
}

async function sourceBytes(): Promise<Uint8Array | undefined> {
  // Bytes the worker fetched from inside the PDF's own tab, with its cookies.
  const key = params.get('key');
  if (key) {
    history.replaceState(null, '', `?file=${encodeURIComponent(source)}`);
    const reply = await chrome.runtime.sendMessage({ type: 'pdf-data', key }).catch(() => undefined) as { data?: string } | undefined;
    if (reply?.data) return new Uint8Array(await (await fetch(`data:application/pdf;base64,${reply.data}`)).arrayBuffer());
  }
  // After a reload, or for a file:// URL: try directly. Servers that allow it answer.
  if (source) {
    try { const response = await fetch(source); if (response.ok) return new Uint8Array(await response.arrayBuffer()); } catch { /* Falls through to the file picker. */ }
  }
}

async function open(data: Uint8Array, name: string) {
  close();
  const run = ++opening, stale = () => run !== opening;
  say('Opening the PDF…');
  const task = getDocument({
    data,
    standardFontDataUrl: chrome.runtime.getURL('pdfjs/standard_fonts/'),
    cMapUrl: chrome.runtime.getURL('pdfjs/cmaps/'), cMapPacked: true,
    wasmUrl: chrome.runtime.getURL('pdfjs/wasm/'), iccUrl: chrome.runtime.getURL('pdfjs/iccs/'),
  });
  pending = task;
  const doc = await task.promise.catch(error => { if (!stale()) throw error; });
  if (!doc || stale()) return;
  const info = (await doc.getMetadata().catch(() => undefined))?.info as { Title?: string } | undefined;
  if (stale()) return;
  const title = info?.Title?.trim() || name;
  document.title = title; titleEl.textContent = title;
  const pages: PDFPageProxy[] = [], sizes: PdfPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    if (n % 10 === 0) say(`Reading page ${n} of ${doc.numPages}…`);
    // A newer open destroys this document, which rejects whatever it was reading.
    const page = await doc.getPage(n).catch(error => { if (!stale()) throw error; });
    if (!page || stale()) return;
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent().catch(error => { if (!stale()) throw error; });
    if (!content || stale()) return;
    const items: PdfItem[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue;
      const style = content.styles[item.fontName];
      const tx = Util.transform(viewport.transform, item.transform) as number[];
      // Rotated, mirrored and vertical text is left on the canvas, unread.
      if (style?.vertical || tx[0] <= 0 || Math.abs(tx[1]) > Math.abs(tx[0]) * .01) continue;
      items.push({ str: item.str, x: tx[4], y: tx[5], width: item.width, height: Math.hypot(tx[2], tx[3]), font: style?.fontFamily || 'sans-serif', ascent: style?.ascent || .8 });
    }
    pages.push(page); sizes.push({ width: viewport.width, height: viewport.height, items });
  }
  pending = undefined;
  layout(task, pages, sizes);
  if (looksScanned(sizes)) { say('This PDF has no text to follow. It looks scanned: its pages are pictures of text.', 'error'); return; }
  say('');
  // Start the reading runtime on the finished text layer.
  const script = document.createElement('script'); script.src = 'content.js'; document.head.append(script);
}

function close() {
  document.dispatchEvent(new Event('wordglide:dispose'));
  void pending?.destroy(); pending = undefined;
  if (!current) return;
  current.observer.disconnect();
  for (const task of current.tasks) task?.cancel();
  void current.loading.destroy();
  current = undefined; viewer.replaceChildren();
}

const measure = document.createElement('canvas').getContext('2d')!;
function naturalWidth(text: string, font: string, size: number) {
  measure.font = `100px ${font}`;
  return measure.measureText(text).width * size / 100;
}

function layout(loading: PDFDocumentLoadingTask, pages: PDFPageProxy[], sizes: PdfPage[]) {
  const widest = Math.max(...sizes.map(p => p.width));
  scale = fitScale(widest);
  viewer.style.setProperty('--s', String(scale));
  viewer.style.setProperty('--w', `${widest}px`);
  const stack = document.createElement('div'); stack.id = 'pages';
  const canvases = sizes.map(size => {
    const page = document.createElement('div'); page.className = 'page';
    page.style.cssText = `width:calc(var(--s) * ${size.width}px);height:calc(var(--s) * ${size.height}px)`;
    const canvas = document.createElement('canvas'); page.append(canvas); stack.append(page);
    return canvas;
  });
  // Page offsets at scale 1; the gap between pages does not scale.
  const tops: number[] = [];
  sizes.reduce((y, size, i) => { tops[i] = y; return y + size.height; }, 0);
  const lefts = sizes.map(size => (widest - size.width) / 2);

  const text = document.createElement('div'); text.id = 'wordglide-pdf-text';
  const lines = dropMargins(sizes.map((page, i) => buildLines(page, i)), sizes.map(p => p.height));
  for (const paragraph of buildParagraphs(lines)) {
    const p = document.createElement('p');
    paragraph.lines.forEach((line, l) => {
      if (l) {
        // Lines join with a space, except "hy-" + "phen", which join as one word.
        if (!paragraph.dehyphenate[l - 1]) p.append(' ');
      }
      line.items.forEach((item, i) => {
        let str = item.str, width = item.width;
        const last = i === line.items.length - 1;
        if (last && paragraph.dehyphenate[l]) {
          const kept = str.replace(/-\s*$/, '');
          width *= naturalWidth(kept, item.font, item.height) / Math.max(1e-6, naturalWidth(str, item.font, item.height));
          str = kept;
        }
        if (!str) return;
        const before = line.items[i - 1];
        if (before && needsSpace(before.str, before.x + before.width, item.str, item.x, item.height)) p.append(' ');
        const span = document.createElement('span');
        span.textContent = str;
        const stretch = width / Math.max(1e-6, naturalWidth(str, item.font, item.height));
        span.style.cssText = `left:calc(var(--s) * ${(lefts[line.page] + item.x).toFixed(2)}px);top:calc(var(--s) * ${(tops[line.page] + item.y - item.ascent * item.height).toFixed(2)}px + ${line.page * GAP}px);font-size:calc(var(--s) * ${item.height.toFixed(2)}px);font-family:${item.font};transform:scaleX(${stretch.toFixed(4)})`;
        p.append(span);
      });
    });
    if (p.childElementCount) text.append(p);
  }
  viewer.append(stack, text);

  const visible = new Set<number>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const i = canvases.indexOf(entry.target.firstElementChild as HTMLCanvasElement);
      if (entry.isIntersecting) { visible.add(i); draw(i); } else { visible.delete(i); release(i); }
    }
  }, { rootMargin: '150% 0px' });
  current = { loading, pages, sizes, canvases, tasks: [], drawn: [], visible, observer };
  for (const canvas of canvases) observer.observe(canvas.parentElement!);
}

function fitScale(widest: number) {
  return Math.max(.5, Math.min(2.5, Math.min(innerWidth - 48, 980) / widest));
}

function draw(i: number) {
  if (!current) return;
  const state = current, resolution = scale * devicePixelRatio;
  if (state.drawn[i] === resolution) return;
  state.tasks[i]?.cancel();
  const canvas = state.canvases[i], viewport = state.pages[i].getViewport({ scale: resolution });
  canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
  state.drawn[i] = resolution;
  const task = state.pages[i].render({ canvas, canvasContext: canvas.getContext('2d')!, viewport });
  state.tasks[i] = task;
  task.promise.catch(() => { if (state.drawn[i] === resolution) state.drawn[i] = 0; });
}
// Far-away pages give back their pixels; a long PDF would otherwise hold hundreds of canvases.
function release(i: number) {
  if (!current) return;
  current.tasks[i]?.cancel(); current.tasks[i] = undefined;
  current.canvases[i].width = 0; current.canvases[i].height = 0; current.drawn[i] = 0;
}

// Dark surroundings: the system's preference until the toggle is used, then the saved choice.
const themeButton = document.querySelector<HTMLButtonElement>('#theme')!;
const systemDark = matchMedia('(prefers-color-scheme: dark)');
let savedDark: boolean | undefined;
function applyTheme() {
  const dark = savedDark ?? systemDark.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  themeButton.setAttribute('aria-pressed', String(dark));
  themeButton.textContent = dark ? 'Light background' : 'Dark background';
}
systemDark.addEventListener('change', applyTheme);
themeButton.addEventListener('click', () => {
  savedDark = document.documentElement.dataset.theme !== 'dark';
  applyTheme();
  void chrome.storage.local.set({ readerDark: savedDark }).catch(() => {});
});
applyTheme();
void chrome.storage.local.get('readerDark').then(stored => {
  if (typeof stored.readerDark === 'boolean') { savedDark = stored.readerDark; applyTheme(); }
}).catch(() => {});

let resizeTimer = 0;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (!current) return;
    const next = fitScale(Math.max(...current.sizes.map(p => p.width)));
    if (Math.abs(next - scale) > .005) { scale = next; viewer.style.setProperty('--s', String(scale)); }
    for (const i of current.visible) draw(i);
  }, 150);
});

picker.addEventListener('change', async () => {
  const file = picker.files?.[0];
  if (!file) return;
  history.replaceState(null, '', location.pathname);
  original.hidden = true;
  try { await open(new Uint8Array(await file.arrayBuffer()), file.name); } catch (error) { failed(error); }
  picker.value = '';
});

function failed(error: unknown) {
  const name = (error as { name?: string })?.name;
  say(name === 'PasswordException' ? 'This PDF is password-protected. WordGlide can’t open it yet.' : 'WordGlide couldn’t read this file as a PDF.', 'error');
}

void (async () => {
  if (/^https?:/.test(source)) { original.href = source; original.hidden = false; }
  if (!source) { say('Choose a PDF to read with WordGlide.'); return; }
  titleEl.textContent = fileName(source);
  say('Loading the PDF…');
  const large = params.has('large'), data = await sourceBytes();
  if (opening) return; // A file was chosen meanwhile.
  if (!data) {
    say(source.startsWith('file:')
      ? 'Chrome doesn’t let extensions read files on your computer directly. Choose the file again to open it here.'
      : large ? 'This PDF is too large to hand over from its tab. Download it, then choose the file here.'
      : 'WordGlide couldn’t load this PDF. Go back to the original and open WordGlide from there again, or choose the file.', 'error');
    return;
  }
  try { await open(data, fileName(source)); } catch (error) { failed(error); }
})();
