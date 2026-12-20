import { build } from 'esbuild';
import { mkdir, copyFile, readFile, cp, rm } from 'node:fs/promises';
const { version } = JSON.parse(await readFile('manifest.json', 'utf8'));

// A release build drops the source maps. They are 166 KB of a 277 KB package
// and nothing in the store reads them; a development build keeps them, because
// that is the build you are actually debugging. `npm run package` sets this.
const release = process.argv.includes('--release');

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await build({ entryPoints: ['src/content.ts', 'src/background.ts', 'src/popup.ts'], outdir: 'dist', bundle: true, format: 'iife', target: 'chrome120', sourcemap: !release, loader: { '.css': 'text' }, define: { __BUILD_ID__: JSON.stringify(`${version}-${Date.now()}`) } });
// The PDF reader is a module page: PDF.js ships as ES modules. The legacy build
// carries the polyfills Chrome 120 needs (the modern one calls newer built-ins).
await build({ entryPoints: ['src/reader.ts'], outdir: 'dist', bundle: true, format: 'esm', target: 'chrome120', sourcemap: !release, logOverride: { 'empty-import-meta': 'silent' } });
await Promise.all(['manifest.json', 'popup.html', 'reader.html', 'styles.css'].map(file => copyFile(file, `dist/${file}`)));
// PDF.js's worker and the data it fetches at run time: fonts a PDF names but doesn't
// embed, CJK character maps, image decoders and colour profiles. QuickJS runs PDF
// scripts (form JavaScript), which the reader never does, so it stays out.
const pdfjs = 'node_modules/pdfjs-dist';
await mkdir('dist/pdfjs', { recursive: true });
await copyFile(`${pdfjs}/legacy/build/pdf.worker.min.mjs`, 'dist/pdfjs/pdf.worker.min.mjs');
await copyFile(`${pdfjs}/LICENSE`, 'dist/pdfjs/LICENSE');
for (const folder of ['standard_fonts', 'cmaps', 'iccs']) await cp(`${pdfjs}/${folder}`, `dist/pdfjs/${folder}`, { recursive: true });
await cp(`${pdfjs}/wasm`, 'dist/pdfjs/wasm', { recursive: true, filter: path => !/quickjs/i.test(path) });
// The toolbar mark, at the paths manifest.json names. Missing icons are not a
// build error in Chrome — you get a grey puzzle piece and a store rejection —
// so the copy is checked here rather than discovered on upload.
await cp('icons', 'dist/icons', { recursive: true });
console.log(`Built extension in dist/${release ? ' (release: no source maps)' : ''}`);
