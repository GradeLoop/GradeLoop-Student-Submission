/**
 * gbgen2-page-tests.mjs: holds the GBGEN2 answer page fixed (order B1).
 *
 * The page is a constant printed on paper students keep for a term. Any change to its geometry is
 * a new page version, so these tests fail on any change, by design.
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'gbgen2-test-'));
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`  PASS ${name}`); } else { failed++; console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`); }
};

/** The page as recorded on 30 December 2026 (order B1). */
const EXPECTED = {
  layoutId: '0019F273',
  sha256: '48fa7b50a0a760a197b891e0e9fcf3d5c3adaea85e5f235338853d5333ffc3fb',
  box: { x0: 12.0, y0: 46.0, x1: 203.9, y1: 257.0 },
};

try {
  const outfile = join(work, 'gbgen2Page.mjs');
  await build({
    entryPoints: [join(REPO, 'services/gbgen2Page.ts')], outfile, format: 'esm', target: 'es2022',
    bundle: true, platform: 'node', logLevel: 'silent',
  });
  const p = await import(pathToFileURL(outfile).href);
  console.log('gbgen2-page-tests');

  check('the map hashes to the recorded layout id', (await p.gbgen2LayoutId()) === EXPECTED.layoutId);
  check('the constant equals the recorded layout id', p.GBGEN2_LAYOUT_ID === EXPECTED.layoutId);
  check('the box is where it was recorded', JSON.stringify(p.GBGEN2_BOX_MM) === JSON.stringify(EXPECTED.box));
  check('the box ends at y 257.0, clear of the bottom corner keep-outs (y 257.4)', p.GBGEN2_BOX_MM.y1 <= 257.0);
  check('the box starts below the 25 mm identity band', p.GBGEN2_BOX_MM.y0 >= 25.0);
  check('the box is larger than GBGEN1 (200.0 mm tall)', p.GBGEN2_BOX_MM.y1 - p.GBGEN2_BOX_MM.y0 > 200.0);
  check('26 equal bands', Math.abs(p.GBGEN2_BAND_MM * p.GBGEN2_BANDS - (p.GBGEN2_BOX_MM.y1 - p.GBGEN2_BOX_MM.y0)) < 0.01);
  check('the NW mark is hollow, 2.5 mm white centre in a 5.0 mm square', p.GBGEN2_HOLLOW_CENTRE_MM === 2.5);
  check('the template id is GBGEN2', p.GBGEN2_TEMPLATE_ID === 'GBGEN2');
  check('four box corners for the independent check', p.GBGEN2_BOX_CORNERS_MM.length === 4);

  const g = await p.generateGbgen2();
  check('no printed text breaks a rule (mark windows, identity band, box, margins)',
    p.gbgen2TextViolations(g.textBoxes).length === 0, p.gbgen2TextViolations(g.textBoxes).join('; '));

  const bytes = Buffer.from(g.pdf);
  const sha = createHash('sha256').update(bytes).digest('hex');
  check('the PDF is byte for byte the recorded page', sha === EXPECTED.sha256, sha);
  const again = createHash('sha256').update(Buffer.from((await p.generateGbgen2()).pdf)).digest('hex');
  check('building twice gives the same bytes', again === sha);

  const raw = bytes.toString('latin1');
  for (const s of p.GBGEN2_PRINTED_STRINGS) {
    const inPdf = s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    check(`printed: "${s.slice(0, 40)}"`, raw.includes(inPdf));
  }
  check('the PDF has two sides', (raw.match(/\/Type \/Page\b/g) || []).length === 2);
  check('no QR is drawn (no other filled square besides the marks): the page carries no QR text',
    !raw.includes('GB1-GBGEN'));

  const committed = join(REPO, 'public', 'answer-page', p.GBGEN2_PDF_NAME);
  let onDisk = '';
  try { onDisk = createHash('sha256').update(readFileSync(committed)).digest('hex'); } catch { /* missing */ }
  check('the committed PDF is the recorded page', onDisk === EXPECTED.sha256, onDisk || 'missing');
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
