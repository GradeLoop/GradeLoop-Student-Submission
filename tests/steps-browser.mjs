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
server = spawn(process.execPath, [join(REPO, 'node_modules/vite/bin/vite.js'), 'preview', '--outDir', dist, '--port', String(PORT), '--strictPort'],
  { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
const BASE = `http://localhost:${PORT}/GradeLoop-Student-Submission/`;
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* not yet */ }
  await new Promise(r => setTimeout(r, 200));
}

// ---------- the test files ----------
const blank = readFileSync(join(REPO, 'public/answer-page/GradeLoop_answer_page_GBGEN2.pdf'));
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
  writeFileSync(file, await out.save());
  return file;
};
const photoTest = JSON.parse(readFileSync(join(REPO, 'tests/fixtures/gbgen2_photo_test.json'), 'utf8'));
const unitOf = (id, name, max) => ({ ...photoTest.problems[0].subsections[0], id, name, max_pages: max, page_group: undefined });
const writeJson = (name, obj) => { const f = join(TMP, name); writeFileSync(f, JSON.stringify(obj)); return f; };
const twenty = writeJson('twenty.json', { ...photoTest, id: `${photoTest.id}-twenty`, title: 'Twenty questions (test)',
  problems: Array.from({ length: 20 }, (_, i) => ({ id: `p${i + 1}`, name: `Problem ${i + 1}`, description: 'Invented.',
    subsections: [JSON.parse(JSON.stringify(unitOf(`q${String(i + 1).padStart(2, '0')}`, String(i + 1), 2)))] })) });
const oneUnit = writeJson('one.json', { ...photoTest, id: `${photoTest.id}-one`, title: 'One question (test)',
  problems: [{ id: 'p1', name: 'Problem 1', description: 'Invented.', subsections: [JSON.parse(JSON.stringify(unitOf('q00', '1', 2)))] }] });
const two = await makePdf('two_pages.pdf', [['1  a  1 1', ['1(a) Invented answer']], ['1  b, c  1 1', ['1(b) and 1(c) Invented']]]);
const forty = await makePdf('forty_pages.pdf', Array.from({ length: 40 }, (_, i) => [`${(i >> 1) + 1}  -  ${(i % 2) + 1} 2`, [`Invented answer, question ${(i >> 1) + 1}`]]));
const twoOne = await makePdf('two_one.pdf', [['1  -  1 2', ['Invented, page 1']], ['1  -  2 2', ['Invented, page 2']]]);
const { PNG } = await import('pngjs');
const png = new PNG({ width: 200, height: 120 });
for (let i = 0; i < png.data.length; i += 4) { png.data[i] = 30; png.data[i + 1] = (i / 4) % 200; png.data[i + 2] = 200; png.data[i + 3] = 255; }
const pngFile = join(TMP, 'invented_plot.png');
writeFileSync(pngFile, PNG.sync.write(png));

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
  const countStep = async (n) => {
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
  await tap(page.locator('[data-welcome-notice] button', { hasText: 'Start' }));
  await pick(page.locator('input[data-home-open]'), assignmentFile);
  await page.waitForSelector('[data-gradeloop-steps]');
  await countStep(1);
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
  const doneWords = await page.evaluate(() => window.words(document.querySelector('[data-self-check]').innerText));
  await tap(page.locator('[data-self-check] button', { hasText: 'Close' }));
  const bytes = readFileSync(bsz);
  const checked = await sc.checkBuiltSuitcase(bytes, out.generic);
  const zip = await JSZip.loadAsync(bytes);
  const payload = JSON.parse(await zip.file(Object.keys(zip.files).find(n => !n.includes('/') && n.endsWith('.json'))).async('string'));
  await ctx.close();
  return { ...out, dialogs, offsite: offsite.filter(u => !/\/version\.json(\?|$)/.test(u)), actions, stepWords, preTicked, heading, doneWords, checked, payload };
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
      const pos = (await lab.locator('[data-labeller-position]').innerText()).trim();
      const n = Number(pos.replace(/\D+/g, ''));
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
const ONLY = (arg('--only') ?? 'A,B,C,D,E').split(',');
const want = (k) => ONLY.includes(k);
try {
  if (want('A')) {
  section('A. 3 units, 2 pages (the photo-test file)');
  const A = await run('A', join(REPO, 'tests/fixtures/gbgen2_photo_test.json'),
    handwritten(two, 2, (n) => (n === 1 ? 'q00' : 'group:g1')));
  report.A = A;
  common('A', A);
  check('A: step 1 says what to hand in before any page', A.stepWords[1] > 0);
  check('A: the running count says 2 pages of 2', A.countLine.startsWith('2 pages added; this homework allows 2'), A.countLine);
  check('A: the file passes selfCheck', A.checked.ok, JSON.stringify(A.checked));
  check('A: the answers PDF has 2 pages (spec 3.4, T1)', A.checked.pages === 2 && A.payload.fixed_layout.pages === 2, `${A.checked.pages}`);
  check('A: the complete line names the 2 pages handed in (T2)', A.heading === 'Your submission file is complete: 2 pages.', A.heading);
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
  const C = await run('C', oneUnit, handwritten(twoOne, 2, null));
  report.C = C;
  common('C', C);
  check('C: no labelling step', C.labeller === 0);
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
  check('D: the typed answers in the file are the ones entered',
    Object.keys(typedText).length > 0 && Object.entries(typedText).every(([id, t]) => D.payload.submission_data[id]?.answer === t),
    `${Object.keys(typedText).length} typed; ${JSON.stringify(Object.fromEntries(Object.keys(typedText).map(id => [id, D.payload.submission_data[id]?.answer])))}`);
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
  [k, { actions: v.actions, stepWords: v.stepWords, doneWords: v.doneWords, heading: v.heading, countLine: v.countLine, checked: v.checked }])), null, 2));

console.log('\nGradeLoop step screens, driven in Chrome at a phone\'s size\n');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
cleanUp();
process.exit(failed ? 1 : 0);
