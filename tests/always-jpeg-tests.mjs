// =====================================================
// Every image the submission carries is a JPEG, by its bytes
// =====================================================
// `Manuals/WORKORDER_APP_ALWAYS_JPEG_2026-11-16.md`.
//
// ENG 17 HW5, submission 39685: 16 entries named `.jpg` (8 pages, 8 crops)
// held PNG data, and the answers PDF was 75,678,061 bytes because jsPDF sniffs
// the bytes, finds PNG, and embeds raw pixels (`fixedLayoutPdf.ts` passes
// compression 'NONE' and the document is built with `compress: false`).
//
// This test puts PNG bytes in the page store, which is what the app at 36d56cf
// does when (a) a backup carrying PNG data URIs is restored (App.tsx, restore
// loop: `dataUriToBlob` then `putPageBlob`, no check), or (b) a browser's
// `canvas.toBlob(..., 'image/jpeg')` hands back PNG, which the HTML standard
// permits for a type it will not encode, and nothing checks what came back.
// Then it builds the generic-sheet package exactly as the download does.
//
// Done-when, from the work order:
//   1. every image entry is JPEG by its first bytes (FF D8 FF);
//   2. the answers PDF is under 1.5 times the sum of the JPEG entries.
//
// Synthetic images only: drawn here, no student work, no photograph.
// =====================================================

import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;

import { deflateSync } from 'node:zlib';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { OLD_FLOW_LABELS, genericAssignment, genericPagesAndCrops } from './genericPackageFixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..');

let passed = 0, failed = 0;
const results = [];
const checkAsync = async (name, fn) => {
  try { await fn(); passed++; results.push(`  PASS  ${name}`); }
  catch (err) { failed++; results.push(`  FAIL  ${name}\n          ${err.message}`); }
};
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// ---------- a synthetic PNG: white page, dark strokes ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
/**
 * An RGBA PNG of `w` x `h`: paper white, a few ruled lines, a stroke per row
 * band. RGBA because that is what a browser canvas writes (colour type 6), and
 * jsPDF treats it differently from RGB: it splits the alpha out and, with the
 * app's compression 'NONE', stores the pixels raw.
 */
export const syntheticPng = (w, h, seed) => {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    const ruled = y % 72 === 0;
    for (let x = 0; x < w; x++) {
      const stroke = Math.abs(((x * 7 + seed * 13) % 240) - (y % 120)) < 2;
      const v = ruled ? 190 : stroke ? 30 : 250 - ((x + y + seed) % 5);
      raw.fill(v, row + 1 + x * 4, row + 4 + x * 4);
      raw[row + 4 + x * 4] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
};

const isJpeg = (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isImageEntry = (name) => /\.jpe?g$/i.test(name);

// ---------- the module, bundled into a folder this test removes ----------
const work = mkdtempSync(join(REPO, 'tests', '.tmp-always-jpeg-'));
try {
  const outfile = join(work, 'pipeline.mjs');
  await build({
    entryPoints: [join(REPO, 'tests', 'alwaysJpegPipeline.ts')], outfile, format: 'esm',
    target: 'es2022', bundle: true, logLevel: 'silent',
  });
  const P = await import(pathToFileURL(outfile).href);

  /**
   * The five-page generic fixture, with every page and every crop replaced by
   * a synthetic PNG of the size the record declares. A page is 1650 x 2200 as
   * ingest stores it; a crop is the record's own width and height.
   */
  const pngStore = () => {
    const made = genericPagesAndCrops(P);
    const { pages, blobs } = made;
    // Labelled as the student would, so the crops are placed in the answers
    // PDF: page 3 stays unlabelled, as in the fixture, and is not placed.
    let crops = made.crops;
    for (const [pageId, partId] of OLD_FLOW_LABELS) {
      if (partId) crops = P.labelGenericCrop(crops, P.genericCropKey('gen', pageId), partId);
    }
    pages.forEach((p, i) => { blobs[p.id] = syntheticPng(p.width, p.height, 10 + i); });
    Object.values(crops).forEach((c, i) => {
      blobs[P.cropBlobKey(c.regionId)] = syntheticPng(c.width, c.height, 40 + i);
    });
    return { pages, crops, blobs };
  };

  const buildPackage = async ({ pages, crops, blobs }) => {
    const s = { assignment: genericAssignment(), submissionData: {}, isHandwritten: true,
      layoutId: '5F0B10BC', pages, crops, now: '2026-11-16T22:00:00.000Z' };
    const sources = { ...s, personalInfoConfirmation: P.confirmPersonalInfo(s) };
    const built = await P.buildSubmissionPackage(sources, {
      readBlob: async (k) => blobs[k] ?? null, downsampleImage: async (u) => u,
    });
    const entries = {};
    for (const name of built.entries) entries[name] = await built.zip.file(name).async('uint8array');
    return entries;
  };

  const store = pngStore();
  const inputBytes = Object.values(store.blobs).reduce((n, b) => n + b.length, 0);
  let entries;
  await checkAsync('the package builds from a store holding PNG pages and crops', async () => {
    entries = await buildPackage(store);
  });

  if (entries) {
    const images = Object.keys(entries).filter(isImageEntry);
    const notJpeg = images.filter(n => !isJpeg(entries[n]));
    const jpegSum = images.reduce((n, k) => n + entries[k].length, 0);
    const pdfName = Object.keys(entries).find(n => n.endsWith('_answers.pdf'));
    const pdfBytes = pdfName ? entries[pdfName].length : 0;

    await checkAsync('it carries ten image entries (five pages, five crops)', async () => {
      assert(images.length === 10, `expected 10 .jpg entries, found ${images.length}`);
    });
    await checkAsync('every entry named .jpg is JPEG by its first bytes (FF D8 FF)', async () => {
      assert(notJpeg.length === 0,
        `${notJpeg.length} of ${images.length} are not JPEG: ${notJpeg.join(', ')}`);
    });
    await checkAsync('the answers PDF is under 1.5 times the sum of the JPEG entries', async () => {
      assert(pdfName, 'no answers PDF in the package');
      // Guard against a vacuous pass: a PDF with no crops placed is small
      // whatever the images are.
      assert(pdfBytes > 20000, `answers PDF is ${pdfBytes} bytes: no crop was placed in it`);
      assert(pdfBytes < 1.5 * jpegSum,
        `PDF ${pdfBytes} bytes against ${jpegSum} bytes of image entries ` +
        `(${(pdfBytes / jpegSum).toFixed(1)} times)`);
    });
    results.push(`  sizes: input PNG ${inputBytes} B; image entries ${jpegSum} B; ` +
      `answers PDF ${pdfBytes} B`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log('always-jpeg-tests');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
