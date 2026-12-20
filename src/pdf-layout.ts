// Turns PDF text items into reading lines and paragraphs. Pure: no DOM, no PDF.js,
// so the heuristics are unit-tested in Node. Coordinates are CSS pixels at scale 1,
// y measured downwards to the baseline, as PDF.js's viewport transform gives them.
export type PdfItem = { str: string; x: number; y: number; width: number; height: number; font: string; ascent: number };
export type PdfPage = { width: number; height: number; items: PdfItem[] };
export type PdfLine = { page: number; items: PdfItem[]; x: number; y: number; right: number; height: number; text: string };
// `dehyphenate` marks a line whose trailing hyphen should be dropped so the word joins the next line.
export type PdfParagraph = { lines: PdfLine[]; dehyphenate: boolean[] };

const overlap = (a: PdfItem, line: PdfLine) => {
  const top = Math.max(a.y - a.height, line.y - line.height), bottom = Math.min(a.y, line.y);
  return (bottom - top) / Math.min(a.height, line.height);
};
// Two runs are separate words when the gap between them is wider than a thin space,
// unless either side already carries the space.
export function needsSpace(before: string, beforeRight: number, after: string, afterX: number, height: number): boolean {
  if (/\s$/.test(before) || /^\s/.test(after)) return false;
  return afterX - beforeRight > height * .12;
}

export function buildLines(page: PdfPage, pageIndex: number): PdfLine[] {
  const lines: PdfLine[] = [];
  for (const item of page.items) {
    if (!item.str.trim() || item.height <= 0) continue;
    const line = lines.at(-1);
    // Same line: the boxes overlap vertically and the run doesn't jump far back left.
    if (line && overlap(item, line) > .5 && item.x >= line.right - item.height) {
      if (needsSpace(line.text, line.right, item.str, item.x, item.height)) line.text += ' ';
      line.items.push(item); line.text += item.str;
      line.right = Math.max(line.right, item.x + item.width);
      // The line's baseline and size come from its largest run, not a superscript.
      if (item.height > line.height) { line.height = item.height; line.y = item.y; }
    } else lines.push({ page: pageIndex, items: [item], x: item.x, y: item.y, right: item.x + item.width, height: item.height, text: item.str });
  }
  for (const line of lines) line.text = line.text.trim();
  return lines;
}

const pageNumber = /^(?:page\s*)?(?:\d{1,4}|[ivxlcdm]{1,7})(?:\s*(?:of|\/)\s*\d{1,4})?$/i;
const marginKey = (text: string) => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
// Running headers, footers and page numbers sit in the top or bottom margin band and either
// look like a page number or repeat (digits aside) on several pages.
export function dropMargins(pages: PdfLine[][], heights: number[]): PdfLine[][] {
  const band = (line: PdfLine) => line.y - line.height < heights[line.page] * .08 || line.y > heights[line.page] * .92;
  const seen = new Map<string, Set<number>>();
  for (const lines of pages) for (const line of lines) if (band(line)) {
    const key = marginKey(line.text);
    if (!seen.has(key)) seen.set(key, new Set());
    seen.get(key)!.add(line.page);
  }
  const repeats = Math.max(3, Math.ceil(pages.length * .3));
  return pages.map(lines => lines.filter(line => !band(line) || !(pageNumber.test(line.text) || (seen.get(marginKey(line.text))?.size ?? 0) >= repeats)));
}

const median = (values: number[]) => {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const sentenceEnd = /[.!?:;]["”’)\]]*$/;
const similar = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * .15;

// Joins lines into paragraphs. A paragraph ends at a wider gap than the body's line spacing,
// a change of font size, a return up the page (a new column), or a short line that ends a
// sentence. A page break alone does not end one: sentences run on across pages.
export function buildParagraphs(pages: PdfLine[][]): PdfParagraph[] {
  const lines = pages.flat();
  const spacings: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i];
    if (a.page === b.page && b.y > a.y && similar(a.height, b.height)) spacings.push((b.y - a.y) / b.height);
  }
  const spacing = median(spacings) ?? 1.2;
  // A column's right edge, per page, from lines in the body size.
  const body = median(lines.map(l => l.height)) ?? 12;
  const rights = pages.map(page => Math.max(0, ...page.filter(l => similar(l.height, body)).map(l => l.right)));
  const paragraphs: PdfParagraph[] = [];
  let current: PdfParagraph | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], before = lines[i - 1];
    let fresh = !current || !before;
    if (!fresh) {
      const ended = sentenceEnd.test(before.text);
      const short = before.right < (rights[before.page] || before.right) - before.height * 2;
      if (!similar(before.height, line.height)) fresh = true;
      else if (ended && short) fresh = true;
      else if (before.page === line.page) {
        if (line.y <= before.y) fresh = true;
        else if ((line.y - before.y) / line.height > spacing * 1.35) fresh = true;
        else if (ended && line.x > before.x + line.height) fresh = true;
      }
    }
    if (fresh) { current = { lines: [], dehyphenate: [] }; paragraphs.push(current); }
    else {
      // "hy-" + "phen": a hyphen at a line end followed by a lowercase letter is a break, not a dash.
      current!.dehyphenate[current!.lines.length - 1] = /\p{L}-$/u.test(before.text) && /^\p{Ll}/u.test(line.text);
    }
    current!.lines.push(line); current!.dehyphenate.push(false);
  }
  return paragraphs.filter(p => !isNoise(p.lines.map(l => l.text).join(' ')));
}

// Figure axis labels, tick values and lone equations: short, and mostly not letters.
export function isNoise(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  if (!compact) return true;
  const letters = compact.match(/\p{L}/gu)?.length ?? 0;
  return compact.length < 60 && letters / compact.length < .6;
}

// Fewer than this many characters per page reads as a scanned document with no text layer.
export function looksScanned(pages: PdfPage[]): boolean {
  const characters = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + i.str.trim().length, 0), 0);
  return characters < pages.length * 20;
}
