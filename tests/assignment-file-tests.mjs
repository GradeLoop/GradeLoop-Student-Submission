// =====================================================
// The Assignment File, spec 1.0.1: what the app accepts and what it refuses (order B2)
// =====================================================
//   node tests/assignment-file-tests.mjs
//
// Against `GRADELOOP_ASSIGNMENT_FILE_SPEC_1.0.1.md` (SHA-256 5ee15ff5...bacb), section 5:
//   1. one valid file per unit type, a page group of two parts beside a single handwritten part,
//      and a mixed file: each loads, with the page maximum read (missing means 1)
//   2. one planted fault each: each refused, with the sentence the student sees
//   3. the real files delivered for the phone tests load, pinned by SHA-256
//
// Invented assignments, no person's name. The test of record is CERTIFIER's seal; this is the
// builder's own.
// =====================================================

import { loadModule } from './captureSet.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

let passed = 0, failed = 0;
const results = [];
const check = async (name, fn) => {
  try { await fn(); passed++; results.push(`  PASS  ${name}`); }
  catch (err) { failed++; results.push(`  FAIL  ${name}\n          ${err.message}`); }
};
const section = (s) => results.push(`  ${s}`);
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const gl = await loadModule('services/gradeloopPackage.ts', 'af_gl.mjs');
const refusal = await loadModule('services/loadRefusal.ts', 'af_refusal.mjs');
const words = await loadModule('services/gradeloopWording.ts', 'af_words.mjs');

const FP = '9'.repeat(8) + '0123456789abcdef'.repeat(3) + '9'.repeat(8);
const unit = (id, name, submissionType, extra = {}) => ({
  id, name, description: `Question ${name}.`, points: 2.5, submissionType, ...extra,
});
const file = (problems, extra = {}) => ({
  format: 'gradeloop-student-package-1.0', assignment_fingerprint: FP, id: 'demo-af',
  courseCode: 'DEMO 101', title: 'Assignment File test', term: 'Winter 2027', kind: 'homework',
  inputMode: problems.some(p => p.subsections.some(u => u.submissionType === 'Handwritten')) ? 'handwritten' : 'electronic',
  preamble: 'Answer every part.', problems, reference: 'A table.', ...extra,
});
const problem = (n, subsections) => ({ id: `p${n}`, name: `Problem ${n}`, description: `Problem ${n}.`, subsections });

/** The 130B shape (order B5): a group of two parts, a single part, and a unit of 3 pages. */
const handwrittenFile = () => file([
  problem(1, [
    unit('q00', '1(a)', 'Handwritten', { max_pages: 1, page_group: 'g1' }),
    unit('q01', '1(b)', 'Handwritten', { max_pages: 1, page_group: 'g1' }),
    unit('q02', '1(c)', 'Handwritten'),
  ]),
  problem(2, [unit('q03', '2', 'Handwritten', { max_pages: 3 })]),
]);
const mixedFile = () => file([
  problem(1, [unit('q00', '1(a)', 'Text', { max_characters: 2000 }), unit('q01', '1(b)', 'Handwritten', { max_pages: 2 })]),
  problem(2, [unit('q02', '2', 'Image', { maxImages: 2 })]),
]);

// =====================================================
section('1. valid files load');
const VALID = [
  ['Text', () => file([problem(1, [unit('q00', '1', 'Text')])])],
  ['Text with minWords', () => file([problem(1, [unit('q00', '1', 'Text', { minWords: 50, max_characters: 3000 })])])],
  ['Image', () => file([problem(1, [unit('q00', '1', 'Image', { maxImages: 3 })])])],
  ['Text and Image', () => file([problem(1, [unit('q00', '1', 'Text and Image', { maxImages: 1, max_characters: 1000 })])])],
  ['Handwritten with max_pages', () => file([problem(1, [unit('q00', '1', 'Handwritten', { max_pages: 20 })])])],
  ['Handwritten without max_pages', () => file([problem(1, [unit('q00', '1', 'Handwritten')])])],
  ['a page group of two parts and a single handwritten part', handwrittenFile],
  ['a mixed file', mixedFile],
];
for (const [what, make] of VALID) {
  await check(`loads: ${what}`, () => {
    const r = gl.readGradeLoopPackage(make());
    assert(r.ok, JSON.stringify(r));
  });
}
await check('a handwritten unit without max_pages has a page maximum of 1', () => {
  const r = gl.readGradeLoopPackage(handwrittenFile());
  const u = r.assignment.problems[0].subsections[2];
  assert(u.max_pages === 1 && gl.maxPagesOf(u) === 1, JSON.stringify(u));
});
await check('the group, its maximum and the 3-page unit are kept as written', () => {
  const r = gl.readGradeLoopPackage(handwrittenFile());
  const [a, b] = r.assignment.problems[0].subsections;
  const two = r.assignment.problems[1].subsections[0];
  assert(a.page_group === 'g1' && b.page_group === 'g1' && a.max_pages === 1 && b.max_pages === 1, JSON.stringify([a, b]));
  assert(two.max_pages === 3 && two.page_group === undefined, JSON.stringify(two));
});
await check('inputMode is handwritten for a file with any handwritten unit, electronic for none', () => {
  assert(gl.readGradeLoopPackage(mixedFile()).assignment.inputMode === 'handwritten', 'mixed');
  assert(gl.readGradeLoopPackage(VALID[0][1]()).assignment.inputMode === 'electronic', 'typed');
});
await check('a typed unit has no page maximum after reading', () => {
  const u = gl.readGradeLoopPackage(mixedFile()).assignment.problems[0].subsections[0];
  assert(!('max_pages' in u) && !('page_group' in u), JSON.stringify(u));
});

// =====================================================
section('2. planted faults are refused, with the sentence');
const hw = (change) => () => { const f = handwrittenFile(); change(f); return f; };
const FAULTS = [
  ['an unknown format', 'unknown', hw(f => { f.format = 'gradeloop-student-package-1.1'; })],
  ['a fingerprint of the wrong length', 'damaged', hw(f => { f.assignment_fingerprint = FP.slice(2); })],
  ['a unit id not matching q and digits', 'damaged', hw(f => { f.problems[0].subsections[2].id = 'x02'; })],
  ['an unknown submissionType', 'damaged', hw(f => { f.problems[0].subsections[2].submissionType = 'Drawing'; })],
  ['a key not in sections 1 and 2, at the top', 'damaged', hw(f => { f.sheet = 'generic'; })],
  ['a key not in sections 1 and 2, in a problem', 'damaged', hw(f => { f.problems[0].solution = '42'; })],
  ['a key not in sections 1 and 2, in a unit', 'damaged', hw(f => { f.problems[0].subsections[2].rubric = 'full marks'; })],
  ['max_pages of 0', 'damaged', hw(f => { f.problems[1].subsections[0].max_pages = 0; })],
  ['max_pages of 21', 'damaged', hw(f => { f.problems[1].subsections[0].max_pages = 21; })],
  ['max_pages of a fraction', 'damaged', hw(f => { f.problems[1].subsections[0].max_pages = 1.5; })],
  ['max_pages on a typed unit', 'damaged', () => { const f = mixedFile(); f.problems[0].subsections[0].max_pages = 2; return f; }],
  ['a page group across two problems', 'damaged', hw(f => {
    f.problems[0].subsections[1].page_group = 'g2';
    f.problems[0].subsections[2] = { ...f.problems[0].subsections[2], page_group: 'g2' };
    f.problems[1].subsections[0] = { ...f.problems[1].subsections[0], page_group: 'g1', max_pages: 1 };
  })],
  ['units of a group not next to each other', 'damaged', hw(f => {
    const s = f.problems[0].subsections;
    f.problems[0].subsections = [s[0], s[2], s[1]];
  })],
  ['different max_pages within a group', 'damaged', hw(f => { f.problems[0].subsections[1].max_pages = 2; })],
  ['page_group on a typed unit', 'damaged', () => { const f = mixedFile(); f.problems[0].subsections[0].page_group = 'g1'; return f; }],
  // Beyond the section 5 list, from sections 2 and 3:
  ['a page group of one unit', 'damaged', hw(f => { f.problems[0].subsections[2].page_group = 'g9'; })],
  ['max_characters on a handwritten unit', 'damaged', hw(f => { f.problems[1].subsections[0].max_characters = 100; })],
  ['maxImages on a handwritten unit', 'damaged', hw(f => { f.problems[1].subsections[0].maxImages = 1; })],
  ['inputMode electronic with a handwritten unit', 'damaged', hw(f => { f.inputMode = 'electronic'; })],
  ['inputMode handwritten with no handwritten unit', 'damaged', () => ({ ...VALID[0][1](), inputMode: 'handwritten' })],
  ['an empty page_group', 'damaged', hw(f => { f.problems[0].subsections[0].page_group = ''; f.problems[0].subsections[1].page_group = ''; })],
];
for (const [what, why, make] of FAULTS) {
  await check(`refused as ${why}: ${what}`, () => {
    const r = gl.readGradeLoopPackage(make());
    assert(!r.ok && r.why === why, JSON.stringify(r).slice(0, 240));
    const shown = refusal.gradeLoopLoadRefusal(r);
    const sentence = why === 'unknown' ? words.GRADELOOP_WORDING.unknownPackage : words.GRADELOOP_WORDING.damagedPackage;
    assert(shown.message === sentence, shown.message);
    assert(shown.detail === r.detail && !shown.message.includes(r.detail), 'the reason is for the console only');
  });
}

// =====================================================
section('3. real files load, byte for byte as delivered');
// ENG 6 Mini-Project 1, made by GradeLoop (coordinator 1152, 1205, 1241), and the photo-test file
// for the GBGEN2 phone run (coordinator 1117). No student data in any of them.
const REAL = [
  ['ENG 6 MP1 Pre-Lab, GradeLoop 1.6.0 (30 Dec 2026)', 'eng6_mp1_prelab_1.6.0.json', 'c07d4bbe3d69ac9d7e4f1ba2be5bedb65b84387527e1ae199c32121d4ec41878', 'electronic', 10],
  ['ENG 6 MP1 Post-Lab, GradeLoop 1.6.0 (30 Dec 2026)', 'eng6_mp1_postlab_1.6.0.json', '2f7c945c9b37d39009c1744e336b667f9afb7ba7d991b8d7734690f6c4526faf', 'electronic', 12],
  ['ENG 6 MP1 Post-Lab, GradeLoop 1.5.1 (28 Dec 2026)', 'eng6_mp1_postlab_1.5.1.json', '7d70ee188a858fa0fd28816d83e0ad8014c4c78da6bccd150fb127d101f0c471', 'electronic', 12],
  ['GBGEN2 photo test (coordinator 1117)', 'gbgen2_photo_test.json', 'e7247b9078e11223a789dd5b8940b5fe5ce9c21c766a6d4c719b0ea3a8378a52', 'handwritten', 3],
];
for (const [what, name, sha, mode, units] of REAL) {
  await check(`loads: ${what}`, () => {
    const bytes = readFileSync(join(FIXTURES, name)); // E239 bytes: hashed as bytes
    const got = createHash('sha256').update(bytes).digest('hex');
    assert(got === sha, `${name} is not the file recorded: ${got}`);
    const r = gl.readGradeLoopPackage(JSON.parse(bytes.toString('utf8')));
    assert(r.ok, JSON.stringify(r));
    assert(r.assignment.inputMode === mode, r.assignment.inputMode);
    assert(r.assignment.problems.flatMap(p => p.subsections).length === units, 'unit count');
  });
}
await check('the photo test: 1(a) alone, 1(b) and 1(c) one group, each page maximum 1', () => {
  const r = gl.readGradeLoopPackage(JSON.parse(readFileSync(join(FIXTURES, 'gbgen2_photo_test.json'), 'utf8')));
  const [a, b, c] = r.assignment.problems[0].subsections;
  assert(a.page_group === undefined && b.page_group === 'g1' && c.page_group === 'g1', 'groups');
  assert([a, b, c].every(u => u.max_pages === 1 && u.submissionType === 'Handwritten'), 'maximums');
  assert(r.assignment.title === 'GBGEN2 photo test', r.assignment.title);
});

console.log('\nThe Assignment File, spec 1.0.1 (B2)\n');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
