/**
 * make-gbgen2.mjs: builds the GBGEN2 answer page PDF (order B1).
 *
 *   node scripts/make-gbgen2.mjs            write public/answer-page/GradeLoop_answer_page_GBGEN2.pdf
 *   node scripts/make-gbgen2.mjs --id       print the layout id the map hashes to, and write nothing
 *
 * The PDF is built with a fixed date and file id, so the same source gives the same bytes; the
 * SHA-256 printed here is the one recorded for the page.
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'gbgen2-'));
try {
  const outfile = join(work, 'gbgen2Page.mjs');
  await build({
    entryPoints: [join(REPO, 'services/gbgen2Page.ts')], outfile, format: 'esm', target: 'es2022',
    bundle: true, platform: 'node', logLevel: 'silent',
  });
  const page = await import(pathToFileURL(outfile).href);

  if (process.argv.includes('--id')) {
    console.log(await page.gbgen2LayoutId());
  } else {
    const font = (f) => readFileSync(join(REPO, 'vendor', 'fonts', f)).toString('base64'); // E239 bytes: a font file, read as bytes for base64
    const fonts = { regular: font(page.GBGEN2_FONT_FILES.regular), bold: font(page.GBGEN2_FONT_FILES.bold) };
    const { pdf, layoutId, textBoxes } = await page.generateGbgen2(fonts);
    const bytes = Buffer.from(pdf);
    const dir = join(REPO, 'public', 'answer-page');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, page.GBGEN2_PDF_NAME);
    writeFileSync(path, bytes); // E239 bytes: the PDF
    console.log(`wrote ${path}`);
    console.log(`bytes ${bytes.length}`);
    console.log(`sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
    console.log(`layout_id ${layoutId}`);
    for (const t of textBoxes) console.log(`text ${t.what}: x ${t.x0.toFixed(1)} to ${t.x1.toFixed(1)}, y ${t.y0.toFixed(1)} to ${t.y1.toFixed(1)}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
