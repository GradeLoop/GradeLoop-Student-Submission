// =====================================================
// No claim words in anything a student sees
// =====================================================
// Standing rule (coordinator 0907, 31 December 2026): GradeLoop and its apps
// never say they are "compliant", "certified" or "approved", and never speak of
// "compliance". Until 31 December the welcome notice said the student's records
// "remain in your control and FERPA-compliant", under the heading "FERPA
// Compliance & Data Persistence".
//
// This searches the BUILT site, because that is what a student is served: every
// text file Vite writes (HTML, JavaScript, CSS), libraries included. With a
// dist/ already built it reads that; without one (as in CI, where npm test runs
// before the build) it builds the site into a temporary folder first and reads
// that, so the check always runs and never passes on a missing folder.
//
//   node tests/no-claim-words-tests.mjs

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WORDS = /\b(compliant|compliance|certified|approved)\b/i;
const TEXT = /\.(html|js|mjs|css|json|txt|svg)$/i;
// One exemption, and only this exact phrase: the Apache License 2.0 notice that
// pdf.js keeps at the top of its worker ("you may not use this file except in
// compliance with the License"). It is a licence comment inside a library file,
// never rendered, and the licence requires it to stay. Anything else counts.
const LICENCE_NOTICE = /in compliance with the License/g;

let distDir = join(REPO, 'dist');
let built = false;
if (!existsSync(distDir)) {
  const { build } = await import('vite');
  distDir = mkdtempSync(join(tmpdir(), 'gb-claim-words-'));
  // Removed when the process ends, pass or fail.
  process.on('exit', () => rmSync(distDir, { recursive: true, force: true }));
  await build({ root: REPO, logLevel: 'silent', build: { outDir: distDir, emptyOutDir: true } });
  built = true;
}

const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(distDir).filter((f) => TEXT.test(f));

let failed = 0;
const results = [];
const check = (name, ok, detail = '') => {
  if (ok) results.push(`  PASS  ${name}`);
  else { failed++; results.push(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

check(`the built site has text files to search (${files.length}, ${built ? 'built for this test' : 'from dist/'})`,
  files.length > 0 && files.some((f) => f.endsWith('index.html')));

const hits = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8').replace(LICENCE_NOTICE, '');
  const m = text.match(new RegExp(WORDS.source, 'gi'));
  if (m) hits.push(`${relative(distDir, f)}: ${[...new Set(m.map((w) => w.toLowerCase()))].join(', ')}`);
}
check('no "compliant", "compliance", "certified" or "approved" anywhere in the built site',
  hits.length === 0, hits.join('; '));

const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
check('the welcome notice says "Your data stays with you"', all.includes('Your data stays with you'));

console.log('\nNo claim words in the built site\n');
console.log(results.join('\n'));
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
