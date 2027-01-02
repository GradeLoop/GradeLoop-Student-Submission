// =====================================================
// One GradeLoop assignment and one submission to it, every input pinned
// =====================================================
// The inputs behind `fixtures/gradeloop_package.json` (the package as Publish
// writes it) and `fixtures/gradeloop_submission_golden.bsz` (what the app
// writes for it). Invented questions, invented answers, no person's name.
//
// To rewrite the golden file after a change that is MEANT to move the format:
//
//   node tests/gradeloopFixtures.mjs --write-golden
//
// Never to make a test pass: the intake is tested against the same file.
// =====================================================

import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bytesFor } from './packageFixtures.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_PATH = join(HERE, 'fixtures', 'gradeloop_package.json');
export const GOLDEN_BSZ_PATH = join(HERE, 'fixtures', 'gradeloop_submission_golden.bsz');
export const NOW = '2027-01-08T18:30:00.000Z';

/** The package, freshly parsed, so a test may change its copy. */
export const packageFile = () => JSON.parse(readFileSync(PACKAGE_PATH, 'utf8'));

export const dataUri = (bytes) => `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
export const IMAGES = [bytesFor(21, 1500), bytesFor(22, 900), bytesFor(23, 1100)];

/** Every kind of unit answered, one emptied after typing (q04) and one never touched (q05). */
export const answers = () => ({
  p0_s0: { textAnswer: 'The gain is $A_v = -g_m R_C$, so about -150.\n\n$$g_m = \\frac{I_C}{V_T}$$' },
  p0_s1: { textAnswer: 'The current rises with temperature because the junction voltage falls. Ω, ≤ and 5∠30° stay as typed.' },
  p0_s2: { textAnswer: 'Plot attached.', imageAnswers: [dataUri(IMAGES[0]), dataUri(IMAGES[1])] },
  p1_s0: { imageAnswers: [dataUri(IMAGES[2])] },
  p2_s0: { textAnswer: ' \n ' },
});

export const sources = (assignment, submissionData = answers()) => ({
  assignment, submissionData, isHandwritten: false, layoutId: null, pages: [], crops: {}, now: NOW,
});

export const assets = () => ({
  pdfBytes: bytesFor(24, 2048),
  readBlob: async () => null,
  downsampleImage: async (uri) => uri,
});

export const buildGolden = async (pkg, pi, gl) => {
  const read = gl.readGradeLoopPackage(packageFile());
  if (!read.ok) throw new Error(`the fixture package was refused: ${read.detail}`);
  const s = sources(read.assignment);
  return pkg.buildSubmissionPackage({ ...s, personalInfoConfirmation: pi.confirmPersonalInfo(s) }, assets());
};

if (process.argv.includes('--write-golden')) {
  const { loadModule } = await import('./captureSet.mjs');
  const pkg = await loadModule('services/submissionPackage.ts', 'glw_pkg.mjs');
  const pi = await loadModule('services/personalInfo.ts', 'glw_pi.mjs');
  const gl = await loadModule('services/gradeloopPackage.ts', 'glw_gl.mjs');
  const built = await buildGolden(pkg, pi, gl);
  // One fixed time on every entry, so the file is the same whenever it is written.
  for (const name of built.entries) built.zip.file(name).date = new Date(NOW);
  const bytes = await built.zip.generateAsync({ type: 'nodebuffer', ...pkg.SUBMISSION_ZIP_OPTIONS });
  writeFileSync(GOLDEN_BSZ_PATH, bytes); // E239 bytes: the archive
  console.log(`wrote ${GOLDEN_BSZ_PATH}: ${built.baseName}.bsz, ${bytes.length} bytes, ${built.entries.join(', ')}`);
}
