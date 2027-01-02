/**
 * make-gbgen2-test-pages.mjs: GBGEN2 test pages made from the fall capture set (order 0735, added 09:34).
 *
 *   node scripts/make-gbgen2-test-pages.mjs --out <folder outside the repository> --author "<who wrote the pages>"
 *
 * For each fall photograph of ENG 17 HW1 pages 2 and 3 (layout 95438EDF; `tests/captures/real/cap01`
 * to `cap11` and `tests/captures/android/android01` to `android13`), staff handwriting, no student
 * work:
 *
 *  1. the photograph is read the way the app reads it (`ingestLikeApp`: upright, 2200 px, re-encoded);
 *  2. it is registered and its answer boxes are cut with the app's own `registerPage` and
 *     `cropRegions`, against the fall map `tests/gbgen2-test-pages/source_layout_95438EDF.csv`;
 *  3. each crop is placed in the GBGEN2 writing box at its true size (shrunk only if it does not fit),
 *     the crops of one fall page stacked on one GBGEN2 page, and the fields line filled in to match.
 *
 * A photograph the app does not register gives no test page; the manifest names it and why.
 * The source capture is named in small type under the box, outside the marks' search windows.
 *
 * Out: `GBGEN2_test_pages_from_fall.pdf` and `MANIFEST.csv` in the `--out` folder, which must be
 * outside this repository: the pages are handwriting with its author in the PDF metadata (CLAUDE.md
 * rule 6), and this repository refuses author names and image metadata (`tests/no-personal-names.mjs`).
 * Never under `public/`: everything there is copied into the deployed site.
 *
 * These pages test registration and cropping of GBGEN2, not pencil on paper: the handwriting is a
 * photograph printed again.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import jpegJs from 'jpeg-js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = join(REPO, 'tests', 'gbgen2-test-pages');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT_DIR = arg('--out');
const AUTHORS = arg('--author');
if (!OUT_DIR || !AUTHORS) throw new Error('usage: make-gbgen2-test-pages.mjs --out <folder outside the repository> --author "<who wrote the pages>"');
if (resolve(OUT_DIR).startsWith(resolve(REPO))) throw new Error('--out must be outside the repository (CLAUDE.md rule 6 and tests/no-personal-names.mjs)');
const { loadModule } = await import(pathToFileURL(join(REPO, 'tests', 'captureSet.mjs')).href);
const { ingestLikeApp } = await import(pathToFileURL(join(REPO, 'tests', 'realCaptures.mjs')).href);

const reg = await loadModule('services/registration.ts', 'tp_registration.mjs');
const lay = await loadModule('services/layoutMap.ts', 'tp_layoutMap.mjs');
const crop = await loadModule('services/cropRegions.ts', 'tp_cropRegions.mjs');
const g2 = await loadModule('services/gbgen2Page.ts', 'tp_gbgen2Page.mjs');
const { jsPDF } = await import('jspdf');
await reg.initQrReader();

export const SOURCE_LAYOUT_ID = '95438EDF';
export const PDF_NAME = 'GBGEN2_test_pages_from_fall.pdf';
const PDF_DATE = "D:20261230000000+00'00'";
const PDF_FILE_ID = '474247454E3254455354000000000001';

/** The fall sources, in order: [label on the page, path under tests/captures]. */
const SOURCES = [
  ...Array.from({ length: 11 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');
    return [`cap${n}`, `real/cap${n}.jpg`];
  }),
  ...['p2_straight', 'p2_angle', 'p2_dim', 'p2_others_qr', 'p2_others_noqr', 'p2_quick1', 'p2_quick2',
    'p3_straight', 'p3_angle', 'p3_dim', 'p3_others', 'p3_quick1', 'p3_quick2'].map((s, i) => {
    const n = String(i + 1).padStart(2, '0');
    return [`android${n}`, `android/android${n}_${s}.jpg`];
  }),
];

const map = await lay.parseLayoutCsv(readFileSync(join(SRC_DIR, 'source_layout_95438EDF.csv'), 'utf8'), 'source_layout_95438EDF.csv');
if (map.computedLayoutId !== SOURCE_LAYOUT_ID) throw new Error(`the fall map hashes to ${map.computedLayoutId}, not ${SOURCE_LAYOUT_ID}`);

const font = (f) => readFileSync(join(REPO, 'vendor', 'fonts', f)).toString('base64'); // E239 bytes: a font file, read as bytes for base64
const doc = new jsPDF({ unit: 'mm', format: [215.9, 279.4], orientation: 'portrait' });
doc.setCreationDate(PDF_DATE);
doc.setFileId(PDF_FILE_ID);
doc.setProperties({
  title: 'GBGEN2 test pages from the fall capture set', author: AUTHORS,
  subject: 'Registration test pages: ENG 17 HW1 pages 2 and 3 handwriting, photographed in fall 2026, placed in GBGEN2',
});
g2.addGbgen2Fonts(doc, { regular: font(g2.GBGEN2_FONT_FILES.regular), bold: font(g2.GBGEN2_FONT_FILES.bold) });

const D = g2.GBGEN2_DECLARED_MM;
const GAP_MM = 4.0;
const PAD_MM = 2.0;
const L = g2.GBGEN2_TEXT_LAYOUT.fields;

/** Writes one value centred over the n-th run of underscores in the fields line. */
const fillField = (value, run) => {
  doc.setFont(g2.GBGEN2_FONT_NAME, 'normal');
  doc.setFontSize(L.pt);
  const runs = [...g2.GBGEN2_FIELDS_TEXT.matchAll(/_+/g)];
  const r = runs[run];
  const x0 = L.x + doc.getTextWidth(g2.GBGEN2_FIELDS_TEXT.slice(0, r.index));
  const w = doc.getTextWidth(r[0]);
  doc.setFont(g2.GBGEN2_FONT_NAME, 'bold');
  doc.setFontSize(11);
  doc.text(value, x0 + w / 2 - doc.getTextWidth(value) / 2, L.y - 0.4, { baseline: 'top' });
};

const manifest = [['test_page', 'source', 'fall_page_k', 'parts', 'registration', 'residual_mm', 'flags', 'author']];
let pageNo = 0;
let first = true;
for (const [label, rel] of SOURCES) {
  const image = ingestLikeApp(join(REPO, 'tests', 'captures', rel));
  const r = reg.registerPage(image);
  if (!r.usable) {
    manifest.push(['', `tests/captures/${rel}`, r.qr?.fields?.k ?? '', '', r.status, r.residualMm?.toFixed(2) ?? '', 'not registered: no test page', AUTHORS]);
    continue;
  }
  const k = r.qr.fields.k;
  const crops = crop.cropRegions(image, r.transform, lay.rowsForPage(map, k));
  pageNo++;
  if (!first) doc.addPage([215.9, 279.4], 'portrait');
  first = false;
  const boxes = [];
  g2.drawGbgen2Side(doc, boxes);

  const sizes = crops.map(c => [c.image.width / c.pxPerMm, c.image.height / c.pxPerMm]);
  const availW = D.x1 - D.x0 - 2 * PAD_MM;
  const availH = D.y1 - D.y0 - 2 * PAD_MM - GAP_MM * (crops.length - 1);
  const s = Math.min(1, ...sizes.map(([w]) => availW / w), availH / sizes.reduce((a, [, h]) => a + h, 0));
  let y = D.y0 + PAD_MM;
  crops.forEach((c, i) => {
    const [w, h] = sizes[i].map(v => v * s);
    const jpg = jpegJs.encode({ data: Buffer.from(c.image.data.buffer.slice(0)), width: c.image.width, height: c.image.height }, 90).data;
    doc.addImage(new Uint8Array(jpg), 'JPEG', D.x0 + (D.x1 - D.x0 - w) / 2, y, w, h, `${label}_${c.row.regionId}`, 'NONE');
    y += h + GAP_MM;
  });

  const parts = crops.map(c => c.row.partId);
  fillField(parts[0].replace(/\(.*$/, ''), 0);
  fillField(parts.map(p => p.replace(/^\d+/, '')).join(', '), 1);
  fillField('1', 2);
  fillField('1', 3);
  const note = `Test page ${pageNo}: fall capture ${label} (ENG 17 HW1 page ${k}, layout ${SOURCE_LAYOUT_ID}), part${parts.length > 1 ? 's' : ''} ${parts.join(', ')}, scale ${s.toFixed(3)}. A registration test, not pencil on paper.`;
  g2.gbgen2Text(doc, note, 108.0, 264.0, 6.5, false, boxes, 'source note', 'centre');
  const bad = g2.gbgen2TextViolations(boxes);
  if (bad.length) throw new Error(`${label}: ${bad.join('; ')}`);
  const flags = crops.flatMap(c => c.flags.map(f => `${c.row.partId} ${f}`)).join(' ');
  manifest.push([String(pageNo), `tests/captures/${rel}`, String(k), parts.join(' '), r.status, r.residualMm.toFixed(2), flags, AUTHORS]);
}

const bytes = Buffer.from(doc.output('arraybuffer'));
writeFileSync(join(OUT_DIR, PDF_NAME), bytes); // E239 bytes: the PDF
const csv = manifest.map(row => row.map(v => /[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\n') + '\n';
writeFileSync(join(OUT_DIR, 'MANIFEST.csv'), csv, 'utf8');
console.log(`pages ${pageNo} of ${SOURCES.length}`);
console.log(`bytes ${bytes.length}`);
console.log(`sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
