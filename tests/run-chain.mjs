// =====================================================
// The test chain, one file at a time, with progress and a time limit per file
// =====================================================
// \`npm test\` runs this. It runs the files below in this order, exactly the
// chain that package.json held as one \`&&\` line until 31 December 2026, and
// stops at the first file that fails, as that line did.
//
// Why (coordinator order 0708, André Knoesen): on 31 December a CI run sat
// silent in \`npm test\` for 38 minutes until it was cancelled, and nobody
// could see which file it was in or what that file was doing. So now:
//
//   * every file prints a START line and an END line with its time in seconds;
//   * a file still running prints a STILL RUNNING line every 60 s, with the
//     last line it wrote, so a stall shows where it is;
//   * every file has a time limit. Past it, the file and everything it started
//     (an esbuild or browser child included) is stopped, and the run fails with
//     TIMEOUT, the file's name, the limit, and the last line it wrote.
//
// THE LIMITS. DEFAULT_LIMIT_S covers every file not in LIMIT_S. A limit is about
// three times the file's time on GitHub's runner, never less than the default.
// A limit is never raised to make a slow file pass: a file that has become
// slow is a finding, to be looked at, not waited out.
//
// Run one file directly with \`node tests/<file>\` as before; this runner adds
// nothing to what a file checks.

import { spawn } from 'node:child_process';

const FILES = [
  'tests/no-personal-names.mjs',
  'tests/no-process-records.mjs',
  'tests/spec-matches-code.mjs',
  'tests/run-tests.mjs',
  'tests/orientation-tests.mjs',
  'tests/heic-tests.mjs',
  'tests/download-tests.mjs',
  'tests/package-incomplete-tests.mjs',
  'tests/self-check-tests.mjs',
  'tests/freshness-tests.mjs',
  'tests/math-delimiter-tests.mjs',
  'tests/figure-tests.mjs',
  'tests/ai-feedback-tests.mjs',
  'tests/legacy-type-tests.mjs',
  'tests/registration-tests.mjs',
  'tests/embedded-layout-tests.mjs',
  'tests/spec-identification-tests.mjs',
  'tests/package-plain-tests.mjs',
  'tests/fixed-layout-tests.mjs',
  'tests/personal-info-tests.mjs',
  'tests/platform-neutral-tests.mjs',
  'tests/completeness-tests.mjs',
  'tests/preview-tests.mjs',
  'tests/load-refusal-tests.mjs',
  'tests/part-title-tests.mjs',
  'tests/generic-sheet-tests.mjs',
  'tests/multipart-pages-tests.mjs',
  'tests/gate-tests.mjs',
  'tests/qr-decoder-tests.mjs',
  'tests/qr-corpus-tests.mjs',
  'tests/in-app-browser-tests.mjs',
  'tests/pdf-intake-tests.mjs',
  'tests/gradeloop-tests.mjs',
  'tests/unfinished-tests.mjs',
  'tests/gbgen2-page-tests.mjs',
  'tests/assignment-file-tests.mjs',
  'tests/gbgen2-registration-tests.mjs',
  'tests/gradeloop-handwritten-tests.mjs',
  'tests/no-claim-words-tests.mjs',
  'tests/screen-words-tests.mjs',
  'tests/publish-workflow-tests.mjs',
  'tests/encoding-named-tests.mjs',
];

const DEFAULT_LIMIT_S = 300;
const LIMIT_S = {
  // 379 s on a 2-CPU machine on 31 December 2026; the slowest file by far.
  'tests/generic-sheet-tests.mjs': 900,
  // 180 s on the same machine.
  'tests/pdf-intake-tests.mjs': 540,
};
const HEARTBEAT_S = 60;

const t0 = Date.now();
const secs = (ms) => (ms / 1000).toFixed(1);

const runOne = (file) => new Promise((resolve) => {
  const limit = LIMIT_S[file] ?? DEFAULT_LIMIT_S;
  const start = Date.now();
  let last = '';
  let timedOut = false;
  console.log(`\n[chain] START ${file} (limit ${limit} s)`);
  // detached: the file gets its own process group, so a timeout stops its
  // children too (an esbuild service or a browser), not only the node process.
  const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  // E239: the file's output is text; decode it as UTF-8 here, so a character split
  // across two chunks is not cut in half.
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  const take = (stream, out) => stream.on('data', (text) => {
    out.write(text);
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length) last = lines[lines.length - 1];
  });
  take(child.stdout, process.stdout);
  take(child.stderr, process.stderr);
  const beat = setInterval(() => {
    console.log(`[chain] STILL RUNNING ${file} after ${secs(Date.now() - start)} s; last line: ${last || '(none yet)'}`);
  }, HEARTBEAT_S * 1000);
  const timer = setTimeout(() => {
    timedOut = true;
    console.log(`[chain] TIMEOUT ${file}: still running after its limit of ${limit} s; last line it wrote: ${last || '(none)'}`);
    try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
  }, limit * 1000);
  child.on('close', (code, signal) => {
    clearInterval(beat);
    clearTimeout(timer);
    const ok = !timedOut && code === 0;
    const why = timedOut ? 'TIMEOUT' : signal ? `killed by ${signal}` : `exit ${code}`;
    console.log(`[chain] END   ${file} ${ok ? 'PASS' : 'FAIL (' + why + ')'} in ${secs(Date.now() - start)} s`);
    resolve(ok);
  });
});

// \`node tests/run-chain.mjs --from tests/<file>\` starts at that file, to rerun the
// tail of the chain after a fix. npm test always runs the whole chain.
const from = process.argv.includes('--from') ? FILES.indexOf(process.argv[process.argv.indexOf('--from') + 1]) : 0;
if (from < 0) { console.log('[chain] --from names a file that is not in the chain'); process.exit(2); }
for (const [i, file] of FILES.entries()) {
  if (i < from) continue;
  const ok = await runOne(file);
  if (!ok) {
    console.log(`\n[chain] STOPPED at ${i + 1} of ${FILES.length}: ${file} failed. Total ${secs(Date.now() - t0)} s.`);
    process.exit(1);
  }
}
console.log(`\n[chain] ALL ${FILES.length - from} of ${FILES.length} files run passed in ${secs(Date.now() - t0)} s.`);
