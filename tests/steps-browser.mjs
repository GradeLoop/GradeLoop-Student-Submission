// =====================================================
// The GradeLoop step screens, driven as a student would (work order of 31 December 2026, T6, T7)
// =====================================================
//   node tests/steps-browser.mjs [--dist <built site>] [--report <file.json>]
//
// Needs Chrome and Playwright (not a dependency of this repository; found from PLAYWRIGHT_MODULE,
// or the global npm folder) and pdf-lib for the test pages (same). Not in `npm test`: like the
// other *-browser.mjs files it runs against a build.
//
// Runs, each in a fresh browser, at a phone's size:
//   A. a 3-unit handwritten file (the photo-test file: 1(a), and 1(b) and 1(c) sharing a page),
//      a 2-page PDF: steps 1 to 4, a .bsz that passes selfCheck, 2 pages in its answers PDF, the
//      complete line names 2 pages;
//   B. 20 units of 2 pages each, a 40-page PDF: the same, and the action count;
//   C. one unit (T7): no labelling step; every page under that unit;
//   D. the ENG 6 Mini-Project 1 post-lab file (typed and image units): steps 1 to 4, a .bsz that
//      passes selfCheck, and the typed answers in it as entered.
//   E. as A, reloaded part way: the pages and their questions come back.
//   F. faults A and C (CERTIFIER 31 Dec 18:26): a page the app cannot read, kept, given a question,
//      then removed with the in-page "Remove page 3?" (Cancel first, then Remove): the count, Check
//      and the file all lose it, no "Page 0", and no browser dialog at any point.
//   G. fault B: the only page removed, then a reload: it does not come back.
//   H. E107 (coordinator 1 Jan 2027, 21:08): a typed question and one handwritten part. The note
//      under the part says "add a photo" before a page, and "Your page is added above." with the
//      green tick once the page is read and filed.
//   I. the same with two handwritten choices (1(a) alone, 1(b) and 1(c) on one page): one page
//      given to 1(a) changes only 1(a)'s note; a page kept unread and given to 1(b) and 1(c) makes
//      theirs "could not be read". The notes agree with step 3 throughout.
// In every run: no browser dialog, no request but the app's own files and version.json, and the
// visible words on each step are counted.
//
// Test pages are the repository's blank GBGEN2 answer page with invented typed lines, made in a
// temporary folder and deleted at the end, pass or fail. No handwriting, no person.
// =====================================================

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { loadModule } from './captureSet.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
// Playwright and pdf-lib are not dependencies of the app; this test finds them where NPM_GLOBAL
// says (a global node_modules folder), or else beside the repository. No path is written here.
const globalRequire = createRequire(process.env.NPM_GLOBAL ?? import.meta.url);
const { chromium } = process.env.PLAYWRIGHT_MODULE ? createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE) : globalRequire('playwright');
const { PDFDocument, StandardFonts } = globalRequire('pdf-lib');

const TMP = mkdtempSync(join(tmpdir(), 'gl-steps-'));
let server = null, browser = null;
const cleanUp = () => {
  try { server?.kill(); } catch { /* gone */ }
  rmSync(TMP, { recursive: true, force: true });
};
process.on('exit', cleanUp);

let passed = 0, failed = 0;
const results = [];
const check = (name, ok, detail = '') => {
  if (ok) { passed++; results.push(`  PASS  ${name}`); }
  else { failed++; results.push(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

// ---------- the site ----------
let dist = arg('--dist');
if (!dist) {
  const { build } = await import('vite');
  dist = join(TMP, 'dist');
  await build({ root: REPO, logLevel: 'silent', build: { outDir: dist, emptyOutDir: true } });
}
const PORT = 4400 + Math.floor(Math.random() * 400);
server = spawn(process.execPath, [join(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dist, '--port', String(PORT), '--strictPort'], // E239 bytes: the server's output is not read
  { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
const BASE = `http://localhost:${PORT}/GradeLoop-Student-Submission/`;
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* not yet */ }
  await new Promise(r => setTimeout(r, 200));
}

// ---------- the test files ----------
const blank = readFileSync(join(REPO, 'public/answer-page/GradeLoop_answer_page_GBGEN2.pdf')); // E239 bytes: the PDF
const makePdf = async (name, pages) => {
  const out = await PDFDocument.create();
  const src = await PDFDocument.load(blank);
  const font = await out.embedFont(StandardFonts.HelveticaOblique);
  for (const [fields, lines] of pages) {
    const [page] = await out.copyPages(src, [0]);
    out.addPage(page);
    page.drawText(fields, { x: 45 * 72 / 25.4, y: 792 - 29 * 72 / 25.4, size: 16, font });
    lines.forEach((l, i) => page.drawText(l, { x: 20 * 72 / 25.4, y: 792 - (60 + 10 * i) * 72 / 25.4, size: 16, font }));
  }
  const file = join(TMP, name);
  writeFileSync(file, await out.save()); // E239 bytes: a PDF
  return file;
};
const photoTest = JSON.parse(readFileSync(join(REPO, 'tests/fixtures/gbgen2_photo_test.json'), 'utf8'));
const unitOf = (id, name, max) => ({ ...photoTest.problems[0].subsections[0], id, name, max_pages: max, page_group: undefined });
const writeJson = (name, obj) => { const f = join(TMP, name); writeFileSync(f, JSON.stringify(obj), 'utf8'); return f; };
const twenty = writeJson('twenty.json', { ...photoTest, id: `${photoTest.id}-twenty`, title: 'Twenty questions (test)',
  problems: Array.from({ length: 20 }, (_, i) => ({ id: `p${i + 1}`, name: `Problem ${i + 1}`, description: 'Invented.',
    subsections: [JSON.parse(JSON.stringify(unitOf(`q${String(i + 1).padStart(2, '0')}`, String(i + 1), 2)))] })) });
const oneUnit = writeJson('one.json', { ...photoTest, id: `${photoTest.id}-one`, title: 'One question (test)',
  problems: [{ id: 'p1', name: 'Problem 1', description: 'Invented.', subsections: [JSON.parse(JSON.stringify(unitOf('q00', '1', 2)))] }] });
// E107 21:08 (H, I): a typed question beside the handwritten parts, so step 2 shows the notes.
const typedUnit = { id: 'q00', name: 'Warm-up', description: 'Invented: type one word.', points: 1, submissionType: 'Text' };
const renumber = (subs) => subs.map((u, i) => ({ ...JSON.parse(JSON.stringify(u)), id: `q${String(i).padStart(2, '0')}` }));
const typedOneHw = writeJson('typed_one_hw.json', { ...photoTest, id: `${photoTest.id}-typed-one`, title: 'Typed and one handwritten (test)',
  problems: [{ id: 'p1', name: 'Problem 1', description: 'Invented.', subsections: renumber([typedUnit, unitOf('q01', '1(a)', 1)]) }] });
const typedTwoHw = writeJson('typed_two_hw.json', { ...photoTest, id: `${photoTest.id}-typed-two`, title: 'Typed and two handwritten (test)',
  problems: [{ ...photoTest.problems[0], subsections: renumber([typedUnit, ...photoTest.problems[0].subsections]) }] });
const two = await makePdf('two_pages.pdf', [['1  a  1 1', ['1(a) Invented answer']], ['1  b, c  1 1', ['1(b) and 1(c) Invented']]]);
const forty = await makePdf('forty_pages.pdf', Array.from({ length: 40 }, (_, i) => [`${(i >> 1) + 1}  -  ${(i % 2) + 1} 2`, [`Invented answer, question ${(i >> 1) + 1}`]]));
const oneOne = await makePdf('one_one.pdf', [['1  -  1 1', ['Invented, the only page']]]);
const twoOne = await makePdf('two_one.pdf', [['1  -  1 2', ['Invented, page 1']], ['1  -  2 2', ['Invented, page 2']]]);
const { PNG } = await import('pngjs');
const png = new PNG({ width: 200, height: 120 });
for (let i = 0; i < png.data.length; i += 4) { png.data[i] = 30; png.data[i + 1] = (i / 4) % 200; png.data[i + 2] = 200; png.data[i + 3] = 255; }
const pngFile = join(TMP, 'invented_plot.png');
writeFileSync(pngFile, PNG.sync.write(png)); // E239 bytes: a PNG
// A photo the app cannot read: a page-sized grey sheet with invented strokes and no corner marks.
const unread = new PNG({ width: 1700, height: 2200 });
for (let y = 0; y < 2200; y++) for (let x = 0; x < 1700; x++) {
  const i = (y * 1700 + x) * 4;
  const ink = (y % 90 < 4 && x > 200 && x < 1500) || (x % 350 < 4 && y > 300 && y < 1900);
  const v = ink ? 40 : 200 + ((x * 7 + y * 13) % 30);
  unread.data[i] = v; unread.data[i + 1] = v; unread.data[i + 2] = v; unread.data[i + 3] = 255;
}
const unreadFile = join(TMP, 'invented_unreadable_page.png');
writeFileSync(unreadFile, PNG.sync.write(unread)); // E239 bytes: a PNG

// ---------- the app's own reading of a file ----------
const sc = await loadModule('services/selfCheck.ts', 'steps_sc.mjs');

// ---------- one run ----------
const words = (t) => t.split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length;

const run = async (label, assignmentFile, drive, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  const dialogs = [], offsite = [];
  let actions = 0;
  page.on('dialog', async d => { dialogs.push(`${d.type()}: ${d.message()}`); await d.accept(); });
  page.on('request', r => {
    const u = r.url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return;
    if (!u.startsWith(BASE)) offsite.push(u);
  });
  const tap = async (locator) => { await locator.click(); actions++; };
  const pick = async (locator, files) => { await locator.setInputFiles(files); actions += 2; }; // folder, then file(s)
  const stepWords = {};
  const stepText = {};
  const countStep = async (n) => {
    stepText[n] = await page.locator(`[data-step-panel="${n}"]`).innerText().catch(() => '');
    // A drop-down shows one choice, so it counts as its chosen text only.
    stepWords[n] = await page.evaluate((k) => {
      const el = document.querySelector(`[data-step-panel="${k}"]`);
      if (!el) return null;
      const copy = el.cloneNode(true);
      copy.querySelectorAll('select').forEach((sel, i) => {
        const live = el.querySelectorAll('select')[i];
        sel.replaceWith(document.createTextNode(live.options[live.selectedIndex]?.text ?? ''));
      });
      document.body.appendChild(copy);
      const t = copy.innerText;
      copy.remove();
      return window.words(t);
    }, n)
      .catch(() => null);
  };
  await page.addInitScript(() => { window.words = (t) => t.split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).length; });

  await page.goto(BASE);
  const welcome = (await page.locator('[data-welcome-sentences]').innerText()).trim().split(/\n+/);
  await tap(page.locator('[data-welcome-notice] button', { hasText: 'Start' }));
  const home = { demo: (await page.locator('[data-home-demo]').innerText()).trim(),
    open: (await page.locator('button', { hasText: 'Open assignment file' }).count()),
    // The home page and side panel before any file is open (coordinator 1 Jan 2027, 09:20, E107).
    ...(await page.evaluate(() => {
      const shown = [...document.querySelectorAll('button')].filter(e => e.offsetParent).map(e => e.innerText.trim());
      const steps = [...document.querySelectorAll('#main-scroll ol li')].map(li => li.innerText.replace(/\s+/g, ' ').trim());
      const side = document.querySelector('[data-side-demo]');
      return { buttons: shown, howTo: steps, sideDemo: side ? side.innerText.trim() : null,
        sideDemoIsLink: !!side && getComputedStyle(side).textDecorationLine.includes('underline'), text: document.body.innerText };
    })) };
  await pick(page.locator('input[data-home-open]'), assignmentFile);
  await page.waitForSelector('[data-gradeloop-steps]');
  await countStep(1);
  // Step 1, handwritten: the blank answer page, from the app's own site (clarity review, 13).
  const printLink = await page.locator('[data-step-panel="1"] [data-print-answer-page]').evaluate(async (a) => {
    const r = await fetch(a.href);
    const head = new Uint8Array(await r.arrayBuffer()).slice(0, 5);
    return { text: a.textContent.trim(), sameSite: a.href.startsWith(location.origin), pdf: String.fromCharCode(...head) === '%PDF-' };
  }).catch(() => null);
  await tap(page.locator('[data-step-panel="1"] [data-step-next]'));
  const out = await drive({ page, tap, pick, countStep });
  if (opts.reload) {
    // Coordinator 31 Dec 17:20, item 1: the page is closed or reloaded part way. Wait past the
    // autosave, reload, and the pages and their questions must be back.
    await page.waitForTimeout(2500);
    await page.reload();
    await page.waitForSelector('[data-gradeloop-steps]');
    if (await page.locator('[data-step-panel="1"]').count()) await page.locator('[data-step-panel="1"] [data-step-next]').click();
    await page.waitForFunction((n) => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === n,
      opts.reload, { timeout: 60000 }).catch(() => {});
    out.afterReload = {
      count: Number(await page.locator('[data-page-count]').getAttribute('data-page-count').catch(() => '0')),
      labellerDone: await page.locator('[data-page-labeller] [data-labeller-done]').count(),
      images: await page.evaluate(() => [...document.querySelectorAll('[data-step-panel="2"] img')].filter(i => i.complete && i.naturalWidth > 0).length),
    };
  }
  // Step 3: one check of everything.
  await tap(page.locator('[data-step-panel="2"] [data-step-next]'));
  await countStep(3);
  await tap(page.locator('[data-all-looks-right]'));
  // Step 4: the box beside Download.
  await countStep(4);
  const box = page.locator('[data-step-panel="4"] input[type="checkbox"]');
  const preTicked = await box.isChecked();
  let refusalButton = null, refusalText = null, refusalFocus = null;
  if (opts.refusal) {
    // Download before the checkbox: refused in the page, with its one way on.
    await tap(page.locator('[data-step-download]'));
    const go = page.locator('[aria-labelledby="personal-info-required-heading"] button').first();
    refusalButton = (await go.innerText()).trim();
    refusalText = (await page.locator('[aria-labelledby="personal-info-required-heading"] p').innerText()).trim();
    await tap(go);
    // 0744: the button takes the student to the checkbox and puts the focus on it.
    await page.waitForTimeout(400);
    refusalFocus = await page.evaluate(() => {
      const el = document.activeElement;
      const r = el?.getBoundingClientRect();
      return { checkbox: !!el && el.matches('[data-step-panel="4"] input[type="checkbox"]'),
        inView: !!r && r.bottom > 0 && r.top < window.innerHeight, refusalGone: !document.querySelector('[aria-labelledby="personal-info-required-heading"]') };
    });
  }
  await tap(box);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), tap(page.locator('[data-step-download]'))])
    .catch(async (err) => {
      const panel = await page.locator('[role="dialog"]').allInnerTexts().catch(() => []);
      throw new Error(`${label}: no download. In the page: ${panel.join(' | ').slice(0, 600)}. ${err.message.split('\n')[0]}`);
    });
  const bsz = join(TMP, `${label}.bsz`);
  await download.saveAs(bsz);
  await page.waitForSelector('[data-self-check]', { timeout: 60000 });
  const heading = (await page.locator('#self-check-heading').innerText()).trim();
  // The long file name wraps inside the panel at 390 pixels (coordinator 1 Jan 2027, 09:20).
  const headingFit = await page.evaluate(() => {
    const h = document.getElementById('self-check-heading');
    const panel = h.closest('[data-self-check] > div');
    const hr = h.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const title = h.querySelector('[data-self-check-title]');
    const tr = title ? title.getBoundingClientRect() : hr;
    return { viewport: window.innerWidth, inside: tr.left >= pr.left - 0.5 && tr.right <= pr.right + 0.5 && pr.right <= window.innerWidth + 0.5,
      noOverflow: h.scrollWidth <= h.clientWidth + 1, lines: Math.round(tr.height / parseFloat(getComputedStyle(h).lineHeight)) };
  });
  const doneWords = await page.evaluate(() => window.words(document.querySelector('[data-self-check]').innerText));
  const doneText = await page.locator('[data-self-check]').innerText();
  await page.locator('[data-self-check] button', { hasText: 'More' }).click().catch(() => {});
  const doneMore = await page.locator('[data-self-check]').innerText();
  const fileName = download.suggestedFilename();
  await tap(page.locator('[data-self-check] button', { hasText: 'Close' }));
  const bytes = readFileSync(bsz); // E239 bytes: the archive
  const checked = await sc.checkBuiltSuitcase(bytes, out.generic);
  const zip = await JSZip.loadAsync(bytes);
  const payload = JSON.parse(await zip.file(Object.keys(zip.files).find(n => !n.includes('/') && n.endsWith('.json'))).async('string'));
  await ctx.close();
  return { ...out, welcome, home, printLink, dialogs, offsite: offsite.filter(u => !/\/version\.json(\?|$)/.test(u)), actions, stepWords, stepText, preTicked, heading, headingFit, doneWords, doneText, doneMore, fileName, refusalButton, refusalText, refusalFocus, checked, payload };
};

/** Handwritten step 2: add the PDF, wait for every page, label each in the labeller. */
const handwritten = (pdf, expectPages, labelFor) => async ({ page, tap, pick, countStep }) => {
  const panel = page.locator('[data-step-panel="2"]');
  await countStep(2);
  await pick(panel.locator('input[type="file"][multiple]'), pdf);
  await page.waitForFunction((n) => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === n,
    expectPages, { timeout: 300000 });
  const countLine = (await panel.locator('[data-page-count]').innerText()).trim();
  let labelled = 0;
  if (labelFor) {
    for (let i = 0; i < expectPages; i++) {
      const lab = panel.locator('[data-page-labeller]');
      if (await lab.locator('[data-labeller-done]').count()) break;
      const img = lab.locator('img').last();
      await img.waitFor();
      await page.waitForFunction(() => { const im = [...document.querySelectorAll('[data-page-labeller] img')].pop(); return im && im.complete; });
      await page.waitForTimeout(350);
      // The heading is "Page 1 of 2: which question is on this page?"; the page is on the element.
      const n = Number(await lab.locator('[data-labeller-position]').getAttribute('data-labeller-position'));
      await tap(lab.locator(`button[data-part="${labelFor(n)}"]`));
      labelled++;
    }
  }
  const labeller = await panel.locator('[data-page-labeller]').count();
  return { generic: true, countLine, labelled, labeller };
};

// ---------- the runs ----------
browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true });
const report = {};
// --only A,D runs those alone.
const ONLY = (arg('--only') ?? 'A,B,C,D,E,F,G,H,I').split(',');
const want = (k) => ONLY.includes(k);
try {
  if (want('A')) {
  section('A. 3 units, 2 pages (the photo-test file)');
  const A = await run('A', join(REPO, 'tests/fixtures/gbgen2_photo_test.json'),
    handwritten(two, 2, (n) => (n === 1 ? 'q00' : 'group:g1')));
  report.A = A;
  common('A', A);
  check('A: step 1 says what to hand in before any page', A.stepWords[1] > 0);
  check('A: no em-dash and no "Photo" in any step or the done panel (review 17; "Page 3" everywhere)',
    ![...Object.values(A.stepText), A.doneText].some(t => /\u2014|\bPhoto\b/.test(t)), JSON.stringify(A.stepText).slice(0, 300));
  check('A: the welcome says the two sentences of E107', JSON.stringify(A.welcome) === JSON.stringify([
    'Your work stays on this device until you hand in the file.', 'It saves itself in this browser. To keep a copy, tap Save backup.']), JSON.stringify(A.welcome));
  check('A: home: "Open assignment file" (home and side panel), and the demo as the link "Try a demo"', A.home.open === 2 && A.home.demo === 'Try a demo', JSON.stringify({ ...A.home, text: undefined }));
  check('A: side panel: "Open assignment file", the demo as the text link "Try a demo", "Open backup" (09:20)',
    ['Open assignment file', 'Try a demo', 'Open backup'].every(w => A.home.buttons.includes(w)) && A.home.sideDemo === 'Try a demo' && A.home.sideDemoIsLink,
    JSON.stringify(A.home.buttons));
  check('A: home: the three steps of 09:20', JSON.stringify(A.home.howTo) === JSON.stringify(['1 Open the assignment file.', '2 Answer the questions.',
    '3 Download, and hand in the file where your instructor asked.']), JSON.stringify(A.home.howTo));
  check('A: home and side panel: none of the old words ("Upload assignment", "Try Demo Assignment", "Load Work", "Save Backup", "Download submission")',
    !/Upload assignment|Try Demo Assignment|Load Work|Save Backup|Download submission/.test(A.home.text), (A.home.text.match(/.*(Upload assignment|Try Demo Assignment|Load Work|Save Backup|Download submission).*/) ?? [''])[0]);
  check('A: the done panel heading, with the long file name, wraps inside the panel at 390 pixels',
    A.headingFit.viewport === 390 && A.headingFit.inside && A.headingFit.noOverflow && A.headingFit.lines >= 2, JSON.stringify(A.headingFit));
  check('A: the running count says 2 pages of 2', A.countLine.startsWith('2 pages added. This homework allows 2.'), A.countLine);
  check('A: step 1 links "Print the answer page", the PDF on the app\'s own site',
    A.printLink && A.printLink.text === 'Print the answer page' && A.printLink.sameSite && A.printLink.pdf, JSON.stringify(A.printLink));
  check('A: the file passes selfCheck', A.checked.ok, JSON.stringify(A.checked));
  check('A: the answers PDF has 2 pages (spec 3.4, T1)', A.checked.pages === 2 && A.payload.fixed_layout.pages === 2, `${A.checked.pages}`);
  check('A: the done panel names the file and its 2 pages (E107)',
    A.heading === `Your submission file is saved: ${A.fileName}.` && A.doneText.includes('It has your 2 pages.')
      && A.doneText.includes('Hand it in where your instructor asked. Do not open or rename it.'), `${A.heading} | ${A.doneText}`);
  check('A: under "More", where the file is', A.doneMore.includes('It is in Downloads. On a phone, open Files, then Downloads.'), A.doneMore);
  check('A: every crop has its unit; the grouped page is under 1(b) and 1(c)',
    JSON.stringify(Object.values(A.payload.crops).map(c => c.unit_id)) === JSON.stringify(['q00', 'q01', 'q02']), JSON.stringify(Object.keys(A.payload.crops)));
  check('A: one tap signed off every page ("All looks right")', Object.values(A.payload.crops).every(c => c.student_review === 'signed_off'),
    JSON.stringify(Object.values(A.payload.crops).map(c => c.student_review)));

  }
  if (want('E')) {
  section('E. the same, reloaded part way (coordinator 31 Dec 17:20, item 1)');
  const E = await run('E', join(REPO, 'tests/fixtures/gbgen2_photo_test.json'),
    handwritten(two, 2, (n) => (n === 1 ? 'q00' : 'group:g1')), { reload: 2 });
  report.E = E;
  common('E', E);
  check('E: after the reload both pages are back', E.afterReload.count === 2, JSON.stringify(E.afterReload));
  check('E: after the reload every page still has its question', E.afterReload.labellerDone === 1, JSON.stringify(E.afterReload));
  check('E: after the reload the page pictures show', E.afterReload.images >= 2, JSON.stringify(E.afterReload));
  check('E: the file passes selfCheck, 2 pages, every crop under its unit', E.checked.ok && E.checked.handedIn === 2 &&
    Object.values(E.payload.crops).every(c => typeof c.unit_id === 'string'), JSON.stringify(E.checked));
  }
  if (want('B')) {
  section('B. 20 units, 40 pages');
  const B = await run('B', twenty, handwritten(forty, 40, (n) => `q${String(((n - 1) >> 1) + 1).padStart(2, '0')}`));
  report.B = B;
  common('B', B);
  check('B: the file passes selfCheck, 40 pages', B.checked.ok && B.checked.handedIn === 40 && B.payload.fixed_layout.pages === 40, JSON.stringify(B.checked));
  check('B: 40 pages labelled, one tap each', B.labelled === 40 && Object.keys(B.payload.crops).length === 40, `${B.labelled}`);

  }
  if (want('C')) {
  section('C. one unit (T7)');
  const C = await run('C', oneUnit, handwritten(twoOne, 2, null), { refusal: true });
  report.C = C;
  common('C', C);
  check('C: no labelling step', C.labeller === 0);
  // 0744 (André Knoesen, 07:42): on a GradeLoop file the refusal says where the checkbox is.
  check('C: Download before the checkbox is refused in the page, with "Take me to the checkbox"', C.refusalButton === 'Take me to the checkbox', C.refusalButton);
  check('C: the refusal says the 0744 words', C.refusalText === 'Nothing was downloaded yet. Next to the Download button there is a checkbox. Tick it only if '
    + 'none of your answers shows your name, student ID or email. Tick it, then press Download again.', C.refusalText);
  check('C: "Take me to the checkbox" closes the refusal and focuses the checkbox, in view',
    C.refusalFocus && C.refusalFocus.checkbox && C.refusalFocus.inView && C.refusalFocus.refusalGone, JSON.stringify(C.refusalFocus));
  check('C: the done panel says "It has your 2 pages."', C.doneText.includes('It has your 2 pages.'), C.doneText);
  check('C: both pages under the one unit, and the file passes selfCheck',
    C.checked.ok && Object.values(C.payload.crops).every(c => c.unit_id === 'q00') && Object.keys(C.payload.crops).length === 2, JSON.stringify(C.payload.crops && Object.keys(C.payload.crops)));

  }
  if (want('D')) {
  section('D. ENG 6 Mini-Project 1 post-lab (typed and image)');
  const eng6 = JSON.parse(readFileSync(join(REPO, 'tests/fixtures/eng6_mp1_postlab_1.6.0.json'), 'utf8'));
  const typedText = {};
  const D = await run('D', join(REPO, 'tests/fixtures/eng6_mp1_postlab_1.6.0.json'), async ({ page, tap, pick, countStep }) => {
    const panel = page.locator('[data-step-panel="2"]');
    await countStep(2);
    // In the file's order: one textarea per typed unit, one image input per image unit.
    let k = 0, ti = 0, ii = 0;
    const areas = panel.locator('textarea'), inputs = panel.locator('input[type="file"]');
    for (const p of eng6.problems) {
      for (const u of p.subsections) {
        if (u.submissionType === 'Text') {
          const min = Number(u.minWords) || 0;
          const text = `Invented answer ${++k}.${' word'.repeat(min)}`;
          const area = areas.nth(ti++);
          await area.click(); await area.fill(text); typedText[u.id] = text;
        } else if (u.submissionType === 'Image') {
          await pick(inputs.nth(ii++), pngFile);
        }
      }
    }
    await page.waitForTimeout(1500);
    return { generic: false };
  });
  report.D = D;
  common('D', D);
  check('D: the file passes selfCheck', D.checked.ok, JSON.stringify(D.checked));
  check('D: the done panel names the file, and no page count on a typed file',
    D.heading === `Your submission file is saved: ${D.fileName}.` && !/It has your/.test(D.doneText), `${D.heading} | ${D.doneText}`);
  check('D: the typed answers in the file are the ones entered',
    Object.keys(typedText).length > 0 && Object.entries(typedText).every(([id, t]) => D.payload.submission_data[id]?.answer === t),
    `${Object.keys(typedText).length} typed; ${JSON.stringify(Object.fromEntries(Object.keys(typedText).map(id => [id, D.payload.submission_data[id]?.answer])))}`);
  }
  if (want('F')) {
  section('F. faults A and C: a kept page, given a question, removed in the page');
  const F = await run('F', join(REPO, 'tests/fixtures/gbgen2_photo_test.json'), async (ctx) => {
    const { page, tap, pick } = ctx;
    const out = await handwritten(two, 2, (n) => (n === 1 ? 'q00' : 'group:g1'))(ctx);
    const panel = page.locator('[data-step-panel="2"]');
    // E107, order 2140 item 1: a photo too small to read (an invented 200 x 120 PNG). Not counted as actions.
    await panel.locator('input[type="file"][multiple]').setInputFiles(pngFile);
    await panel.locator('[role="alert"]').waitFor({ timeout: 60000 });
    out.tooSmallText = (await panel.locator('[role="alert"] li').first().innerText()).trim();
    await pick(panel.locator('input[type="file"][multiple]'), unreadFile);
    await panel.locator('[data-keep-page]').waitFor({ timeout: 120000 });
    // E107, order 2140 item 2: under "Not readable. Retake, remove or keep it." the retake sentence, always.
    const how = panel.locator('[data-not-readable-how]');
    out.howCount = await how.count();
    out.unreadBox = out.howCount ? await how.first().evaluate(el => ({
      box: (el.parentElement?.innerText ?? '').trim(), how: (el.textContent ?? '').trim(),
      first: (el.parentElement?.firstChild?.textContent ?? '').trim(), last: el === el.parentElement?.lastElementChild,
    })) : null;
    await tap(panel.locator('[data-keep-page]'));
    await page.waitForFunction(() => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === 3, null, { timeout: 60000 });
    const lab = panel.locator('[data-page-labeller]');
    await lab.locator('button[data-part="q00"]').waitFor();
    await page.waitForTimeout(400);
    await tap(lab.locator('button[data-part="q00"]'));
    out.keptCount = Number(await panel.locator('[data-page-count]').getAttribute('data-page-count'));
    // Remove page 3: asked in the page; Cancel keeps it.
    await tap(page.locator('[data-step-panel="2"] [aria-label="Remove page 3"]').first());
    out.askHeading = (await page.locator('[data-gradeloop-panel] h2').innerText()).trim();
    await tap(page.locator('[data-gradeloop-panel] button', { hasText: 'Cancel' }));
    out.afterCancel = await page.locator('[data-step-panel="2"] [aria-label="Remove page 3"]').count();
    await tap(page.locator('[data-step-panel="2"] [aria-label="Remove page 3"]').first());
    await tap(page.locator('[data-gradeloop-panel] button', { hasText: 'Remove' }));
    await page.waitForFunction(() => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === 2, null, { timeout: 30000 }).catch(() => {});
    out.afterRemove = Number(await panel.locator('[data-page-count]').getAttribute('data-page-count'));
    out.panelGone = await page.locator('[data-gradeloop-panel]').count() === 0;
    out.checkPages = await page.locator('[data-step-panel="3"] [data-check-page]').count();
    out.checkText = await page.locator('[data-step-panel="3"]').evaluate(el => el.textContent ?? '');
    return out;
  });
  report.F = F;
  common('F', F);
  check('F: a photo too small says the GradeLoop words (E107, order 2140 item 1)',
    F.tooSmallText === 'invented_plot.png: Too low resolution (200\u00d7120). Pages need at least 1500 px on the long side. '
      + 'Use the original photo, not a copy sent by email or message, and check that your camera is not set to a small size.', F.tooSmallText);
  check('F: under "Not readable. Retake, remove or keep it." the retake sentence (E107, order 2140 item 2)',
    F.howCount === 1 && F.unreadBox?.first === 'Not readable. Retake, remove or keep it.'
      && F.unreadBox.how === 'Retake the photo straight on, with the whole sheet in frame and good light.' && F.unreadBox.last
      && F.unreadBox.box === 'Not readable. Retake, remove or keep it.\nRetake the photo straight on, with the whole sheet in frame and good light.',
    JSON.stringify(F.unreadBox));
  check('F: the kept page was counted before it was removed', F.keptCount === 3, `${F.keptCount}`);
  check('F: "Remove page 3?" is asked in the page', F.askHeading === 'Remove page 3?', F.askHeading);
  check('F: Cancel keeps the page', F.afterCancel > 0);
  check('F: after Remove the count is 2 and the panel is gone', F.afterRemove === 2 && F.panelGone, `${F.afterRemove}`);
  check('F: Check shows 2 pages and no "Page 0"', F.checkPages === 2 && !/Page 0/.test(F.checkText), `${F.checkPages}`);
  check('F: the file passes selfCheck with 2 pages', F.checked.ok && F.checked.handedIn === 2 && F.payload.fixed_layout.pages === 2, JSON.stringify(F.checked));
  check('F: the removed page is not in the file (2 pages, 3 crops, none kept)',
    F.payload.pages.length === 2 && Object.keys(F.payload.crops).length === 3 && !JSON.stringify(F.payload).includes('kept_by_student'),
    `${F.payload.pages.length} pages, ${Object.keys(F.payload.crops).length} crops`);
  }
  if (want('G')) {
  section('G. fault B: the only page removed, then a reload');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  await page.goto(BASE);
  await page.locator('[data-welcome-notice] button', { hasText: 'Start' }).click();
  await page.locator('input[data-home-open]').setInputFiles(oneUnit);
  await page.waitForSelector('[data-gradeloop-steps]');
  await page.locator('[data-step-panel="1"] [data-step-next]').click();
  await page.locator('[data-step-panel="2"] input[type="file"][multiple]').setInputFiles(oneOne);
  await page.waitForFunction(() => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === 1, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  await page.locator('[data-step-panel="2"] [aria-label="Remove page 1"]').first().click();
  await page.locator('[data-gradeloop-panel] button', { hasText: 'Remove' }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === 0, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.reload();
  await page.waitForSelector('[data-gradeloop-steps]');
  await page.waitForTimeout(3000);
  const count = Number(await page.locator('[data-page-count]').getAttribute('data-page-count'));
  const shown = await page.locator('[data-step-panel="2"] img').count();
  await ctx.close();
  check('G: no browser dialog', dialogs.length === 0, dialogs.join(' | '));
  check('G: after the reload the removed page has not come back', count === 0 && shown === 0, `count ${count}, pictures ${shown}`);
  }
  // E107 21:08: the note under a handwritten part follows its page (H, I). No download: the
  // note is on step 2, and step 3 is read to see that the two agree.
  const noteRun = async (file) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const dialogs = [];
    page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
    await page.goto(BASE);
    await page.locator('[data-welcome-notice] button', { hasText: 'Start' }).click();
    await page.locator('input[data-home-open]').setInputFiles(file);
    await page.waitForSelector('[data-gradeloop-steps]');
    await page.locator('[data-step-panel="1"] [data-step-next]').click();
    const notes = () => page.evaluate(() => [...document.querySelectorAll('[data-step-panel="2"] [data-on-paper]')].map(el => ({
      state: el.getAttribute('data-on-paper'), text: el.innerText.replace(/\s+/g, ' ').trim(),
      tick: !!el.querySelector('svg.lucide'), green: el.className.includes('bg-green-50') && el.className.includes('text-green-800'),
      shown: !!el.offsetParent })));
    const checkLabels = () => page.evaluate(() => [...document.querySelectorAll('[data-step-panel="3"] [data-check-page]')].map(el => {
      const sel = el.querySelector('select');
      return sel ? sel.options[sel.selectedIndex]?.text ?? '' : (el.querySelector('.font-semibold')?.textContent ?? '');
    }));
    const waitCount = (n) => page.waitForFunction((k) => Number(document.querySelector('[data-page-count]')?.getAttribute('data-page-count')) === k, n, { timeout: 120000 });
    const waitNote = (i, state) => page.waitForFunction(([k, st]) => document.querySelectorAll('[data-step-panel="2"] [data-on-paper]')[k]?.getAttribute('data-on-paper') === st,
      [i, state], { timeout: 30000 }).catch(() => {});
    return { ctx, page, dialogs, notes, checkLabels, waitCount, waitNote };
  };
  const ADD_PHOTO = 'Answer on paper. Write this part on the answer page, and add a photo of the page above.';
  const ADDED = 'Answer on paper. Your page is added above.';
  const KEPT = 'Answer on paper. Your page is added above, but could not be read; your instructor grades it as it is.';
  if (want('H')) {
  section('H. E107 21:08: a typed question and one handwritten part, the note before and after the page');
  const r = await noteRun(typedOneHw);
  const before = await r.notes();
  await r.page.locator('[data-step-panel="2"] input[type="file"][multiple]').setInputFiles(oneOne);
  await r.waitCount(1);
  await r.waitNote(0, 'added');
  const after = await r.notes();
  const checkAfter = await r.checkLabels();
  await r.ctx.close();
  check('H: no browser dialog', r.dialogs.length === 0, r.dialogs.join(' | '));
  check('H: before any page, the note under 1(a) says to add a photo (no tick)',
    before.length === 1 && before[0].shown && before[0].state === 'none' && before[0].text === ADD_PHOTO && !before[0].tick, JSON.stringify(before));
  check('H: once the page is read and filed, the note says "Your page is added above." with the green tick',
    after.length === 1 && after[0].state === 'added' && after[0].text === ADDED && after[0].tick && after[0].green, JSON.stringify(after));
  check('H: step 3 shows the same page under 1(a)', JSON.stringify(checkAfter) === JSON.stringify(['1(a)']), JSON.stringify(checkAfter));
  }
  if (want('I')) {
  section('I. E107 21:08: two handwritten choices, only one with a page; then a kept page for the other');
  const r = await noteRun(typedTwoHw);
  const panel = r.page.locator('[data-step-panel="2"]');
  const before = await r.notes();
  await panel.locator('input[type="file"][multiple]').setInputFiles(oneOne);
  await r.waitCount(1);
  const unlabelled = await r.notes();
  const lab = panel.locator('[data-page-labeller]');
  await lab.locator('button[data-part="q01"]').waitFor();
  await r.page.waitForTimeout(400);
  await lab.locator('button[data-part="q01"]').click();
  await r.waitNote(0, 'added');
  const oneDone = await r.notes();
  const checkOne = await r.checkLabels();
  // A page the app cannot read, kept, and given to 1(b) and 1(c).
  await panel.locator('input[type="file"][multiple]').setInputFiles(unreadFile);
  await panel.locator('[data-keep-page]').waitFor({ timeout: 120000 });
  await panel.locator('[data-keep-page]').click();
  await r.waitCount(2);
  await lab.locator('button[data-part="group:g1"]').waitFor();
  await r.page.waitForTimeout(400);
  await lab.locator('button[data-part="group:g1"]').click();
  await r.waitNote(1, 'kept');
  const withKept = await r.notes();
  const checkTwo = await r.checkLabels();
  await r.ctx.close();
  const st = (ns) => ns.map(x => x.state).join(',');
  check('I: no browser dialog', r.dialogs.length === 0, r.dialogs.join(' | '));
  check('I: before any page, all three notes say to add a photo', before.length === 3 && before.every(x => x.state === 'none' && x.text === ADD_PHOTO && !x.tick), JSON.stringify(before));
  check('I: a page added but not yet given a question changes no note', st(unlabelled) === 'none,none,none', st(unlabelled));
  check('I: the page given to 1(a): only 1(a)\'s note changes, with the tick; 1(b) and 1(c) still say to add a photo',
    st(oneDone) === 'added,none,none' && oneDone[0].text === ADDED && oneDone[0].tick && oneDone[0].green
      && oneDone.slice(1).every(x => x.text === ADD_PHOTO && !x.tick), JSON.stringify(oneDone));
  check('I: step 3 agrees (one page, under 1(a))', JSON.stringify(checkOne) === JSON.stringify(['1(a)']), JSON.stringify(checkOne));
  check('I: a kept page given to 1(b) and 1(c): their notes say it could not be read, no tick; 1(a) keeps its tick',
    st(withKept) === 'added,kept,kept' && withKept[0].text === ADDED && withKept.slice(1).every(x => x.text === KEPT && !x.tick), JSON.stringify(withKept));
  check('I: step 3 agrees (1(a), and 1(b) and 1(c))', checkTwo.length === 2 && checkTwo[0] === '1(a)' && checkTwo[1] === '1(b) and 1(c)', JSON.stringify(checkTwo));
  }
} catch (err) {
  failed++;
  results.push(`  FAIL  the run did not finish\n          ${err.stack ?? err}`);
} finally {
  await browser.close();
}

function section(s) { results.push(`  ${s}`); }
function common(l, r) {
  check(`${l}: no browser dialog`, r.dialogs.length === 0, r.dialogs.join(' | '));
  check(`${l}: no request but the app's own files and version.json`, r.offsite.length === 0, r.offsite.join(' '));
  check(`${l}: the personal-information box was not ticked before the student ticked it`, r.preTicked === false);
  results.push(`        actions (taps, a file pick counted as 2): ${r.actions}; visible words per step: ${JSON.stringify(r.stepWords)}; done panel: ${r.doneWords}`);
}

const rep = arg('--report');
if (rep) writeFileSync(rep, JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) =>
  [k, { actions: v.actions, stepWords: v.stepWords, doneWords: v.doneWords, heading: v.heading, countLine: v.countLine, checked: v.checked }])), null, 2), 'utf8');

console.log('\nGradeLoop step screens, driven in Chrome at a phone\'s size\n');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
cleanUp();
process.exit(failed ? 1 : 0);
