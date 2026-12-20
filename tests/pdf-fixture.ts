// A minimal PDF writer for tests: pages of Helvetica text lines placed by coordinate.
// y is measured from the page's bottom edge, as in PDF itself.
export type FixtureLine = { text: string; x: number; y: number; size: number };
export function makePdf(pages: FixtureLine[][], width = 400, height = 500): Buffer {
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; };
  const catalog = add(''), tree = add(''), font = add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
  const kids: number[] = [];
  for (const lines of pages) {
    const escape = (s: string) => s.replace(/[\\()]/g, m => `\\${m}`);
    const stream = lines.map(l => `BT /F1 ${l.size} Tf ${l.x} ${l.y} Td (${escape(l.text)}) Tj ET`).join('\n') || '0.9 g 40 40 320 420 re f';
    const content = add(`<</Length ${Buffer.byteLength(stream, 'latin1')}>>\nstream\n${stream}\nendstream`);
    kids.push(add(`<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${width} ${height}]/Contents ${content} 0 R/Resources<</Font<</F1 ${font} 0 R>>>>>>`));
  }
  objects[catalog - 1] = `<</Type/Catalog/Pages ${tree} 0 R>>`;
  objects[tree - 1] = `<</Type/Pages/Kids[${kids.map(k => `${k} 0 R`).join(' ')}]/Count ${kids.length}>>`;
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = Buffer.byteLength(out, 'latin1'); out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<</Size ${objects.length + 1}/Root ${catalog} 0 R/Info<</Title(Field Notes on Attention)>>>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// Three pages of body text under a running header and over page numbers. The second
// paragraph runs from page one onto page two; one word breaks across lines as "atten-".
const body = [
  ['A quiet page', 20],
  ['Reading is a quiet conversation between the page and your', 11],
  ['attention. Follow each word across the line, then find the', 11],
  ['beginning of the next one without losing your place at all.', 11],
  null,
  ['A small guide can help you keep a steady rhythm while the', 11],
  ['article stays exactly as it was written, with all of its atten-', 11],
  ['tion to detail, its pauses, and its long and winding sentences', 11],
  ['that continue from one page onto the next page of the PDF', 11],
  ['document and still read as one paragraph from start to end.', 11],
  null,
  ['Short lines can still end a thought.', 11],
  ['The final word.', 11],
] as const;
export const bodyText = body.filter(Boolean).map(l => l![0]).join(' ').replace('atten- tion', 'attention');
export function fieldNotes(): Buffer {
  const pages: FixtureLine[][] = [[], [], []];
  let page = 0, y = 440;
  for (const line of body) {
    if (!line) { y -= 10; continue; }
    if (y < 60) { page++; y = 440; }
    pages[page].push({ text: line[0], x: 40, y, size: line[1] });
    y -= line[1] === 20 ? 30 : 15;
    if (page === 0 && line[0].startsWith('article stays')) y = 50; // push the rest of the paragraph past the page break
  }
  pages.forEach((lines, i) => {
    lines.push({ text: 'FIELD NOTES - A journal of everyday attention', x: 40, y: 478, size: 9 });
    lines.push({ text: String(i + 1), x: 196, y: 18, size: 9 });
  });
  return makePdf(pages);
}
