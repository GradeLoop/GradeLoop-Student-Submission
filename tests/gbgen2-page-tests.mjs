/**
 * gbgen2-page-tests.mjs: holds the GBGEN2 answer page fixed (order B1).
 *
 * The page is a constant printed on paper students keep for a term. Any change to its geometry is
 * a new page version, so these tests fail on any change, by design.
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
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

/** The page as recorded on 30 December 2026 (order B1, re-made after coordinator 0936). */
const EXPECTED = {
  layoutId: '0019F273',
  sha256: '64e9ec06b6c5ea7446b89bf8f9bbbe8413b780a788e78c522fa9408daddb010c',
  fonts: {
    'LiberationSans-Regular.ttf': '8d91388f1d3604b3b8ae0e3ee2d140e50cd6122f9214514f4aca772540a4076d',
    'LiberationSans-Bold.ttf': 'ba0e0dc3f7aca5b0afbc31e800531ee43be3aa79ae35b2ef1f6470a9547765c4',
  },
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

  const fontBytes = {};
  for (const [name, sha] of Object.entries(EXPECTED.fonts)) {
    const b = readFileSync(join(REPO, 'vendor', 'fonts', name)); // E239 bytes: a font file, hashed
    fontBytes[name] = b;
    check(`vendor/fonts/${name} is the recorded file`, createHash('sha256').update(b).digest('hex') === sha);
  }
  const fonts = {
    regular: fontBytes[p.GBGEN2_FONT_FILES.regular].toString('base64'),
    bold: fontBytes[p.GBGEN2_FONT_FILES.bold].toString('base64'),
  };
  let refused = false;
  try { await p.generateGbgen2(); } catch { refused = true; }
  check('without the font files the generator refuses to draw', refused);

  const g = await p.generateGbgen2(fonts);
  check('no printed text breaks a rule (mark windows, identity band, box, margins)',
    p.gbgen2TextViolations(g.textBoxes).length === 0, p.gbgen2TextViolations(g.textBoxes).join('; '));

  const bytes = Buffer.from(g.pdf);
  const sha = createHash('sha256').update(bytes).digest('hex');
  check('the PDF is byte for byte the recorded page', sha === EXPECTED.sha256, sha);
  const again = createHash('sha256').update(Buffer.from((await p.generateGbgen2(fonts)).pdf)).digest('hex');
  check('building twice gives the same bytes', again === sha);

  const raw = bytes.toString('latin1');
  // The text, as a PDF reader extracts it, on each side.
  const pdfjs = await import(pathToFileURL(join(REPO, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs')).href);
  const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await loading.promise;
  const sides = [];
  for (let k = 1; k <= doc.numPages; k++) {
    const tc = await (await doc.getPage(k)).getTextContent();
    sides.push(tc.items.map(i => i.str).join('\n').replace(/\s+/g, ' '));
  }
  await loading.destroy();
  for (const s of p.GBGEN2_PRINTED_STRINGS) {
    const want = s.replace(/\s+/g, ' ');
    check(`printed on both sides: "${s.slice(0, 40)}"`, sides.length === 2 && sides.every(t => t.includes(want)));
  }
  check('"This side up" is not printed (André Knoesen, 30 Dec 2026, 09:28)', !sides.some(t => /this side up/i.test(t)));
  check('the printing line names the hollow mark', sides.every(t => t.includes('All four corner squares must appear; the top left one is hollow.')));

  // R6: the font is inside the PDF, and every piece of text is drawn with it.
  check('two font files embedded (FontFile2)', (raw.match(/\/FontFile2 /g) || []).length === 2);
  const used = new Set();
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let body = m[1];
    try { body = inflateSync(Buffer.from(body, 'latin1')).toString('latin1'); } catch { /* not compressed */ }
    for (const f of body.matchAll(/\/(F\d+) [\d.]+ Tf/g)) used.add(f[1]);
  }
  const baseFonts = [...used].map(f => {
    const ref = raw.match(new RegExp(`/${f} (\\d+) 0 R`));
    const obj = ref && raw.match(new RegExp(`\\n${ref[1]} 0 obj\\s*<<([\\s\\S]*?)>>`));
    return obj ? (obj[1].match(/\/BaseFont \/?(\S+)/) || [])[1] : undefined;
  });
  check('every piece of text uses the embedded Liberation Sans', baseFonts.length === 2 && baseFonts.every(b => b === p.GBGEN2_FONT_NAME), baseFonts.join(', '));
  check('the PDF has two sides', (raw.match(/\/Type \/Page\b/g) || []).length === 2);
  check('no QR is drawn (no other filled square besides the marks): the page carries no QR text',
    !raw.includes('GB1-GBGEN'));

  const committed = join(REPO, 'public', 'answer-page', p.GBGEN2_PDF_NAME);
  let onDisk = '';
  try { onDisk = createHash('sha256').update(readFileSync(committed)).digest('hex'); } catch { /* missing */ } // E239 bytes: the PDF, hashed
  check('the committed PDF is the recorded page', onDisk === EXPECTED.sha256, onDisk || 'missing');
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
