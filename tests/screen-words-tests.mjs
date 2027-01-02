// =====================================================
// The screen words of E107 are in the build, and no draft is left among them
// =====================================================
// Coordinator, 31 December 2026, 18:46 (E107), section 3: "Every string above in the build; no
// draft left among them (a test lists them)". Each row of the order's section 2 is listed here
// with the file that carries it; the words are read from the module where they are built, or from
// the source where they are written in a component. The drafts they replaced are listed too, and
// must not be back. The step-by-step browser run (`tests/steps-browser.mjs`) sees the same words on
// screen.
//
// Also the clarity review's finding 17: no em-dash in any string a student is shown, on either
// path. The two exceptions are lines that go into the submission file as quality flags, so
// changing them would change what a grader receives; they are named below and stay until ruled.
//
//   node tests/screen-words-tests.mjs
// =====================================================

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { loadModule } from './captureSet.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const src = (f) => readFileSync(join(REPO, f), 'utf8');

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

console.log('\nE107 screen words (coordinator 31 Dec 2026, 18:46)\n');

const STEPS = await loadModule('services/gradeloopSteps.ts', 'screen_words_steps.mjs');
const { STEPS_WORDING: W } = STEPS;
const FILES = {
  welcome: src('components/PrivacyNotice.tsx'),
  app: src('App.tsx'),
  steps: src('components/GradeLoopSteps.tsx'),
  uploader: src('components/PageUploader.tsx'),
  labeller: src('components/PageLabeller.tsx'),
  done: src('components/SelfCheckPanel.tsx'),
  stops: src('services/gradeloopHandwritten.ts'),
  refusal: src('components/PersonalInfoRequired.tsx'),
  glRefusal: src('components/GradeLoopPersonalInfoRequired.tsx'),
  side: src('components/Sidebar.tsx'),
  selfCheck: src('services/selfCheck.ts'),
  flags: src('services/qualityFlags.ts'),
  problem: src('components/ProblemRenderer.tsx'),
  gbgen2: src('services/gbgen2Registration.ts'),
  ingest: src('imageIngest.ts'),
};
const has = (file, text) => FILES[file].includes(text);

// ---------- section 2, row by row ----------
const unit = (kind, max) => W.unitLine({ key: 'p0_s0', id: 'q00', name: '1', title: '', kind, max });
const ROWS = [
  ['Welcome', 'GradeLoop Student Submission', has('welcome', "heading: 'GradeLoop Student Submission'")],
  ['Welcome', 'Your work stays on this device until you hand in the file.', has('welcome', "'Your work stays on this device until you hand in the file.'")],
  ['Welcome', 'It saves itself in this browser. To keep a copy, tap Save backup.', has('welcome', "'It saves itself in this browser. To keep a copy, tap Save backup.'")],
  ['Welcome', 'Start', has('welcome', "button: 'Start'")],
  ['Home', 'Open assignment file', has('app', "open: 'Open assignment file'") && has('app', '{HOME_WORDING.open}')],
  ['Home', 'Try a demo (a text link)', has('app', "demo: 'Try a demo'") && has('app', '{HOME_WORDING.demo}')],
  // Coordinator 1 Jan 2027, 09:20 (E107), after ONBOARDING 0755 and 0812.
  ['Home, How to Submit', '1. Open the assignment file. 2. Answer the questions. 3. Download, and hand in the file where your instructor asked.',
    has('app', "'Open the assignment file.',\n    'Answer the questions.',\n    'Download, and hand in the file where your instructor asked.',")
    && [0, 1, 2].every(i => has('app', `{HOME_WORDING.howTo[${i}]}`))],
  ['Home, tip', 'Save backup', has('app', 'Use "Save backup" to keep a copy')],
  ['Side panel', 'Open assignment file', has('side', "open: 'Open assignment file'") && has('side', '{SIDE_PANEL_WORDING.open}')],
  ['Side panel', 'Try a demo (a text link)', has('side', "demo: 'Try a demo'") && has('side', '{SIDE_PANEL_WORDING.demo}') && has('side', 'underline"\n                data-side-demo')],
  ['Side panel', 'Open backup, in place of Load Work (Load Work kept with an Assignment Maker file open)',
    has('side', "openBackup: 'Open backup'") && has('side', "{fallOpen ? 'Load Work' : SIDE_PANEL_WORDING.openBackup}")],
  ['Step bar', 'Your assignment / Answer / Check / Download', JSON.stringify(W.steps) === JSON.stringify(['Your assignment', 'Answer', 'Check', 'Download'])],
  ['Step bar', 'Back, Next, Save backup, Instructions', W.back === 'Back' && W.next === 'Next' && W.saveBackup === 'Save backup' && W.instructions === 'Instructions'],
  ['Step 1', 'Hand in up to 2 pages.', W.pagesAllowed(2) === 'Hand in up to 2 pages.'],
  ['Step 1', 'handwritten, up to 1 page', unit('handwritten', 1) === 'handwritten, up to 1 page'],
  ['Step 1', 'typed', unit('typed', null) === 'typed'],
  ['Step 1', 'up to 1 image', unit('image', 1) === 'up to 1 image'],
  ['Step 1', 'typed, and up to 2 images', unit('typed and image', 2) === 'typed, and up to 2 images'],
  ['Step 1', 'Print the answer page (the PDF in the app)', W.printAnswerPage === 'Print the answer page'
    && has('steps', 'href="answer-page/GradeLoop_answer_page_GBGEN2.pdf"')],
  ['Step 2, count', '2 pages added. This homework allows 2.', W.pageCount(2, 2) === '2 pages added. This homework allows 2.'],
  ['Step 2, count', 'That is more than allowed. Remove the extra pages.', W.overCount === 'That is more than allowed. Remove the extra pages.'],
  ['Step 2, labelling', 'Page 1 of 2: which question is on this page?', W.whichQuestionOn(1, 2) === 'Page 1 of 2: which question is on this page?'
    && has('steps', 'heading: W.whichQuestionOn')],
  ['Step 2, labelling', 'You wrote this at the top of the page:', W.youWrote === 'You wrote this at the top of the page:' && has('steps', 'fieldsCaption: W.youWrote')],
  ['Step 2, labelling', 'full', W.full === 'full'],
  ['Step 2, labelling', 'Every page has a question.', W.everyPageLabelled === 'Every page has a question.'],
  ['Step 2, a page', 'Page 3', W.pageN(3) === 'Page 3' && has('uploader', 'COMPACT_WORDING.page(idx + 1)') && has('labeller', 'words.page(pageNo)')],
  ['Step 2, a page', 'Page read.', W.pageRead === 'Page read.' && has('uploader', 'pageRead: STEPS_WORDING.pageRead')],
  ['Step 2, a page', 'Replace', W.replace === 'Replace' && has('uploader', 'replace: STEPS_WORDING.replace')],
  ['Step 2, a page', 'Remove', W.remove === 'Remove' && has('uploader', 'remove: STEPS_WORDING.remove')],
  ['Remove, asked in the page', 'Remove page 3? / Remove / Cancel', W.removeAsk(3) === 'Remove page 3?' && W.cancel === 'Cancel'
    && has('app', 'heading={STEPS_WORDING.removeAsk(removeAsk.n)}')],
  ['E236, a page not read', 'Not readable. Retake, remove or keep it.', W.notReadable === 'Not readable. Retake, remove or keep it.'
    && has('uploader', 'notReadable: STEPS_WORDING.notReadable')],
  // Coordinator 1 Jan 2027, 21:40 (order 2140, E107 item 2): the sentence already in the code, always under that line.
  ['E236, a page not read', 'under it, always: Retake the photo straight on, with the whole sheet in frame and good light.',
    W.notReadableHow === 'Retake the photo straight on, with the whole sheet in frame and good light.'
    && has('gbgen2', `noBox: 'This page could not be lined up. ${W.notReadableHow}'`)
    && has('uploader', 'notReadableHow: STEPS_WORDING.notReadableHow')
    && has('uploader', "? <>\n                                {COMPACT_WORDING.notReadable}\n                                <span className=\"block mt-0.5\" data-not-readable-how>{COMPACT_WORDING.notReadableHow}</span>")],
  // Coordinator 1 Jan 2027, 21:40 (order 2140, E107 item 1; CERTIFIER 2120): a photo too small, on a GradeLoop file.
  ['Step 2, a photo too small', 'Too low resolution (1200×900). Pages need at least 1500 px on the long side. Use the original photo, not a copy sent by email or message, and check that your camera is not set to a small size.',
    W.tooSmall(1200, 900) === 'Too low resolution (1200\u00d7900). Pages need at least 1500 px on the long side. Use the original photo, not a copy sent by email or message, and check that your camera is not set to a small size.'
    && has('uploader', 'const ingestWording = compact ? { tooSmall: STEPS_WORDING.tooSmall } : {};')
    && (FILES.uploader.match(/await ingestPage\([^;]*, ingestWording\);/g) ?? []).length === 2
    && (FILES.uploader.match(/await ingestPage\(/g) ?? []).length === 2
    && has('app', 'await ingestPage(file, gradeLoop ? { tooSmall: STEPS_WORDING.tooSmall } : {});')],
  ['E236, a page not read', 'Retake / Remove / Keep it', W.retake === 'Retake' && W.keep === 'Keep it' && has('uploader', 'keep: STEPS_WORDING.keep')],
  ['E236, a page not read', 'More: Keep it only if a new photo does not help. A person grades it; it is not sent to any AI.',
    W.more === 'More' && W.keepMore === 'Keep it only if a new photo does not help. A person grades it; it is not sent to any AI.'
    && has('uploader', 'keepMore: STEPS_WORDING.keepMore')],
  ['E236, download stopped', 'Page 3 could not be read. Retake it, remove it or keep it.', has('stops', '`Page ${n} could not be read. Retake it, remove it or keep it.`')],
  ['Step 3', 'Check your answers and pages.', W.check === 'Check your answers and pages.'],
  ['Step 3', 'No answer / No page / 2 images', W.noAnswer === 'No answer' && W.noPage === 'No page' && W.images(2) === '2 images'],
  ['Step 3', 'All looks right / Flag / Flagged / Retake', W.allLooksRight === 'All looks right' && W.flag === 'Flag' && W.flagged === 'Flagged' && W.retake === 'Retake'],
  // Ruled 1 Jan 2027, 07:42 (0744): on a GradeLoop file the refusal says where the checkbox is. The
  // Assignment Maker path keeps pi-1, byte-identical to c72450e (generic-sheet-tests.mjs section 6).
  ['Step 4, the refusal on a GradeLoop file', 'Next to the Download button there is a checkbox. Tick it only if none of your answers shows your name, student ID or email.',
    has('glRefusal', "'Nothing was downloaded yet. Next to the Download button there is a checkbox. Tick it only if '\n    + 'none of your answers shows your name, student ID or email. Tick it, then press Download again.'")],
  ['Step 4, the refusal on a GradeLoop file', 'Take me to the checkbox', has('glRefusal', "go: 'Take me to the checkbox'") && has('app', '<GradeLoopPersonalInfoRequired')],
  ['Step 4, the refusal, Assignment Maker file', 'Take me to the box (pi-1, unchanged)', has('refusal', 'Take me to the box') && has('app', '{personalInfoPrompt && !gradeLoop && (\n        <PersonalInfoRequired')],
  // Coordinator 31 Dec 2026, 20:55, points 1 and 4, GradeLoop files only.
  ['Download stopped', 'Page 3 has no question chosen. Choose its question, or remove the page.', has('stops', '`Page ${n} has no question chosen. Choose its question, or remove the page.`')],
  ['Download stopped', 'Question 2(b) allows 1 page; you have 2. Remove one, or move it to the question it belongs to.',
    has('stops', '`Question ${choice.label} allows ${max} ${pagesWord(max)}; you have ${have}. ${fix}`') && has('stops', "'Remove one, or move it to the question it belongs to.'")],
  ['Download stopped', 'Fix these, then press Download again:', has('stops', "body: 'Fix these, then press Download again:'")],
  ['Done panel, incomplete', 'Press Download once more.', has('selfCheck', "GRADELOOP_INCOMPLETE = 'Press Download once more.'") && has('done', 'selfCheckHeading(result, gradeLoop)')],
  ['Done panel', 'Your submission file is saved: <file name>.', has('done', 'saved: (fileName: string): string => `Your submission file is saved: ${fileName}.`')
    && has('app', 'heading: DOWNLOAD_DONE_WORDING.saved(archive.fileName)')],
  ['Done panel', 'It has your 2 pages. / It has your 1 page.', has('done', "hasPages: (n: number): string => `It has your ${n} ${n === 1 ? 'page' : 'pages'}.`")],
  ['Done panel', 'Hand it in where your instructor asked. Do not open or rename it.', has('done', "handIn: 'Hand it in where your instructor asked. Do not open or rename it.'")],
  ['Done panel', 'More: It is in Downloads. On a phone, open Files, then Downloads.', has('done', "where: 'It is in Downloads. On a phone, open Files, then Downloads.'")],
  ['Backup with no assignment', 'Open the assignment file first, then open this backup.', has('app', "'Open the assignment file first, then open this backup.'")],
];
for (const [where, words, ok] of ROWS) check(`${where}: "${words}"`, ok);

// ---------- 1 January 2027, 12:58 and 13:28 (R6, item 3): the note under a handwritten part, GradeLoop files ----------
// Ruled (E107): the note becomes exactly this, and "then say which part it is" goes everywhere a
// GradeLoop student is shown it. The Assignment Maker note is Fall's and stays as it was
// (load-refusal-tests.mjs section 5 holds it byte for byte).
console.log('\n  the note under a handwritten part (coordinator 1 Jan 2027, 12:58; words of 13:28)\n');
const ON_PAPER_1258 = 'Answer on paper. Write this part on the answer page, and add a photo of the page above.';
const glBranch = (() => {
  const t = FILES.problem;
  const start = t.indexOf('gradeLoop ? (\n                        <div');
  const end = t.indexOf(') : (', start);
  return start < 0 || end < 0 ? '' : t.slice(start, end);
})();
check(`Step 2, under a handwritten part: "${ON_PAPER_1258}"`,
  `${W.onPaperLead} ${W.onPaperRest}` === ON_PAPER_1258
    && glBranch.includes('{STEPS_WORDING.onPaperLead}') && glBranch.includes(': STEPS_WORDING.onPaperRest}'), glBranch.slice(0, 200));
check('Step 2, under a handwritten part: the GradeLoop note never asks the student to say which part',
  glBranch !== '' && !/which part|say which/i.test(glBranch)
    && !Object.values(W).some(v => typeof v === 'string' && /which part it is|say which part/i.test(v)));
check('Step 2, under a handwritten part: the Assignment Maker note is unchanged (Fall)',
  has('problem', "{genericSheet ? ', then say which part it is.' : '.'}")
    && has('problem', 'Write this part in your handwritten work and upload the page in'));

// ---------- 1 January 2027, 21:08 (E107): the note follows the state of the part's page ----------
// Coordinator order inbox/APP/2027-01-01_2108: no page yet (unchanged), a page read and filed (a
// green tick, as the labeller's done line), a page kept unread (E236). With two or more handwritten
// choices, each part follows the page the student chose for it. The state comes from
// `onPaperStates`, which reads `labelledPages`, the list step 3 (Check) shows.
console.log('\n  the note once the page is added (coordinator 1 Jan 2027, 21:08)\n');
const ON_PAPER_ADDED = 'Answer on paper. Your page is added above.';
const ON_PAPER_KEPT = 'Answer on paper. Your page is added above, but could not be read; your instructor grades it as it is.';
check(`E107 21:08, a page read and filed: "${ON_PAPER_ADDED}"`, `${W.onPaperLead} ${W.onPaperAdded}` === ON_PAPER_ADDED
  && glBranch.includes('STEPS_WORDING.onPaperAdded'));
check(`E107 21:08, a page kept unread: "${ON_PAPER_KEPT}"`, `${W.onPaperLead} ${W.onPaperKept}` === ON_PAPER_KEPT
  && glBranch.includes('STEPS_WORDING.onPaperKept'));
check('E107 21:08, no page yet: the words of 13:28, unchanged', `${W.onPaperLead} ${W.onPaperRest}` === ON_PAPER_1258
  && glBranch.includes('STEPS_WORDING.onPaperRest'));
check('E107 21:08: the note and step 3 read the same pages (onPaperStates from labelledPages; App passes the crops and pages Check gets)',
  /export const onPaperStates[\s\S]{0,900}labelledPages\(crops, pages, handwrittenAllowance\(a\)\.choices\)/.test(src('services/gradeloopSteps.ts'))
    && has('steps', 'labelledPages(props.crops, props.pages, choices)') && has('steps', 'handwrittenAllowance(a)')
    && has('app', 'onPaperStates(gradeLoop, state.crops, state.pages)')
    && (FILES.app.match(/onPaper=\{(glOnPaper|gradeLoop \? glOnPaper : undefined)\}/g) ?? []).length === 2
    && has('app', 'crops={state.crops}') && has('app', 'pages={state.pages}'));

// A mixed file (invented): one typed unit, 1(a) handwritten alone, 1(b) and 1(c) sharing a page.
const hw = (id, name, group) => ({ id, name, description: '', points: 5, submissionType: 'Handwritten', max_pages: 1, ...(group ? { page_group: group } : {}) });
const MIXED = { id: 'invented-e107-2108', title: 'Invented (test)', courseCode: 'TEST 1', inputMode: 'handwritten', problems: [
  { id: 'p1', name: 'Problem 1', description: '', subsections: [
    { id: 'q00', name: 'Warm-up', description: '', points: 5, submissionType: 'Text' },
    hw('q01', '1(a)'), hw('q02', '1(b)', 'g1'), hw('q03', '1(c)', 'g1'),
  ] },
] };
const pageOf = (id, kept) => ({ id, file: `${id}.jpg`, width: 1650, height: 2200,
  registration: kept ? { status: 'failed', keptByStudent: true } : { status: 'ok' } });
const cropOf = (id, fromPage, partId) => ({ regionId: id, fromPage, partSource: 'student', ...(partId ? { partId, partIds: [partId] } : {}) });
const statesOf = (pages, crops) => STEPS.onPaperStates(MIXED, Object.fromEntries(crops.map(c => [c.regionId, c])), pages);
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
{
  const none = statesOf([], []);
  check('E107 21:08 state, no page yet: every handwritten part is "none", the typed one has no note',
    same(none, { q01: 'none', q02: 'none', q03: 'none' }), JSON.stringify(none));
  const unlabelled = statesOf([pageOf('a')], [cropOf('ca', 'a', null)]);
  check('E107 21:08 state: a page read but not yet given a question (two or more choices) leaves every part "none"',
    same(unlabelled, { q01: 'none', q02: 'none', q03: 'none' }), JSON.stringify(unlabelled));
  const added = statesOf([pageOf('a')], [cropOf('ca', 'a', 'q01')]);
  check('E107 21:08 state, a page read and filed: 1(a) is "added", the parts with no page stay "none"',
    same(added, { q01: 'added', q02: 'none', q03: 'none' }), JSON.stringify(added));
  const kept = statesOf([pageOf('a'), pageOf('k', true)], [cropOf('ca', 'a', 'q01'), cropOf('ck', 'k', 'group:g1')]);
  check('E107 21:08 state, a page kept unread: 1(b) and 1(c) (one shared page) are "kept", 1(a) stays "added"',
    same(kept, { q01: 'added', q02: 'kept', q03: 'kept' }), JSON.stringify(kept));
  const moved = statesOf([pageOf('a')], [cropOf('ca', 'a', 'group:g1')]);
  check('E107 21:08 state: each part follows the page chosen for it (the page moved to 1(b) and 1(c); 1(a) back to "none")',
    same(moved, { q01: 'none', q02: 'added', q03: 'added' }), JSON.stringify(moved));
  const both = statesOf([pageOf('a'), pageOf('k', true)], [cropOf('ca', 'a', 'q01'), cropOf('ck', 'k', 'q01')]);
  check('E107 21:08 state: a part with a read page and a kept one says "kept"', same(both, { q01: 'kept', q02: 'none', q03: 'none' }), JSON.stringify(both));
}

// The note as rendered, one state each (server-side render of ProblemRenderer).
{
  const outDir = mkdtempSync(join(tmpdir(), 'gl-note-states-'));
  try {
    const harness = join(outDir, 'note-harness.mjs');
    await build({
      stdin: {
        contents: `
          import * as React from 'react';
          import { renderToStaticMarkup } from 'react-dom/server';
          import ProblemRenderer from './components/ProblemRenderer';
          export const render = (problem, onPaper, gradeLoop) => renderToStaticMarkup(React.createElement(ProblemRenderer, {
            problem, problemIndex: 0, submissionData: {}, onSubmissionChange: () => {}, gradeLoop, onPaper }));
        `,
        resolveDir: REPO, loader: 'tsx', sourcefile: 'note-harness.tsx',
      },
      outfile: harness, format: 'esm', platform: 'node', target: 'es2022', bundle: true, jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
      loader: { '.css': 'empty' },
      plugins: [{ name: 'stub-heic-to', setup(b) {
        b.onResolve({ filter: /^heic-to/ }, () => ({ path: 'heic-to', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const heicTo = () => null;', loader: 'js' }));
      } }],
      logLevel: 'silent',
    });
    const H = await import(pathToFileURL(harness).href);
    const textOf = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const notes = (html) => [...html.matchAll(/<div[^>]*data-on-paper="([a-z]+)"[^>]*>([\s\S]*?)<\/span><\/div>/g)]
      .map(m => ({ state: m[1], text: textOf(m[2]), tick: /<svg[^>]*lucide/.test(m[2]), green: /border-green-300/.test(m[0].slice(0, 300)) }));
    const html = H.render(MIXED.problems[0], { q01: 'added', q02: 'kept', q03: 'none' }, true);
    const [a, k, nn] = notes(html);
    check('E107 21:08 rendered, a page read and filed: the words, with the green tick', !!a && a.state === 'added' && a.text === ON_PAPER_ADDED && a.tick && a.green, JSON.stringify(a));
    check('E107 21:08 rendered, a page kept unread: the words, no tick', !!k && k.state === 'kept' && k.text === ON_PAPER_KEPT && !k.tick && !k.green, JSON.stringify(k));
    check('E107 21:08 rendered, no page yet: the words of 13:28, no tick', !!nn && nn.state === 'none' && nn.text === ON_PAPER_1258 && !nn.tick && !nn.green, JSON.stringify(nn));
    const bare = notes(H.render(MIXED.problems[0], undefined, true));
    check('E107 21:08 rendered: with no states given, every part says "no page yet"', bare.length === 3 && bare.every(x => x.state === 'none' && x.text === ON_PAPER_1258), JSON.stringify(bare));
    const tickDone = FILES.labeller.match(/<CheckCircle2 className="([^"]+)"/);
    check('E107 21:08: the tick is drawn as the labeller\'s done line draws it (CheckCircle2, same size, green)',
      !!tickDone && has('problem', `<CheckCircle2 className="${tickDone[1]}"`) && /text-green-800[^\n]*data-labeller-done/.test(FILES.labeller)
        && has('problem', 'text-green-800'), tickDone?.[1]);
    const fall = H.render(MIXED.problems[0], { q01: 'added', q02: 'kept' }, false);
    check('E107 21:08: the Assignment Maker (Fall) note is unchanged, whatever the states', !/data-on-paper/.test(fall)
      && (textOf(fall).match(/Write this part in your handwritten work and upload the page in Your Pages above\./g) ?? []).length === 3
      && !/Your page is added above/.test(fall), textOf(fall).slice(0, 300));
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

// ---------- no draft left among them ----------
console.log('\n  the drafts they replaced\n');
const DRAFTS = [
  ['welcome', 'If you stop part way, save a backup.'],
  ['welcome', 'Do not clear your browser while you work.'],
  ['app', 'Try Demo Assignment'],
  ['side', 'Try Demo Assignment'],
  ['side', 'Upload assignment'],
  ['app', 'Open the assignment file your instructor gave you (or try the demo).'],
  ['app', 'Fill in answers for each problem'],
  ['glRefusal', 'Below your answers there is a box'],
  ['glRefusal', 'Take me to the box<'],
  ['stops', 'no part chosen'],
  ['steps', 'then say which part it is'],
  ['labeller', 'then say which part it is'],
  ['stops', 'Fix these, then press Download submission again:'],
  ['uploader', 'Kept as it is.'],
  ['done', 'It is in your Downloads.'],
  ['done', 'look in Files, then Downloads'],
  ['done', 'If your browser asks to download it, say yes.'],
  ['done', "doNotOpen: 'Do not open or rename it.'"],
];
for (const [file, draft] of DRAFTS) check(`draft gone: "${draft}"`, !has(file, draft));
check('draft gone: "Start" on step 1 (the step bar says "Next")', W.start === undefined && !has('steps', 'W.start'));
check('draft gone: "2 pages added; this homework allows 2."', !W.pageCount(2, 2).includes(';'));
check('draft gone: "Check everything, then confirm."', W.check !== 'Check everything, then confirm.');
check('draft gone: "Which question is on this page?" on its own', W.whichQuestion === undefined && !has('steps', 'W.whichQuestion}'));
// The old unread line stays only for a photo of another sheet, where "Keep it" is not offered.
check('draft "Not readable. Retake or remove." only for a page of another sheet',
  (FILES.uploader.match(/Not readable\. Retake or remove\./g) ?? []).length === 1
    && has('uploader', "notTheAnswerPage: 'Not readable. Retake or remove.'"));

// ---------- the Assignment Maker (Fall) path keeps its too-small words (freeze; order 2140) ----------
check('Fall: the too-small refusal is byte for byte as before when no GradeLoop words are given',
  has('ingest', "        : `Too low resolution (${uprightW}\u00d7${uprightH}). Pages need at least ${PAGE_MIN_SOURCE_EDGE} px ` +\n          `on the long side: move closer, or check your camera is not set to a small size.`")
    && has('ingest', 'return reject(wording.tooSmall\n        ? wording.tooSmall(uprightW, uprightH)\n')
    && (FILES.app.match(/await ingestPage\(file\);/g) ?? []).length === 2);
check('Fall: the Assignment Maker screens give no GradeLoop words (no compact on their uploader)',
  !/<PageUploader[^>]*\bcompact\b/.test(FILES.app));

// ---------- finding 17: no em-dash in a student's words ----------
console.log('\n  no em-dash in a string a student is shown (review finding 17)\n');
// These go into the submission file as a page's quality flags, so they are what a grader reads
// too. On a GradeLoop file they are written with a colon (20:55 point 2, a declared output change);
// the Assignment Maker path keeps them as they are (freeze), so the dash stays in the source.
const IN_THE_FILE = [
  'Low contrast \u2014 the writing may be hard to read.',
  'This page looks blurry \u2014 worth retaking now',
];
const require = createRequire(import.meta.url);
const ts = require('typescript');
const DASH = /\u2014|&mdash;|\\u2014/;
const tracked = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' }).split('\n')
  .filter(f => /\.(ts|tsx|html)$/.test(f) && !f.startsWith('tests/') && !f.startsWith('vendor/') && !f.endsWith('.d.ts'));
const real = [];
for (const f of tracked) {
  const text = src(f);
  if (f.endsWith('.html')) {
    // Everything but comments; scripts included, since their strings are shown.
    const shown = text.replace(/<!--[\s\S]*?-->/g, '').split('\n')
      .filter(l => DASH.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l));
    for (const l of shown) real.push(`${f}: ${l.trim().slice(0, 100)}`);
    continue;
  }
  // Only strings and JSX text: the TypeScript parser tells them from comments.
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (node) => {
    const k = node.kind;
    if (k === ts.SyntaxKind.StringLiteral || k === ts.SyntaxKind.NoSubstitutionTemplateLiteral
      || k === ts.SyntaxKind.TemplateHead || k === ts.SyntaxKind.TemplateMiddle || k === ts.SyntaxKind.TemplateTail
      || k === ts.SyntaxKind.JsxText) {
      const raw = node.getText(sf);
      if (DASH.test(raw) && !IN_THE_FILE.some(x => raw.includes(x))) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        real.push(`${f}:${line}: ${raw.trim().slice(0, 100)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
check('no em-dash in a student-facing string, either path', real.length === 0, real.join('\n          '));
check('the two quality-flag lines are still the only ones held', IN_THE_FILE.every(s => src('services/qualityFlags.ts').includes(s)));
check('on a GradeLoop file the two quality flags have a colon (20:55 point 2)',
  has('flags', "'Low contrast: the writing may be hard to read. More even light usually fixes it.'")
    && has('flags', "'This page looks blurry: worth retaking now while you still have the paper.'"));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
