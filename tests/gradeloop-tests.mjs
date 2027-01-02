// =====================================================
// A GradeLoop package in, a submission in format 1.0 out
// =====================================================
//   node tests/gradeloop-tests.mjs
//
//   1. the package is read whole, its unit ids unchanged, and a wrong one refused
//      (handwritten units and page groups: tests/assignment-file-tests.mjs)
//   2. the submission is format 1.0: closed key lists, unit ids, `.bsz`, and the
//      golden file, entry by entry
//   3. a typed answer over its limit is named, never shortened
//   4. what the student sees: the package's own names, math, the reference
//   5. an image answer is shrunk, on white, and refused when it cannot be read
//   6. answers are not replaced without asking, and a backup knows its assignment
//   7. what counts as math in a typed answer, against the shared examples
//   8. an Assignment Maker file is touched by none of it
//
// The whole path in a real browser: `tests/gradeloop-browser.mjs`.
// Fall's own output is held by its goldens in the other suites.
// =====================================================

import { createHash, webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import JSZip from 'jszip';
import katex from 'katex';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { loadModule } from './captureSet.mjs';
import { electronicSources as fallSources, electronicAssets as fallAssets } from './packageFixtures.mjs';
import {
  GOLDEN_BSZ_PATH, IMAGES, NOW, answers, assets, buildGolden, dataUri, packageFile, sources,
} from './gradeloopFixtures.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
const results = [];
const check = async (name, fn) => {
  try { await fn(); passed++; results.push(`  PASS  ${name}`); }
  catch (err) { failed++; results.push(`  FAIL  ${name}\n          ${err.message}`); }
};
const section = (s) => results.push(`  ${s}`);
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const same = (actual, expected, msg) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}\n          expected: ${e}\n          actual:   ${a}`);
};

const gl = await loadModule('services/gradeloopPackage.ts', 'gl_pkg.mjs');
const pkg = await loadModule('services/submissionPackage.ts', 'gl_sub.mjs');
const pi = await loadModule('services/personalInfo.ts', 'gl_pi.mjs');
const bundle = await loadModule('services/assignmentBundle.ts', 'gl_bundle.mjs');
const refusal = await loadModule('services/loadRefusal.ts', 'gl_refusal.mjs');
const self = await loadModule('services/selfCheck.ts', 'gl_self.mjs');
const math = await loadModule('services/mathDelimiters.ts', 'gl_math.mjs');
const words = await loadModule('services/gradeloopWording.ts', 'gl_words.mjs');
const demo = await loadModule('demoAssignment.ts', 'gl_demo.mjs');

console.log('\nGradeLoop: the student package in, submission format 1.0 out\n');

const read = (change = () => {}) => { const p = packageFile(); change(p); return gl.readGradeLoopPackage(p); };
const assignment = read().assignment;
const units = assignment.problems.flatMap(p => p.subsections);
const confirmed = (s) => ({ ...s, personalInfoConfirmation: pi.confirmPersonalInfo(s) });
const buildFor = (s, a = assets()) => pkg.buildSubmissionPackage(confirmed(s), a);

// =====================================================
section('1. reading the package');
await check('the file is found by its content, alone and inside a zip, whatever it is called', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify(packageFile()));
  const zip = new JSZip();
  zip.file('anything.txt', bytes);
  for (const b of [bytes, await zip.generateAsync({ type: 'uint8array' })]) {
    const loaded = await bundle.loadAssignmentBundle({ arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) });
    assert(gl.readGradeLoopPackage(JSON.parse(loaded.specText)).ok, 'not read');
  }
});
await check('every field the interface names is kept, and every unit id is unchanged', () => {
  const { createdAt, updatedAt, ...kept } = assignment;
  const f = packageFile();
  for (const k of Object.keys(f)) same(kept[k], f[k], k);
  same(Object.keys(kept).sort(), Object.keys(f).sort(), 'fields');
  same(units.map(u => u.id), ['q00', 'q01', 'q02', 'q03', 'q04', 'q05'], 'unit ids');
});
await check('unit ids that are not in order, or have three digits, are kept as given', () => {
  const r = read(p => { p.problems[0].subsections[0].id = 'q117'; });
  assert(r.ok && r.assignment.problems[0].subsections[0].id === 'q117', JSON.stringify(r));
});
await check('a key not in the Assignment File spec is refused, so it cannot switch anything on (spec 1.0.1, section 5)', () => {
  for (const change of [p => { p.sheet = 'generic'; }, p => { p.aiFeedback = true; }, p => { p.problems[0].extra = 1; }]) {
    const r = read(change);
    assert(!r.ok && r.why === 'damaged', JSON.stringify(r).slice(0, 200));
  }
});
await check('only a file with a `format` is taken for one of these', () => {
  assert(gl.declaresFormat(packageFile()), 'the package is not recognized');
  assert(!gl.declaresFormat(fallSources().assignment) && !gl.isGradeLoop(fallSources().assignment), 'a Fall file is');
  for (const v of [null, [], 'format']) assert(!gl.declaresFormat(v), JSON.stringify(v));
});
for (const [what, why, change] of [
  ['a later format', 'unknown', p => { p.format = 'gradeloop-student-package-2.0'; }],
  ['a format that is not text', 'unknown', p => { p.format = 1; }],
  ['an input mode the app does not know', 'unknown', p => { p.inputMode = 'scanned'; }],
  ['a handwritten input mode with no handwritten unit', 'damaged', p => { p.inputMode = 'handwritten'; }],
  ['no input mode', 'damaged', p => { delete p.inputMode; }],
  ['no fingerprint', 'damaged', p => { delete p.assignment_fingerprint; }],
  ['a fingerprint in capitals', 'damaged', p => { p.assignment_fingerprint = p.assignment_fingerprint.toUpperCase(); }],
  ['a fingerprint one character short', 'damaged', p => { p.assignment_fingerprint = p.assignment_fingerprint.slice(1); }],
  ['a repeated unit id', 'damaged', p => { p.problems[1].subsections[0].id = 'q00'; }],
  ['a missing unit id', 'damaged', p => { delete p.problems[0].subsections[1].id; }],
  ['a unit id of another form', 'damaged', p => { p.problems[0].subsections[1].id = 'student_name'; }],
  ['an answer type of Fall\'s', 'damaged', p => { p.problems[0].subsections[1].submissionType = 'AI Graded: Short'; }],
  ['a handwritten unit in a file that says electronic', 'damaged', p => { p.problems[0].subsections[1].submissionType = 'Handwritten'; delete p.problems[0].subsections[1].minWords; delete p.problems[0].subsections[1].max_characters; }],
  ['no problems', 'damaged', p => { p.problems = []; }],
  ['a problem without units', 'damaged', p => { p.problems[0].subsections = []; }],
  ['points that are not a number', 'damaged', p => { p.problems[0].subsections[0].points = '5'; }],
  ['a limit of zero', 'damaged', p => { p.problems[0].subsections[0].max_characters = 0; }],
  ['no title', 'damaged', p => { p.title = ' '; }],
]) {
  await check(`refused as ${why}: ${what}`, () => {
    const r = read(change);
    assert(!r.ok && r.why === why, JSON.stringify(r).slice(0, 200));
    const shown = refusal.gradeLoopLoadRefusal(r);
    assert(shown.message === (why === 'unknown' ? words.GRADELOOP_WORDING.unknownPackage : words.GRADELOOP_WORDING.damagedPackage), shown.message);
    assert(shown.detail === r.detail && !shown.message.includes(r.detail), 'the reason is for the console only');
  });
}

// =====================================================
section('2. the submission, format 1.0');
const built = await buildGolden(pkg, pi, gl);
const payload = built.submissionJson;
const TOP = ['format', 'assignment_fingerprint', 'course_code', 'assignment_id', 'pdf_filename', 'ai_feedback',
  'submission_data', 'last_saved', 'personal_info_confirmed', 'personal_info_wording', 'app_version', 'files'];

await check('the top-level keys are exactly the closed list, `format` first', () => same(Object.keys(payload), TOP, 'keys'));
await check('`format` and the fingerprint, copied unchanged', () => {
  same(payload.format, 'gradeloop-submission-1.0', 'format');
  same(payload.assignment_fingerprint, packageFile().assignment_fingerprint, 'fingerprint');
});
await check('submission_data has every unit of the package, by its id, with exactly two keys each', () => {
  same(Object.keys(payload.submission_data), units.map(u => u.id), 'unit ids');
  for (const v of Object.values(payload.submission_data)) same(Object.keys(v), ['answer', 'images_submitted'], 'answer keys');
});
await check('answers are as typed; an emptied, a blank and an untouched one are all null', () => {
  const d = payload.submission_data;
  same(d.q00.answer, answers().p0_s0.textAnswer, 'q00');
  same([d.q04.answer, d.q05.answer], [null, null], 'q04 blank, q05 untouched');
  for (const t of ['', ' ', '\n\t', '\u00a0']) same(gl.answerOrNull(t), null, JSON.stringify(t));
  same(gl.answerOrNull('  x\n'), '  x\n', 'spaces around an answer are kept');
});
await check('images are counted, and named by unit id from 1', () => {
  same(Object.values(payload.submission_data).map(v => v.images_submitted), [0, 0, 2, 1, 0, 0], 'counts');
  same(built.entries, [`${built.baseName}.json`, `${built.baseName}.pdf`, 'q02_image_1.jpg', 'q02_image_2.jpg', 'q03_image_1.jpg'], 'entries');
});
await check('no page, crop, input mode or layout is in it', () => {
  for (const k of ['pages', 'crops', 'input_mode', 'layout_id', 'fixed_layout']) assert(!(k in payload), k);
});
await check('the file ends in .bsz and is handed over as a neutral type; a Fall file is .zip as before', () => {
  same(pkg.submissionArchive(assignment, 'x'), { fileName: 'x.bsz', mimeType: 'application/octet-stream' }, 'GradeLoop');
  same(pkg.submissionArchive(fallSources().assignment, 'x'), { fileName: 'x.zip', mimeType: 'application/zip' }, 'Fall');
  same(built.baseName, 'TEST6_Homework_1_submission_20270108-1830', 'base name');
});
await check('two units that swap places in the package keep their own answers\' ids', async () => {
  const p = packageFile();
  p.problems.reverse();
  const a = gl.readGradeLoopPackage(p).assignment;
  const b = await buildFor(sources(a, { p2_s0: { textAnswer: 'for q00' } }));
  same(b.submissionJson.submission_data.q00.answer, 'for q00', 'q00');
});
await check('the app\'s own reading of the file finds it complete', async () => {
  const bytes = await built.zip.generateAsync({ type: 'uint8array', ...pkg.SUBMISSION_ZIP_OPTIONS });
  same(await self.checkBuiltSuitcase(bytes, false), { ok: true, pages: null, problems: [] }, 'self check');
});
const golden = await JSZip.loadAsync(readFileSync(GOLDEN_BSZ_PATH)); // E239 bytes: the archive
await check('photographs are counted in the file itself: one missing, one extra or a wrong count is found', async () => {
  const zip = await JSZip.loadAsync(readFileSync(GOLDEN_BSZ_PATH)); // E239 bytes: the archive
  const want = gl.imagesExpected(assignment, answers());
  same(want, { q00: 0, q01: 0, q02: 2, q03: 1, q04: 0, q05: 0 }, 'expected');
  const bytes = () => zip.generateAsync({ type: 'uint8array' });
  same(await self.unitsShortOfImages(await bytes(), want), [], 'the golden file');
  same(await self.unitsShortOfImages(await bytes(), { ...want, q01: 1 }), ['q01'], 'one more on the page than in the file');
  zip.remove('q02_image_2.jpg');
  same(await self.unitsShortOfImages(await bytes(), want), ['q02'], 'one taken out of the file, still stated');
});
await check('an assignment asks for images when one answer can hold one, and not otherwise', () => {
  same(gl.asksForImages(assignment), true, 'the test package');
  const typedOnly = { ...assignment, problems: assignment.problems.map(p => ({ ...p, subsections: p.subsections.filter(u => u.submissionType === 'Text') })) };
  same(gl.asksForImages(typedOnly), false, 'typed answers only');
});
await check('Download waits for the photographs themselves, not for a length of time', () => {
  const src = readFileSync(join(REPO, 'App.tsx'), 'utf8');
  const body = src.slice(src.indexOf('const runSubmissionDownload'), src.indexOf('const latestDownload'));
  assert(!/setTimeout\(resolve/.test(body), 'a fixed wait is back');
  const last = body.indexOf('now.submissionData !== state.submissionData'), save = body.indexOf('downloadBlob(zipBlob');
  assert(last > 0 && last < save && !/await /.test(body.slice(last, save)), 'something is awaited between the last look and the file');
});
await check('the golden .bsz: the same entries in the same order, the same bytes in each', async () => {
  same(built.entries, Object.keys(golden.files), 'entries');
  for (const name of built.entries) {
    const [now, then] = await Promise.all([built.zip, golden].map(z => z.file(name).async('nodebuffer')));
    assert(now.equals(then), `${name} differs`);
  }
});
await check('the golden .bsz: every hash in `files` is right, and every other entry has one', async () => {
  const p = JSON.parse(await golden.file(`${built.baseName}.json`).async('string'));
  same(Object.keys(p.files), [...Object.keys(golden.files).filter(n => !n.endsWith('.json')), 'q00.answer', 'q01.answer', 'q02.answer'], 'names');
  for (const [n, h] of Object.entries(p.files).filter(([k]) => !k.endsWith('.answer'))) {
    same(createHash('sha256').update(await golden.file(n).async('nodebuffer')).digest('hex'), h, n);
  }
});
const sha = (t) => createHash('sha256').update(Buffer.from(t, 'utf8')).digest('hex');
await check('each typed answer has its SHA-256 in `files`, over its exact text; an empty one and a picture have none', () => {
  const typed = Object.entries(payload.submission_data).filter(([, d]) => d.answer !== null);
  same(typed.map(([u]) => u), ['q00', 'q01', 'q02'], 'typed answers');
  same(Object.entries(payload.files).filter(([k]) => k.endsWith('.answer')), typed.map(([u, d]) => [`${u}.answer`, sha(d.answer)]), 'fingerprints');
});
await check('the text is not trimmed, normalized or escaped before it is hashed, and GradeLoop\'s own example agrees', async () => {
  const of = async (t) => (await buildFor(sources(assignment, { p0_s0: { textAnswer: t } }))).submissionJson.files['q00.answer'];
  same(await of('5∠ 30°\n'), '0d61c7a7b67ef5d6cdec17efa182b7fc87327e5686c815fd34540d17a3b6773b', 'the example');
  for (const t of ['  x  ', 'a\r\nb', 'e\u0301', 'é', '"\\$x$', '😀']) same(await of(t), sha(t), JSON.stringify(t));
});
await check('an Assignment Maker file\'s list still names its archive entries only', async () => {
  const b = await pkg.buildSubmissionPackage(confirmed(fallSources()), fallAssets());
  assert(Object.values(b.submissionJson.submission_data).some(d => d.answer), 'no typed answer to test with');
  same(Object.keys(b.submissionJson.files).sort(), b.entries.filter(n => !n.endsWith('.json')).sort(), 'names');
});
await check('the app\'s own reading finds a typed answer that was changed, added or taken out', async () => {
  const after = async (change) => {
    const zip = await JSZip.loadAsync(readFileSync(GOLDEN_BSZ_PATH)); // E239 bytes: the archive
    const name = `${built.baseName}.json`;
    const p = JSON.parse(await zip.file(name).async('string'));
    change(p);
    zip.file(name, JSON.stringify(p));
    return (await self.checkBuiltSuitcase(await zip.generateAsync({ type: 'uint8array' }), false)).problems;
  };
  const W = self.SELF_CHECK_WORDING;
  same(await after(() => {}), [], 'untouched');
  same(await after(p => { p.submission_data.q00.answer += ' '; }), [W.fileChanged('q00.answer')], 'changed');
  same(await after(p => { p.submission_data.q05.answer = 'new'; }), [W.fileUnlisted('q05.answer')], 'added');
  same(await after(p => { p.submission_data.q01.answer = null; }), [W.fileMissing('q01.answer')], 'taken out');
});
await check('an image that did not come back as a JPEG gives no file at all', async () => {
  for (const bad of ['data:,', 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,iVBORw0KGgo=']) {
    let err = null;
    try { await buildFor(sources(assignment), { ...assets(), downsampleImage: async () => bad }); } catch (e) { err = e; }
    assert(err?.name === pkg.PACKAGE_INCOMPLETE, `${bad}: ${err?.name ?? 'built'}`);
  }
});

// =====================================================
section('3. the character limit and the word count');
await check('characters: Unicode characters, a line break one', () => {
  for (const [t, n] of [['', 0], ['abc', 3], ['a\nb', 3], ['a\r\nb', 3], ['a\rb', 3], ['😀', 1], ['𝑉Ω', 2], ['é', 1], ['e\u0301', 2]]) {
    same(gl.countCharacters(t), n, JSON.stringify(t));
  }
});
await check('words: pieces between spaces and line breaks', () => {
  for (const [t, n] of [['', 0], [' \n ', 0], ['one', 1], [' one  two\nthree ', 3], ['a - b', 3], ['$x + 1$', 3]]) {
    same(gl.countWords(t), n, JSON.stringify(t));
  }
});
await check('exactly at the limit is accepted; one over is named with its numbers', () => {
  const at = (n) => gl.answersTooLong(assignment, { p2_s0: { textAnswer: '😀'.repeat(n) } });
  same(at(200), [], '200 of 200');
  same(at(201), [{ unitId: 'q04', name: '3(a)', characters: 201, limit: 200 }], '201 of 200');
});
await check('without a limit in the package, 4,000 holds; an image unit has none', () => {
  const a = read(p => { delete p.problems[0].subsections[0].max_characters; }).assignment;
  same(gl.answersTooLong(a, { p0_s0: { textAnswer: 'x'.repeat(4001) } }).map(u => u.limit), [4000], 'default');
  same(gl.answersTooLong(a, { p1_s0: { textAnswer: 'x'.repeat(9000) } }), [], 'image unit');
});
await check('the builder refuses too, and shortens nothing', async () => {
  let err = null;
  try { await buildFor(sources(assignment, { p2_s0: { textAnswer: 'x'.repeat(201) } })); } catch (e) { err = e; }
  assert(err?.name === pkg.ANSWER_TOO_LONG, String(err));
});

// =====================================================
section('4. what the student sees');
const outDir = mkdtempSync(join(tmpdir(), 'gb-gradeloop-test-'));
const harness = join(outDir, 'render.mjs');
await build({
  stdin: {
    resolveDir: REPO, loader: 'tsx', sourcefile: 'render.tsx',
    contents: `
      import * as React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server';
      import ProblemRenderer from './components/ProblemRenderer';
      import PrintView from './components/PrintView';
      const r = (C, p) => renderToStaticMarkup(React.createElement(C, p));
      export const problem = (assignment, i, submissionData) => r(ProblemRenderer,
        { problem: assignment.problems[i], problemIndex: i, submissionData, onSubmissionChange: () => {}, gradeLoop: assignment.format !== undefined });
      export const print = (assignment, submissionData) => r(PrintView, { assignment, submissionData });`,
  },
  outfile: harness, format: 'esm', platform: 'node', target: 'es2022', bundle: true, jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty', '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty' },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  external: ['heic-to/csp', 'pdfjs-dist'],
  logLevel: 'silent',
});
const ui = await import(pathToFileURL(harness).href);
const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const W = words.GRADELOOP_WORDING;

for (const [where, html] of [['on screen', ui.problem(assignment, 0, {})], ['in the PDF', ui.print(assignment, answers())]]) {
  await check(`${where}: the package's names, once, and no letter by position`, () => {
    const t = textOf(html);
    assert(t.includes('Problem 1: Common-emitter stage'), 'the problem\'s name is missing');
    assert(!t.includes('Problem 1: Problem 1'), 'the name is doubled');
    for (const n of ['1(a)', '1(b)(i)', '1(b)(ii)']) assert(t.includes(n), `${n} is missing`);
    assert(!/Part \(?[a-z]\)?\b/i.test(t), /.{20}Part \(?[a-z].{20}/i.exec(t)?.[0]);
  });
}
await check('the word count shows only where words are asked for, and counts', () => {
  const t = textOf(ui.problem(assignment, 0, { p0_s1: { textAnswer: 'one two three' } }));
  assert(t.includes(W.words(3, 50)), t.slice(0, 600));
  assert(!textOf(ui.problem(assignment, 2, {})).includes('Asked for'), 'shown where none are asked for');
});
await check('the limit shows near it and over it, not before', () => {
  const at = (n) => textOf(ui.problem(assignment, 2, { p2_s0: { textAnswer: 'x'.repeat(n) } }));
  assert(!/characters/.test(at(100)), 'shown at 100 of 200');
  assert(at(190).includes(W.nearLimit(190, 200)) && at(200).includes(W.nearLimit(200, 200)), 'not shown near it');
  assert(at(201).includes(W.overLimit(201, 200)), 'not shown over it');
});
await check('the words are the ones given, letter for letter', () => same({
  1: W.words(12, 50), '2 near': W.nearLimit(190, 200), '2 over': W.overLimit(203, 200),
  '3 heading': W.tooLongHeading, '3 body': W.tooLongBody, '3 button': W.tooLongClose, 4: W.unknownPackage,
  5: W.damagedPackage, '8 submit': W.downloadSubmit, '2 over by one': W.overLimit(201, 200), '18 one': W.imagesMissing(1),
  6: W.referenceHeading, '7a': W.unreadableImage('plot.png'), '7b heading': W.replaceHeading, '7b body': W.replaceBody,
  '7b replace': W.replaceYes, '7b keep': W.replaceNo, '7c heading': W.otherBackupHeading, '7c body': W.otherBackupBody,
  '7c load': W.otherBackupYes, '7c keep': W.otherBackupNo, '8 contents': W.downloadContents, 9: W.building,
  15: W.imageKinds, 18: W.imagesMissing(3),
}, {
  1: 'Asked for: at least 50 words. You have 12.', '2 near': '190 of 200 characters',
  '2 over': 'Too long by 3 characters. Shorten this answer to download.',
  '3 heading': 'An answer is too long', '3 body': 'Shorten these answers, then download again:', '3 button': 'Back to my answers',
  4: 'This assignment file is newer than this version of the app. Reload the page to get the latest app, then open the file again.',
  5: "This assignment file is damaged or incomplete. Get the file again from your instructor's course page.",
  '8 submit': 'Hand in this file where your instructor asked.',
  '2 over by one': 'Too long by 1 character. Shorten this answer to download.',
  '18 one': '1 of your images is no longer in this browser. Your typed answers are kept. Add that image again before you download.',
  6: 'Reference material', '7a': 'plot.png cannot be opened. Try a JPEG or PNG, or take the photo again.',
  '7b heading': 'Replace your answers?',
  '7b body': 'Opening this file replaces the answers you have typed and the images you have added.',
  '7b replace': 'Replace my answers', '7b keep': 'Keep my answers',
  '7c heading': 'This backup is for a different assignment',
  '7c body': 'The backup was made for another assignment, or for an earlier version of this one. Opening the backup replaces the answers on screen.',
  '7c load': 'Open the backup anyway', '7c keep': 'Keep my answers',
  '8 contents': 'Your file holds your typed answers and your images, ready to hand in.', 9: 'Making your file...',
  15: 'PNG, JPG or HEIC. Large photos are made smaller for you.',
  18: '3 of your images are no longer in this browser. Your typed answers are kept. Add those images again before you download.',
}, 'words'));
await check('no line is still a placeholder', () => same(words.placeholdersLeft(), [], 'waiting'));
await check('the image box no longer states the old size limit', () => {
  const t = textOf(ui.problem(assignment, 1, {}));
  assert(!/3 MB/.test(t) && t.includes(W.imageKinds), t);
});
const app = readFileSync(join(REPO, 'App.tsx'), 'utf8');
await check('the instructions and the reference are drawn with their math', () => {
  assert(/<LatexContent content=\{state\.assignment\.preamble\} \/>/.test(app), 'preamble');
  assert(/<LatexContent content=\{gradeLoop\.reference\} \/>/.test(app), 'reference');
});

await check('the start screen has the words given, and none about a zip', () => {
  const start = app.slice(app.indexOf('How to Submit Your Assignment'), app.indexOf('{HOME_WORDING.demo}'));
  const t = textOf(start);
  // The three steps of 1 Jan 2027, 09:20 (E107), in place of the lines of 29 December.
  assert(app.includes("'Open the assignment file.',") && t.includes('{HOME_WORDING.howTo[0]}'), 'step 1');
  assert(app.includes("'Answer the questions.',") && t.includes('{HOME_WORDING.howTo[1]}'), 'step 2');
  assert(app.includes("'Download, and hand in the file where your instructor asked.',") && t.includes('{HOME_WORDING.howTo[2]}'), 'step 3');
  assert(!t.includes('Download submission') && !t.includes('Load assignment'), 'an older line is still there');
  assert(!/\bzip\b/i.test(t), 'a zip is still named');
  assert(!t.includes('.bsz') && !/'[^'\n]*\.bsz[^'\n]*',/.test(app.slice(app.indexOf('const HOME_WORDING'), app.indexOf('} as const;', app.indexOf('const HOME_WORDING')))), 'the home page names .bsz (17:08)');
});
await check('the line under the demo button, and the one for a file that is not an assignment, are the ones given', () => {
  assert(textOf(app).includes('Try a sample homework with typed answers, math and photos.'), 'under the demo button');
  assert(app.includes('"This file is not an assignment. Open the assignment file your instructor gave you.\\n\\n"'), 'not an assignment');
  assert(!/zip you printed your pages|assignment_spec\.json inside it/.test(app), 'the older line is still there');
});
await check('the demo is a package the reader accepts as it is, titled "(demo)"', () => {
  // `createdAt` and `updatedAt` are what the reader adds; they are not keys of the file (spec 1.0.1).
  const { createdAt, updatedAt, ...asPublished } = JSON.parse(JSON.stringify(demo.DEMO_ASSIGNMENT));
  const read = gl.readGradeLoopPackage(asPublished);
  assert(read.ok, read.detail);
  same(read.assignment, demo.DEMO_ASSIGNMENT, 'demo');
  assert(/\(demo\)$/.test(demo.DEMO_ASSIGNMENT.title), demo.DEMO_ASSIGNMENT.title);
  assert(demo.DEMO_ASSIGNMENT.assignment_fingerprint !== packageFile().assignment_fingerprint, 'fingerprint');
});

// =====================================================
section('5. an image answer, when it is added');
// A real canvas in Node, and the two browser calls the code makes of it.
globalThis.createImageBitmap = async (blob) => {
  const img = await loadImage(Buffer.from(await blob.arrayBuffer()));
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  return Object.assign(c, { close() {} });
};
globalThis.document = { createElement: () => {
  const c = createCanvas(1, 1);
  c.toBlob = (cb, type, q) => cb(new Blob([c.toBuffer(type, Math.round(q * 100))], { type }));
  return c;
} };
globalThis.FileReader = class {
  async readAsDataURL(b) { this.result = `data:${b.type};base64,${Buffer.from(await b.arrayBuffer()).toString('base64')}`; this.onload(); }
};
const imgMod = await (async () => {
  const outfile = join(outDir, 'answerImage.mjs');
  await build({ entryPoints: [join(REPO, 'services/answerImage.ts')], outfile, format: 'esm', target: 'es2022',
    bundle: true, external: ['heic-to/csp'], logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
})();
const pngFile = (w, h, draw) => {
  const c = createCanvas(w, h);
  draw?.(c.getContext('2d'));
  return new File([c.toBuffer('image/png')], 'plot.png', { type: 'image/png' });
};
const pixels = async (uri) => {
  const img = await loadImage(Buffer.from(uri.split(',')[1], 'base64'));
  const c = createCanvas(img.width, img.height);
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, at: (px, py) => [...x.getImageData(px, py, 1, 1).data] };
};
await check('a 4000 by 3000 photograph is kept at 1920 by 1440, as a JPEG', async () => {
  const uri = await imgMod.prepareAnswerImage(pngFile(4000, 3000, x => { x.fillStyle = '#336699'; x.fillRect(0, 0, 4000, 3000); }));
  const p = await pixels(uri);
  assert(imgMod.isJpegDataUri(uri), uri.slice(0, 40));
  same([p.w, p.h], [1920, 1440], 'size');
});
await check('a small image is not enlarged', async () => {
  const p = await pixels(await imgMod.prepareAnswerImage(pngFile(300, 200)));
  same([p.w, p.h], [300, 200], 'size');
});
for (const [w, h] of [[400, 300], [5000, 4000]]) {
  await check(`a clear background comes out white, not black (${w} by ${h})`, async () => {
    const p = await pixels(await imgMod.prepareAnswerImage(pngFile(w, h, x => { x.fillStyle = '#000'; x.fillRect(0, 0, w / 4, h / 4); })));
    assert(p.at(p.w - 5, p.h - 5).slice(0, 3).every(v => v > 250), `background ${p.at(p.w - 5, p.h - 5)}`);
    assert(p.at(5, 5).slice(0, 3).every(v => v < 10), `the drawing is lost: ${p.at(5, 5)}`);
  });
}
await check('a file that is not an image is refused at once, not left waiting', async () => {
  const bad = new File([new Uint8Array(4000).fill(90)], 'broken.jpg', { type: 'image/jpeg' });
  const outcome = await Promise.race([
    imgMod.prepareAnswerImage(bad).then(() => 'accepted', () => 'refused'),
    new Promise(r => setTimeout(() => r('still waiting'), 3000))]);
  same(outcome, 'refused', 'outcome');
});
await check('nothing hidden in the file is carried over: the kept image has no EXIF', async () => {
  const uri = await imgMod.prepareAnswerImage(pngFile(300, 200));
  const jpeg = Buffer.from(uri.split(',')[1], 'base64');
  assert(!jpeg.includes(Buffer.from('Exif\0\0', 'latin1')), 'EXIF');
});

const store = await (async () => {
  const outfile = join(outDir, 'answerStore.mjs');
  await build({ entryPoints: [join(REPO, 'services/answerStore.ts')], outfile, format: 'esm', target: 'es2022',
    bundle: true, external: ['heic-to/csp'], logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
})();
await check('the draft holds references, and the images come back unchanged and in order', async () => {
  const disk = new Map(), stored = new Map();
  await store.storeNewImages(answers(), stored, async (k, b) => { disk.set(k, b); return true; });
  const draft = JSON.stringify(store.withReferences(answers(), stored));
  assert(disk.size === 3 && !draft.includes('data:image'), draft.slice(0, 300));
  same(await store.restoreImages(JSON.parse(draft), new Map(), async k => disk.get(k) ?? null), { data: answers(), missing: 0 }, 'restored');
});
await check('an image the larger store did not take stays in the draft', async () => {
  const stored = new Map();
  await store.storeNewImages(answers(), stored, async () => false);
  same(store.withReferences(answers(), stored), answers(), 'draft');
});
await check('images the store has lost are counted, and the typed answers kept', async () => {
  const stored = new Map();
  await store.storeNewImages(answers(), stored, async () => true);
  const r = await store.restoreImages(store.withReferences(answers(), stored), new Map(), async () => null);
  same([r.missing, r.data.p0_s2.textAnswer, r.data.p0_s2.imageAnswers], [3, 'Plot attached.', []], 'restored');
});
await check('only an image no answer holds is given up', async () => {
  const stored = new Map();
  await store.storeNewImages(answers(), stored, async () => true);
  const key = stored.get(answers().p1_s0.imageAnswers[0]);
  const less = answers();
  less.p1_s0.imageAnswers = [];
  same([store.forgetUnused(less, stored), stored.size], [[key], 2], 'given up');
});

// =====================================================
section('6. answers are not replaced without asking');
const fall = fallSources().assignment;
const work = (submissionData) => ({ submissionData, pages: [], crops: {} });
await check('asked when answers would be lost and GradeLoop is on either side', () => {
  const typed = work({ p0_s0: { textAnswer: 'x' } });
  assert(gl.asksBeforeReplacing(assignment, assignment, typed), 'the same package again');
  assert(gl.asksBeforeReplacing(fall, assignment, typed), 'over Fall work');
  assert(gl.asksBeforeReplacing(assignment, fall, typed), 'a Fall file over GradeLoop work');
  assert(gl.asksBeforeReplacing(assignment, assignment, work({ p1_s0: { imageAnswers: [dataUri(IMAGES[0])] } })), 'photos');
});
await check('not asked when there is nothing to lose, nor between two Fall files', () => {
  assert(!gl.asksBeforeReplacing(assignment, assignment, work({})), 'empty');
  assert(!gl.asksBeforeReplacing(assignment, assignment, work({ p0_s0: { textAnswer: ' ' }, p1_s0: { imageAnswers: [] } })), 'emptied');
  assert(!gl.asksBeforeReplacing(fall, fall, work({ p0_s0: { textAnswer: 'x' } })), 'two Fall files');
});
await check('a backup is matched by fingerprint', () => {
  const fp = assignment.assignment_fingerprint;
  same(gl.backupMatch(assignment, fp), 'same', 'its own');
  same(gl.backupMatch(assignment, 'f'.repeat(64)), 'other', 'another assignment of the same course');
  same(gl.backupMatch(assignment, undefined), 'other', 'a Fall backup');
  same(gl.backupMatch(fall, fp), 'other', 'a GradeLoop backup over a Fall file');
  same(gl.backupMatch(fall, undefined), 'not-gradeloop', 'two of Fall\'s');
  same(gl.backupMatch(null, fp), 'not-gradeloop', 'nothing open');
});

// =====================================================
section('7. math in a typed answer, against the shared examples');
const { examples } = JSON.parse(readFileSync(join(REPO, 'tests/fixtures/gradeloop_math_examples.json'), 'utf8'));
await check(`all ${examples.length} examples split as written`, () => {
  assert(examples.length >= 25, 'examples are missing');
  for (const e of examples) {
    same(math.splitMath(e.answer), e.pieces.map(({ typesets, ...p }) => p), e.what);
  }
});
await check('each piece of math typesets, or fails, as written', () => {
  for (const e of examples) for (const p of e.pieces.filter(x => x.kind !== 'text')) {
    let ok = true;
    try { katex.renderToString(p.tex, { displayMode: p.kind === 'display', throwOnError: true, strict: false, trust: true, output: 'html' }); }
    catch { ok = false; }
    same(ok, p.typesets, `${e.what}: ${p.tex}`);
  }
});

// =====================================================
section('8. an Assignment Maker file is touched by none of it');
await check('its submission has no `format` and no fingerprint, and keeps its keys and names', async () => {
  const s = fallSources();
  s.submissionData.p0_s0 = { textAnswer: '' };
  const b = await buildFor(s, fallAssets());
  assert(!('format' in b.submissionJson) && !('assignment_fingerprint' in b.submissionJson), 'new keys');
  same(b.submissionJson.submission_data.p0s0.answer, '', 'an emptied answer is still ""');
  assert(b.entries.includes('p0s1_image_0.jpg') && b.entries.includes('p0s1_image_1.jpg'), 'image names');
});
await check('no length limit applies to it', () =>
  same(gl.answersTooLong(fall, { p0_s0: { textAnswer: 'x'.repeat(99999) } }), [], 'limit'));
await check('it renders as before: "Problem 1: One", "Part a", the size line', () => {
  const t = textOf(ui.problem(fall, 0, {}));
  assert(/Problem 1: One/.test(t) && /Part a/.test(t) && /up to 3 MB/.test(t), t.slice(0, 300));
  assert(!t.includes(W.imageKinds) && !/Asked for|characters|\[WORDS/.test(t), 'a GradeLoop line');
});

rmSync(outDir, { recursive: true, force: true });
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
