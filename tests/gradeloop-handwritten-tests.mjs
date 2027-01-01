// =====================================================
// A GradeLoop handwritten file on the generic page: choices, stops, the Submission File (B3 to B5)
// =====================================================
//   node tests/gradeloop-handwritten-tests.mjs
//
// Against Assignment File spec 1.0.1 (2, 3) and Submission File spec 1.0.1 (3):
//   1. the choices are the units and the groups, nothing else (H2)
//   2. the stops: a page with no part (H5), a unit or a group over its maximum (H1), with the
//      cleared sentences; fewer pages than the maximum passes
//   3. the Submission File: per-page template and layout id, no top-level layout id, handwritten
//      units {answer: null} with no images_submitted, one crop per page and unit, a grouped page
//      under each unit of its group with one page_file, unit_id beside part_id
//   4. the photo-test copy in the app is the fixture
//   5. the answers PDF as handed in (spec 3.4, work order of 31 Dec 2026 T1): each unit's pages,
//      no name page; fixed_layout.pages matches; the self-check names the pages handed in (T2)
// Invented assignments and invented pages; no photograph.
// =====================================================

import { readFileSync } from 'node:fs';
import { loadModule } from './captureSet.mjs';
import { bytesFor } from './packageFixtures.mjs';

let passed = 0, failed = 0;
const results = [];
const check = async (name, fn) => {
  try { await fn(); passed++; results.push(`  PASS  ${name}`); }
  catch (err) { failed++; results.push(`  FAIL  ${name}\n          ${err.message}`); }
};
const section = (s) => results.push(`  ${s}`);
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const same = (a, e, msg) => { const x = JSON.stringify(a), y = JSON.stringify(e); if (x !== y) throw new Error(`${msg}\n          expected: ${y}\n          actual:   ${x}`); };

const gl = await loadModule('services/gradeloopPackage.ts', 'glh_gl.mjs');
const hw = await loadModule('services/gradeloopHandwritten.ts', 'glh_hw.mjs');
const sub = await loadModule('services/submissionPackage.ts', 'glh_sub.mjs');
const photo = await loadModule('services/photoTest.ts', 'glh_photo.mjs');
const sc = await loadModule('services/selfCheck.ts', 'glh_sc.mjs');
const pi = await loadModule('services/personalInfo.ts', 'glh_pi.mjs');
const steps = await loadModule('services/gradeloopSteps.ts', 'glh_steps.mjs');

const FP = 'ab'.repeat(32);
const unit = (id, name, extra = {}) => ({ id, name, description: '.', points: 2, submissionType: 'Handwritten', ...extra });
/** The 130B shape (B5): a group of two parts, a single part, and a unit of 3 pages. */
const file = () => ({
  format: 'gradeloop-student-package-1.0', assignment_fingerprint: FP, id: 'demo-130b-shape',
  courseCode: 'DEMO 301', title: 'Mock 130B', inputMode: 'handwritten', preamble: '',
  problems: [
    { id: 'p1', name: 'Problem 1', description: '.', subsections: [
      unit('q00', '1(a)', { max_pages: 1, page_group: 'g1' }), unit('q01', '1(b)', { max_pages: 1, page_group: 'g1' }),
      unit('q02', '1(c)') ] },
    { id: 'p2', name: 'Problem 2', description: '.', subsections: [unit('q03', '2', { max_pages: 3 })] },
  ],
});
const a = hw.asGenericSheet(gl.readGradeLoopPackage(file()).assignment);

/** Pages and their crops, labelled as given ('' for none). */
const pagesLabelled = (labels) => {
  const pages = [], crops = {};
  labels.forEach((choice, i) => {
    const id = `pg${i + 1}`;
    pages.push({ id, file: `page_${i + 1}.jpg`, width: 1650, height: 2200,
      registration: { status: 'ok', k: 1, n: 1, layoutId: i % 2 ? '5F0B10BC' : '0019F273', template: i % 2 ? 'GBGEN1' : 'GBGEN2',
        marksFound: 4, marksDetected: ['NW', 'NE', 'SW', 'SE'], marksDeclined: [], residualMm: 0.2 } });
    const key = `gen@${id}`;
    crops[key] = { regionId: key, mapRegionId: 'gen', partId: choice, partIds: choice ? [choice] : [], partSource: 'student',
      pageK: 1, isDrawing: false, maxPoints: 0, cropSource: 'registration', review: 'not_reviewed', qualityFlags: [],
      file: `crops/${key}.jpg`, width: 1200, height: 1300, fromPage: id, inkVerdict: 'ink', inkBox: null };
  });
  return { pages, crops };
};

// =====================================================
section('1. the choices (H2)');
await check('one choice per single handwritten unit, one per group, in the file\'s order', () => {
  same(a.parts.map(p => [p.part_id, p.label]), [['group:g1', '1(a) and 1(b)'], ['q02', '1(c)'], ['q03', '2']], 'choices');
});
await check('a group choice stands for its units, a unit choice for itself', () => {
  same(hw.unitsOfChoice(a, 'group:g1').map(u => u.id), ['q00', 'q01'], 'group');
  same(hw.unitsOfChoice(a, 'q03').map(u => u.id), ['q03'], 'unit');
});

// =====================================================
section('2. the stops (H1, H5)');
const stops = (labels) => { const { pages, crops } = pagesLabelled(labels); return hw.handInStops(a, crops, pages); };
await check('every unit and group within its maximum, fewer than the maximum included: no stop', () =>
  same(stops(['group:g1', 'q02', 'q03', 'q03']), [], 'stops'));
await check('seal 169 q1: no page at all, the download stops and says so', () =>
  same(stops([]), [hw.NO_PAGE_STOP], 'stops'));
await check('17:20 item 3: an unread photo not kept stops the download, naming it', () => {
  const { pages, crops } = pagesLabelled(['q02']);
  pages.push({ id: 'bad', file: 'page_2.jpg', width: 1, height: 1, registration: { status: 'failed' } });
  same(hw.handInStops(a, crops, pages), [hw.unreadStop(2)], 'stops');
});
await check('17:20 item 3: only unread photos, none kept: they are named, not "No page added"', () => {
  const pages = [{ id: 'bad', file: 'page_1.jpg', width: 1, height: 1, registration: { status: 'failed' } }];
  same(hw.handInStops(a, {}, pages), [hw.unreadStop(1)], 'stops');
});
await check('17:20 item 3: a kept photo filed under a question does not stop', () => {
  const { pages, crops } = pagesLabelled(['q02']);
  const kept = { id: 'k', file: 'page_2.jpg', width: 1650, height: 2200, registration: { status: 'failed', keptByStudent: true } };
  pages.push(kept);
  const rec = hw.keptPageCrop(kept, 'c');
  crops[rec.regionId] = { ...rec, partId: 'q03', partIds: ['q03'] };
  same(hw.handInStops(a, crops, pages), [], 'stops');
});
await check('spec H3: one PDF may add the page maximums plus 10 (this file: 1 + 1 + 3 = 5, so 15)', () => {
  const { total } = steps.handwrittenAllowance(a);
  assert(total === 5 && steps.pdfLimit(total) === 15, `total ${total}, limit ${steps.pdfLimit(total)}`);
});
const SRC_STEPS = readFileSync('components/GradeLoopSteps.tsx', 'utf8');
await check('spec H3: the step screen passes that limit to the uploader', () =>
  assert(/pdfMaxPages=\{pdfLimit\(total\)\}/.test(SRC_STEPS), 'the uploader is not given pdfLimit(total)'));
await check('H5: a page with no question names the page (20:55 point 1: "question")', () =>
  same(stops(['group:g1', '', 'q02']), ['Page 2 has no question chosen. Choose its question, or remove the page.'], 'stops'));
await check('H1, a unit over by one: the E196 sentence', () =>
  same(stops(['q02', 'q02']), ['Question 1(c) allows 1 page; you have 2. Remove one, or move it to the question it belongs to.'], 'stops'));
await check('H1, a unit over by more: the E200 sentence', () =>
  same(stops(['q03', 'q03', 'q03', 'q03', 'q03']), ['Question 2 allows 3 pages; you have 5. Remove 2, or move them to the question they belong to.'], 'stops'));
await check('H1, a group, counted once per page', () =>
  same(stops(['group:g1', 'group:g1']), ['1(a) and 1(b) share 1 page; you have 2. Remove one, or move it to the question it belongs to.'], 'stops'));

// =====================================================
section('3. the Submission File, section 3');
const { pages, crops } = pagesLabelled(['group:g1', 'q02', 'q03', 'q03']);
const json = sub.buildSubmissionJson({ assignment: a, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC',
  pages, crops, now: '2027-01-04T18:00:00.000Z' });
await check('format first, the fingerprint second, input mode handwritten, no top-level layout id', () => {
  same(Object.keys(json).slice(0, 2), ['format', 'assignment_fingerprint'], 'first keys');
  assert(json.input_mode === 'handwritten' && !('layout_id' in json), JSON.stringify(Object.keys(json)));
});
await check('every handwritten unit is {answer: null}, with no images_submitted', () =>
  same(json.submission_data, { q00: { answer: null }, q01: { answer: null }, q02: { answer: null }, q03: { answer: null } }, 'submission_data'));
await check('each page says its own template and layout id', () =>
  same(json.pages.map(p => [p.template, p.layout_id]), [['GBGEN2', '0019F273'], ['GBGEN1', '5F0B10BC'], ['GBGEN2', '0019F273'], ['GBGEN1', '5F0B10BC']], 'pages'));
await check('one crop per page and unit; the grouped page under each of its units, one page_file', () => {
  same(Object.keys(json.crops), ['q00_1', 'q01_1', 'q02_1', 'q03_1', 'q03_2'], 'keys');
  assert(json.crops.q00_1.page_file === 'page_1.jpg' && json.crops.q01_1.page_file === 'page_1.jpg', 'group page_file');
  same(Object.values(json.crops).map(c => c.file), ['crops/q00_1.jpg', 'crops/q01_1.jpg', 'crops/q02_1.jpg', 'crops/q03_1.jpg', 'crops/q03_2.jpg'], 'files');
});
await check('unit_id right after part_id; part_id is the unit\'s name; max_points its points; numbered within the unit', () => {
  const c = json.crops.q03_2;
  same(Object.keys(c).slice(0, 3), ['region_id', 'part_id', 'unit_id'], 'key order');
  assert(c.part_id === '2' && c.unit_id === 'q03' && c.max_points === 2 && c.part_page === 2 && c.part_pages === 2, JSON.stringify(c));
});
await check('an Assignment Maker generic file is untouched: layout id kept, no unit_id, no template', () => {
  const fall = { ...a, format: undefined, assignment_fingerprint: undefined };
  delete fall.format; delete fall.assignment_fingerprint;
  const j = sub.buildSubmissionJson({ assignment: fall, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC',
    pages: pages.map(p => ({ ...p, registration: { ...p.registration, template: undefined } })), crops, now: '2027-01-04T18:00:00.000Z' });
  assert(j.layout_id === '5F0B10BC' && !('template' in j.pages[0]) && Object.values(j.crops).every(c => !('unit_id' in c)), JSON.stringify(j.pages[0]));
});

// =====================================================
section('4. the photo test');
await check('the app\'s copy of the photo-test file is the fixture', () =>
  same(photo.PHOTO_TEST_ASSIGNMENT_FILE, JSON.parse(readFileSync('tests/fixtures/gbgen2_photo_test.json', 'utf8')), 'photo test'));

// =====================================================
section('5. the answers PDF as handed in (spec 3.4; T1) and the complete line (T2)');
/** Builds the whole archive for pages labelled as given, and reads it back as the app does. */
const buildAll = async (assignment, labels, unreadable = 0) => {
  const { pages, crops } = pagesLabelled(labels);
  // Photos the app could not read: kept in pages (spec 3.2), no crop.
  for (let i = 0; i < unreadable; i++) {
    pages.push({ id: `bad${i}`, file: `page_${pages.length + 1}.jpg`, width: 1650, height: 2200,
      registration: { status: 'failed', marksFound: 2, marksDetected: ['NW', 'NE'], marksDeclined: [] } });
  }
  const blobs = {};
  pages.forEach((p, i) => { blobs[p.id] = bytesFor(100 + i, 2000 + i); });
  for (const c of Object.values(crops)) blobs[sub.cropBlobKey(c.regionId)] = bytesFor(300 + c.width, 1500);
  const s = { assignment, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC', pages, crops, now: '2027-01-04T18:00:00.000Z' };
  const built = await sub.buildSubmissionPackage({ ...s, personalInfoConfirmation: pi.confirmPersonalInfo(s) },
    { readBlob: async (k) => blobs[k] ?? null, downsampleImage: async (u) => u });
  const bytes = await built.zip.generateAsync({ type: 'uint8array' });
  const pdfName = built.submissionJson.fixed_layout.file;
  const pdf = await built.zip.file(pdfName).async('binarystring');
  return { json: built.submissionJson, pdfPages: sc.pdfPages(pdf).count, pdf, check: await sc.checkBuiltSuitcase(bytes, true) };
};
/** The shape of the 31 December test run: three parts of one page each; two pages handed in. */
const three = hw.asGenericSheet(gl.readGradeLoopPackage({ ...file(), id: 'demo-three-parts', problems: [
  { id: 'p1', name: 'Problem 1', description: '.', subsections: [unit('q00', '1(a)'), unit('q01', '1(b)')] },
  { id: 'p2', name: 'Problem 2', description: '.', subsections: [unit('q02', '2')] },
] }).assignment);
const handedIn2 = await buildAll(three, ['q00', 'q01']);
await check('3 units, 2 pages handed in: the answers PDF has 2 pages, and fixed_layout.pages says 2', () => {
  assert(handedIn2.pdfPages === 2, `PDF pages ${handedIn2.pdfPages}`);
  assert(handedIn2.json.fixed_layout.pages === 2, `fixed_layout.pages ${handedIn2.json.fixed_layout.pages}`);
});
await check('no name page: neither "Name" nor "Student ID" is drawn', () =>
  assert(!/\(Name\)|\(Student ID\)/.test(handedIn2.pdf), 'a name page is in the PDF'));
await check('fixed_layout.parts: every handwritten unit with its maximum; an unanswered unit has first_page 0', () =>
  same(handedIn2.json.fixed_layout.parts, [
    { part_id: 'q00', allotment: 1, first_page: 1, placed: ['q00_1'], fitted: false },
    { part_id: 'q01', allotment: 1, first_page: 2, placed: ['q01_1'], fitted: false },
    { part_id: 'q02', allotment: 1, first_page: 0, placed: [], fitted: false },
  ], 'parts'));
await check('T2: the self-check reads the file as complete and names the 2 pages handed in', () => {
  assert(handedIn2.check.ok && handedIn2.check.handedIn === 2 && handedIn2.check.pages === 2, JSON.stringify(handedIn2.check));
  same(sc.selfCheckHeading(handedIn2.check), 'Your submission file is complete: 2 pages.', 'heading');
});
const grouped = await buildAll(a, ['group:g1', 'q02', 'q03', 'q03']);
await check('a grouped page is drawn once: 4 pages handed in, 4 pages in the PDF; both parts of the group point at page 1', () => {
  assert(grouped.pdfPages === 4 && grouped.json.fixed_layout.pages === 4, `pages ${grouped.pdfPages}`);
  same(grouped.json.fixed_layout.parts.map(p => [p.part_id, p.first_page, p.allotment]),
    [['q00', 1, 1], ['q01', 1, 1], ['q02', 2, 1], ['q03', 3, 3]], 'first pages');
  assert(grouped.check.ok && grouped.check.handedIn === 4, JSON.stringify(grouped.check));
});
const withBad = await buildAll(three, ['q00', 'q01'], 1);
await check('seal 169 q2: an unreadable photo stays in the file but is not counted: "2 pages"', () => {
  assert(withBad.json.pages.length === 3, `pages in payload ${withBad.json.pages.length}`);
  assert(withBad.check.handedIn === 2, JSON.stringify(withBad.check));
  same(sc.selfCheckHeading(withBad.check), 'Your submission file is complete: 2 pages.', 'heading');
});
// E236: a page the app could not read, kept by the student and filed under 1(b).
{
  const { pages, crops } = pagesLabelled(['q00']);
  const kept = { id: 'kept1', file: 'page_2.jpg', width: 1650, height: 2200,
    registration: { status: 'failed', marksFound: 1, marksDetected: ['NW'], marksDeclined: [], keptByStudent: true } };
  pages.push(kept);
  const rec = hw.keptPageCrop(kept, 'cap-kept');
  crops[rec.regionId] = { ...rec, partId: 'q01', partIds: ['q01'], file: `crops/${rec.regionId}.jpg` };
  const blobs = {};
  pages.forEach((p, i) => { blobs[p.id] = bytesFor(100 + i, 2000 + i); });
  for (const c of Object.values(crops)) blobs[sub.cropBlobKey(c.regionId)] = bytesFor(300 + (c.width % 500), 1500);
  const st = { assignment: three, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC', pages, crops, now: '2027-01-04T18:00:00.000Z' };
  const built = await sub.buildSubmissionPackage({ ...st, personalInfoConfirmation: pi.confirmPersonalInfo(st) },
    { readBlob: async (k) => blobs[k] ?? null, downsampleImage: async (u) => u });
  const j = built.submissionJson;
  const check2 = await sc.checkBuiltSuitcase(await built.zip.generateAsync({ type: 'uint8array' }), true);
  await check('E236: a kept page stays "failed", names GBGEN2 and its layout id, and says kept_by_student', () => {
    const pg = j.pages[1];
    assert(pg.registration === 'failed' && pg.template === 'GBGEN2' && pg.layout_id === '0019F273' && pg.kept_by_student === true, JSON.stringify(pg));
    assert(!('kept_by_student' in j.pages[0]), 'a read page carries the field');
  });
  await check('E236: its whole photo is filed under the question named, as a direct capture', () => {
    const c = j.crops.q01_1;
    assert(c && c.unit_id === 'q01' && c.page_file === 'page_2.jpg' && c.crop_source === 'direct_capture', JSON.stringify(c));
  });
  await check('E236: the file is complete and counts the kept page: "2 pages"', () => {
    assert(check2.ok && check2.handedIn === 2, JSON.stringify(check2));
  });
}
const one = await buildAll(three, ['q02']);
await check('one page handed in: "1 page", singular', () =>
  same(sc.selfCheckHeading(one.check), 'Your submission file is complete: 1 page.', 'heading'));
await check('an Assignment Maker file keeps the cleared sentence on the answers PDF (Ruling 42, 7 pages)', () =>
  same(sc.selfCheckHeading({ ok: true, pages: 7, problems: [] }), 'Your submission file is complete: 7 pages.', 'heading'));

// =====================================================
section('6. the words of 20:55 points 1, 2 and 4 (E107), GradeLoop files only');
const qf = await loadModule('services/qualityFlags.ts', 'glh_qf.mjs');
await check('point 1: no "part" in any stop sentence on a GradeLoop file', () => {
  const all = [
    ...stops(['group:g1', '', 'q02']), ...stops(['q02', 'q02']), ...stops(['q03', 'q03', 'q03', 'q03', 'q03']), ...stops(['group:g1', 'group:g1']),
  ];
  assert(all.length === 4 && all.every(t => !/\bparts?\b/i.test(t) && /question/.test(t)), all.join(' | '));
});
await check('point 4: the stop panel names the button as shown: "Fix these, then press Download again:"', () =>
  same(hw.HAND_IN_STOP_WORDING, { heading: 'Nothing was downloaded yet', body: 'Fix these, then press Download again:', close: 'Back to my pages' }, 'panel'));
await check('point 4: an incomplete GradeLoop file says "Press Download once more."; the Assignment Maker line is kept', () => {
  const bad = { ok: false, pages: 1, problems: ['x'] };
  same([sc.selfCheckHeading(bad, true), sc.selfCheckHeading(bad), sc.GRADELOOP_INCOMPLETE, sc.SELF_CHECK_WORDING.incomplete],
    ['Press Download once more.', 'Please press Download submission once more.', 'Press Download once more.', 'Please press Download submission once more.'], 'lines');
});
{
  const FLAGS = [qf.QUALITY_FLAG_LOW_CONTRAST, qf.QUALITY_FLAG_BLURRY, 'another flag'];
  const { pages, crops } = pagesLabelled(['q00', '']);
  for (const c of Object.values(crops)) c.qualityFlags = [...FLAGS];
  const glJson = sub.buildSubmissionJson({ assignment: three, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC', pages, crops, now: '2027-01-04T18:00:00.000Z' });
  const fall = { ...three }; delete fall.format; delete fall.assignment_fingerprint;
  const fallJson = sub.buildSubmissionJson({ assignment: fall, submissionData: {}, isHandwritten: true, layoutId: '5F0B10BC',
    pages: pages.map(p => ({ ...p, registration: { ...p.registration, template: undefined } })), crops, now: '2027-01-04T18:00:00.000Z' });
  await check('point 2 (declared output change): a GradeLoop file writes the two flags with a colon, and no em-dash', () => {
    const written = Object.values(glJson.crops).map(c => c.quality_flags);
    same(written[0], ['Low contrast: the writing may be hard to read. More even light usually fixes it.',
      'This page looks blurry: worth retaking now while you still have the paper.', 'another flag'], 'labelled page');
    assert(written[1][0].startsWith('Low contrast:') && written[1].at(-1) === 'unlabelled', JSON.stringify(written[1]));
    assert(!JSON.stringify(glJson.crops).includes('\u2014'), 'an em-dash is in the file');
  });
  await check('point 2: an Assignment Maker file writes the two flags as before, byte for byte (freeze)', () => {
    const written = Object.values(fallJson.crops).map(c => c.quality_flags);
    same(written[0], FLAGS, 'labelled page');
    assert(written[0][0] === 'Low contrast \u2014 the writing may be hard to read. More even light usually fixes it.'
      && written[0][1] === 'This page looks blurry \u2014 worth retaking now while you still have the paper.', JSON.stringify(written[0]));
  });
  await check('point 2: the mapping is idempotent and leaves other flags alone', () =>
    same(qf.gradeLoopQualityFlags(qf.gradeLoopQualityFlags(FLAGS)), qf.gradeLoopQualityFlags(FLAGS), 'twice'));
}

console.log('\nGradeLoop handwritten: choices, stops, Submission File (B3 to B5)\n');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
