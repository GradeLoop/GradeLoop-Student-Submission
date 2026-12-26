// =====================================================
// Empty and short answers, listed when Download is pressed
// =====================================================
//   node tests/unfinished-tests.mjs
//
// Order of 26 December 2026, A1: every empty answer and every answer under its
// word count is listed; nothing is blocked. The page itself, and the file that
// "Download anyway" saves, are in `tests/gradeloop-browser.mjs`.
// =====================================================

import { readFileSync } from 'node:fs';
import { loadModule } from './captureSet.mjs';
import { answers, packageFile } from './gradeloopFixtures.mjs';

let passed = 0, failed = 0;
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  a === e ? passed++ : failed++;
  console.log(`  ${a === e ? 'PASS' : 'FAIL'}  ${name}${a === e ? '' : `\n          expected: ${e}\n          actual:   ${a}`}`);
};

const { unfinishedAnswers } = await loadModule('services/unfinished.ts', 'unf.mjs');
const { plural } = await loadModule('services/plural.ts', 'unf_plural.mjs');
const { readGradeLoopPackage } = await loadModule('services/gradeloopPackage.ts', 'unf_gl.mjs');

console.log('\nEmpty and short answers\n');

const homework = readGradeLoopPackage(packageFile()).assignment;
const words = (n) => Array(n).fill('word').join(' ');
const IMG = 'data:image/jpeg;base64,/9j/';

check('nothing answered: every answer is listed, by the assignment\'s own names, in its order',
  unfinishedAnswers(homework, {}),
  ['1(a) is empty.', '1(b)(i) is empty.', '1(b)(ii) is empty.', '2 is empty.', '3(a) is empty.', '3(b) is empty.']);
check('a short answer is named with both numbers; spaces alone are empty; an untouched answer is empty',
  unfinishedAnswers(homework, answers()),
  ['1(b)(i) has 17 of 50 words.', '3(a) is empty.', '3(b) is empty.']);

const full = {
  p0_s0: { textAnswer: 'x' }, p0_s1: { textAnswer: words(50) }, p0_s2: { textAnswer: 'x' },
  p1_s0: { imageAnswers: [IMG] }, p2_s0: { textAnswer: 'x' }, p2_s1: { textAnswer: 'x' },
};
check('everything answered: nothing to say', unfinishedAnswers(homework, full), []);
check('one word under is short, and exactly the number asked for is not',
  unfinishedAnswers(homework, { ...full, p0_s1: { textAnswer: words(49) } }), ['1(b)(i) has 49 of 50 words.']);
check('text and image: an image alone is an answer',
  unfinishedAnswers(homework, { ...full, p0_s2: { imageAnswers: [IMG] } }), []);
check('an image answer whose images were all removed is empty',
  unfinishedAnswers(homework, { ...full, p1_s0: { imageAnswers: [] } }), ['2 is empty.']);

const older = { courseCode: 'TEST7', title: 'Older kind', problems: [
  { name: 'One', subsections: [
    { name: 'Gain', submissionType: 'Text', minWords: 20 },
    { name: 'Why', submissionType: 'AI Graded: Short' },
    { name: 'Plot', submissionType: 'Image' }] },
  { name: 'Two', subsections: [{ name: 'Only', submissionType: 'AI Graded: Binary' }] }] };
check('the older kind: named as its page numbers them, against the lower number it shows',
  unfinishedAnswers(older, { p0_s0: { textAnswer: 'x' }, p0_s1: { aiAnswer: 'one two three' } }),
  ['1(b) has 3 of 50 words.', '1(c) is empty.', '2 is empty.']);
check('a handwritten assignment has its own list', unfinishedAnswers({ ...older, inputMode: 'handwritten' }, {}), []);

check('a count of one is singular, and only one',
  [0, 0.5, 1, 1.5, 2].map(n => plural(n, 'problem')),
  ['0 problems', '0.5 problems', '1 problem', '1.5 problems', '2 problems']);

// ---------- wiring ----------
const code = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const app = code('App.tsx');
const run = app.slice(app.indexOf('const runSubmissionDownload'), app.indexOf('downloadBlob(zipBlob'));
check('App: asked before anything is built, and only while not yet answered',
  [run.indexOf('unfinishedAnswers(') > 0, run.indexOf('unfinishedAnswers(') < run.indexOf('buildPdfBytes('), /lines\.length > 0 && !ack\.unfinished/.test(run)],
  [true, true, true]);
const bar = code('components/Sidebar.tsx');
check('Save Backup is offered in one place', [(app.match(/^\s*Save Backup\s*$/gm) ?? []).length, (bar.match(/Save Backup/g) ?? []).length], [1, 0]);

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
