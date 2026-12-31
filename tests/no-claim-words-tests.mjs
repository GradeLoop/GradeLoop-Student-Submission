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
// text file Vite writes (HTML, JavaScript, CSS), libraries included. It ALWAYS
// builds its own copy into a temporary folder and reads that, never dist/: a
// dist/ left from an older build would let the check pass on text the source
// no longer has, or fail on text it has since lost (work order of 31 December
// 2026, T4). The temporary folder is removed when the process ends, pass or
// fail, and a thrown error removes it too.
//
//   node tests/no-claim-words-tests.mjs

import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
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

const distDir = mkdtempSync(join(tmpdir(), 'gb-claim-words-'));
// Removed when the process ends, pass or fail, and on an error thrown anywhere below.
const removeBuild = () => rmSync(distDir, { recursive: true, force: true });
process.on('exit', removeBuild);
process.on('uncaughtException', (err) => { removeBuild(); console.error(err); process.exit(1); });
process.on('unhandledRejection', (err) => { removeBuild(); console.error(err); process.exit(1); });
{
  const { build } = await import('vite');
  await build({ root: REPO, logLevel: 'silent', build: { outDir: distDir, emptyOutDir: true } });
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

check(`the built site has text files to search (${files.length}, built for this test, not read from dist/)`,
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
