import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLines, buildParagraphs, dropMargins, isNoise, looksScanned, needsSpace, type PdfItem, type PdfPage } from '../src/pdf-layout.ts';

const item = (str: string, x: number, y: number, height = 10, width = str.length * height * .5): PdfItem => ({ str, x, y, width, height, font: 'sans-serif', ascent: .8 });
const page = (items: PdfItem[], height = 800): PdfPage => ({ width: 600, height, items });
const texts = (pages: PdfPage[]) => buildParagraphs(dropMargins(pages.map((p, i) => buildLines(p, i)), pages.map(p => p.height))).map(p => p.lines.map(l => l.text).join(' | '));

test('runs on one baseline form a line, with spaces only at real gaps', () => {
  const lines = buildLines(page([item('Read', 50, 100), item('ing', 70, 100), item('slowly', 90, 100), item('Next', 50, 114)]), 0);
  assert.deepEqual(lines.map(l => l.text), ['Reading slowly', 'Next']);
  assert.equal(needsSpace('a ', 10, 'b', 30, 10), false);
  assert.equal(needsSpace('a', 10, 'b', 11, 10), false);
});

test('a superscript stays on its line and does not move the baseline', () => {
  const [line] = buildLines(page([item('E = mc', 50, 100), item('2', 80, 96, 6), item('holds', 90, 100)]), 0);
  assert.equal(line.y, 100); assert.equal(line.height, 10); assert.equal(line.items.length, 3);
});

test('paragraphs split at wide gaps, size changes and short sentence ends, not at every line', () => {
  const full = (s: string, y: number) => item(s, 50, y, 10, 400);
  const paragraphs = texts([page([
    item('Title', 50, 60, 20, 80),
    full('one a', 100), full('one b', 112), item('one end.', 50, 124, 10, 120),
    full('two a', 136), full('two b', 148),
    full('three a', 175), full('three b', 187),
  ])]);
  assert.deepEqual(paragraphs, ['Title', 'one a | one b | one end.', 'two a | two b', 'three a | three b']);
});

test('a paragraph continues across a page break, and a line-end hyphen joins its word', () => {
  const full = (s: string, y: number) => item(s, 50, y, 10, 400);
  const pages = [page([full('the start of a long', 700), full('sentence goes on', 712)]), page([full('and keeps going here.', 100)])];
  const paragraphs = buildParagraphs(pages.map((p, i) => buildLines(p, i)));
  assert.equal(paragraphs.length, 1);
  assert.equal(paragraphs[0].lines.length, 3);
  assert.deepEqual(paragraphs[0].dehyphenate, [false, false, false]);
  const broken = buildParagraphs([buildLines(page([full('a long atten-', 100), full('tion span', 112), full('well-', 124), full('Known', 136)]), 0)]);
  assert.deepEqual(broken[0].dehyphenate, [true, false, false, false]);
});

test('running headers and page numbers are dropped; body text in the margin is kept', () => {
  const pages = [1, 2, 3].map(n => page([
    item(`Field Notes, issue ${n}`, 50, 30), item('Body line here', 50, 300), item(String(n), 300, 780),
  ]));
  pages[0].items.push(item('A one-off note near the top', 50, 50));
  const kept = dropMargins(pages.map((p, i) => buildLines(p, i)), pages.map(p => p.height)).flat().map(l => l.text);
  assert.deepEqual(kept, ['Body line here', 'A one-off note near the top', 'Body line here', 'Body line here']);
});

test('a return up the page starts a new paragraph (a new column)', () => {
  const full = (s: string, x: number, y: number) => item(s, x, y, 10, 200);
  assert.deepEqual(texts([page([full('left a', 50, 100), full('left b', 50, 112), full('right a', 320, 100), full('right b', 320, 112)])]), ['left a | left b', 'right a | right b']);
});

test('a document with almost no text reads as scanned', () => {
  assert.equal(looksScanned([page([]), page([item('12', 300, 780)])]), true);
  assert.equal(looksScanned([page([item('A full line of ordinary body text', 50, 100)])]), false);
});

test('figure labels and lone equations are not read; short words and headings are', () => {
  for (const noise of ['0 1 2 3 4 5 6', '10', 'x = 2y + 1', '[1, 2]', '']) assert.equal(isNoise(noise), true, noise);
  for (const text of ['1. Introduction', 'Fig. 2', 'Abstract', 'iter. (1e4) and more words follow here']) assert.equal(isNoise(text), false, text);
});
