// =====================================================
// Saying which part each page is, one tap per page, in a real browser
// =====================================================
//   npm run build && npx vite preview --port 4317 --strictPort
//   node tests/page-labeller-browser.mjs [--url <app>] [--shots <dir>] [--pages 40]
//
// An invented homework of 20 parts is answered on 40 pages, all picked at once
// on a phone-sized screen, and labelled with one tap on each page. The taps are
// real ones, at a place on the screen, so a button that moved would be missed.
// Then the submission is opened: every page must be under its part.
//
// The time printed is the app's: from a tap to the next page being on screen
// and ready for a tap. How fast a person reads a page is not in it.
//
// Not in `npm test`: it needs Chrome and a server. CHROME_PATH overrides.
// Every page is drawn here on the blank answer page; nothing is written to the
// repository.
// =====================================================

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { GENERIC_PNG, loadModule } from './captureSet.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const APP_URL = opt('--url') ?? 'http://localhost:4317/GradeLoop-Student-Submission/';
const SHOTS = opt('--shots');
const PAGES = Number(opt('--pages') ?? 40);
const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? process.env.PROGRAMFILES ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
  : 'google-chrome');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { ok ? passed++ : failed++; console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n          ${detail}`}`); };

const work = mkdtempSync(join(tmpdir(), 'gb-labeller-'));
const downloads = join(work, 'downloads');
mkdirSync(downloads);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---------- the homework: 5 problems of 4 parts, two pages for each part ----------
const { decryptJson } = await loadModule('cryptoService.ts', 'plb_crypto.mjs');
const sample = await decryptJson(readFileSync(join(HERE, 'fixtures', 'generic_sheet_sample.json'), 'utf8').trim());
const LETTERS = ['a', 'b', 'c', 'd'];
const problems = [1, 2, 3, 4, 5].map(n => ({
  id: `p${n}`, name: `Invented topic ${n}`, description: '',
  subsections: LETTERS.map(l => ({ id: `s${n}${l}`, name: `Invented question ${n}${l}`, description: '', points: 5, submissionType: 'Handwritten' })),
}));
const parts = problems.flatMap((p, i) => LETTERS.map(l => ({
  ...sample.parts[0], part_id: `${i + 1}(${l})`, label: `Problem ${i + 1}, part (${l})`, problem_number: i + 1, subsection_letter: l,
})));
const HOMEWORK = join(work, 'homework.json');
writeFileSync(HOMEWORK, JSON.stringify({ ...sample, id: 'labeller', courseCode: 'TEST9', title: 'Forty pages', problems, parts }), 'utf8');
const wanted = Array.from({ length: PAGES }, (_, i) => parts[Math.floor(i / 2) % parts.length].part_id);

const blank = await loadImage(readFileSync(GENERIC_PNG)); // E239 bytes: a PNG
const files = wanted.map((part, i) => {
  const c = createCanvas(blank.width, blank.height);
  const x = c.getContext('2d');
  x.drawImage(blank, 0, 0);
  x.fillStyle = '#1b2a5c';
  x.font = '260px sans-serif';
  x.fillText(part, 900, 1300);
  x.font = '90px sans-serif';
  x.fillText(`invented working, sheet ${i + 1}`, 500, 1700);
  const path = join(work, `page${String(i + 1).padStart(2, '0')}.jpg`);
  writeFileSync(path, c.toBuffer('image/jpeg', 80)); // E239 bytes: a JPEG
  return path;
});

// ---------- the browser ----------
const profile = join(work, 'profile');
const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9482', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let ws;
try {
  let target;
  for (let i = 0; i < 75 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:9482/json/list')).json()).find(t => t.type === 'page'); } catch {}
    await sleep(200);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, ms = 15000, every = 100) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evaluate(expression)) return true; await sleep(every); } return false; };
  const pick = async (test, paths) => {
    const { root } = await send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
    const n = await evaluate(`[...document.querySelectorAll('input[type=file]')].findIndex(${test})`);
    await send('DOM.setFileInputFiles', { nodeId: nodeIds[n], files: paths });
  };
  const tapAt = async ({ x, y }) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const BOX = `document.querySelector('[data-page-labeller]')`;
  const placeOf = (part) => evaluate(`(() => { const r = ${BOX}.querySelector('[data-part="${part}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const position = () => evaluate(`${BOX}?.querySelector('[data-labeller-position]')?.innerText ?? 'done'`);
  const labels = () => evaluate(`(() => { const s = JSON.parse(localStorage.getItem('gradebridge_submission')); return s.pages.map(p => (Object.values(s.crops).find(c => c.fromPage === p.id)?.partIds ?? []).join('+')); })()`);
  const nav = (which) => evaluate(`[...${BOX}.querySelectorAll('button:not([data-part])')].at(${which}).click()`);
  const shot = async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }; // E239 bytes: a PNG

  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 700, deviceScaleFactor: 2, mobile: true });
  // 700 high: what is left of a phone's screen under the browser's own bars.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.navigate', { url: APP_URL });
  await until(`document.querySelectorAll('input[type=file]').length > 0`, 60000);
  await evaluate(`[...document.querySelectorAll('button')].find(x => /I Understand|^Start$/.test(x.innerText.trim()))?.click()`);
  await pick(`e => /zip/.test(e.accept)`, [HOMEWORK]);
  await until(`/Your Pages/.test(document.body.innerText)`);
  check('with no page yet there is nothing to label', await evaluate(`!${BOX}`));

  console.log(`\nOne tap per page: ${PAGES} pages, ${parts.length} parts: ${APP_URL}\n`);
  let t0 = Date.now();
  await pick(`e => e.multiple && /pdf/.test(e.accept)`, files);
  const all = await until(`document.querySelectorAll('select[id^=problem-for-]').length === ${PAGES}`, 400000, 500);
  check(`all ${PAGES} pages, picked at once, are read`, all, String(await evaluate(`document.querySelectorAll('select[id^=problem-for-]').length`)));
  console.log(`          (${((Date.now() - t0) / 1000).toFixed(0)} s to add and read them)`);
  await sleep(1500);

  await evaluate(`${BOX}.scrollIntoView({ block: 'start' })`);
  await sleep(500);
  check('on a phone the page and every part button are on screen together, above the bar', await evaluate(`(() => { const end = Math.min(innerHeight, ...[...document.querySelectorAll('.fixed.bottom-0')].map(e => e.getBoundingClientRect()).filter(r => r.left >= 0 && r.width > 0).map(r => r.top));
    return [...${BOX}.querySelectorAll('[data-part], img')].every(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= end && r.left >= 0 && r.right <= innerWidth; }); })()`),
    JSON.stringify(await evaluate(`[innerHeight, ...[...${BOX}.querySelectorAll('[data-part], img')].map(e => Math.round(e.getBoundingClientRect().bottom))]`)));
  check('no sideways scrolling', await evaluate(`document.scrollingElement.scrollWidth <= innerWidth`));
  await shot('phone_first_page');

  // Where the buttons are, read once: they may not move from page to page.
  const place = {};
  for (const p of parts) place[p.part_id] = await placeOf(p.part_id);

  // ---------- a tap too many ----------
  await sleep(400);
  await tapAt(place[wanted[0]]); await tapAt(place[wanted[0]]);
  await sleep(1300);
  check('a double tap labels one page, not two', (await labels()).filter(Boolean).length === 1, (await labels()).join(' '));

  // ---------- the rest, one tap each ----------
  const READY = `(() => { const i = ${BOX}?.querySelector('img[alt^="Photo"]'); return ${BOX}?.querySelector('[data-labeller-done]') ? 'done' : i && i.complete && i.naturalWidth > 0 ? ${BOX}.querySelector('[data-labeller-position]').innerText : ''; })()`;
  const turn = [];
  t0 = Date.now();
  for (let i = 1; i < PAGES; i++) {
    await sleep(320); // the pause within which a tap is taken for a double tap
    const now = await position();
    if (now !== `${i + 1} / ${PAGES}`) { check(`page ${i + 1} is shown in its turn`, false, now); break; }
    const s = performance.now();
    await tapAt(place[wanted[i]]);
    await until(`(() => { const r = ${READY}; return r !== '' && r !== '${now}'; })()`, 5000, 5);
    turn.push(performance.now() - s);
  }
  const total = (Date.now() - t0) / 1000;
  turn.sort((a, b) => a - b);
  console.log(`          (${turn.length} taps in ${total.toFixed(1)} s with 0.32 s between them; tap to next page ready: middle ${turn[turn.length >> 1].toFixed(0)} ms, slowest ${turn.at(-1).toFixed(0)} ms)`);
  await sleep(1500);
  check(`${PAGES} pages, ${PAGES} taps: every page has the part tapped`, JSON.stringify(await labels()) === JSON.stringify(wanted), (await labels()).join(' '));
  check('and it says so when none is left', await evaluate(`!!${BOX}.querySelector('[data-labeller-done]')`));
  await shot('phone_done');

  // ---------- going back ----------
  await nav(0);
  await sleep(600);
  check('back from the end: the last page, with its part marked', await position() === `${PAGES} / ${PAGES}`
    && await evaluate(`[...${BOX}.querySelectorAll('[aria-pressed=true]')].map(e => e.dataset.part).join()`) === wanted.at(-1));
  await evaluate(`${BOX}.querySelector('[data-part="1(a)"]').click()`);
  await sleep(1300);
  check('another tap changes its part', (await labels()).at(-1) === '1(a)');
  await nav(0); await sleep(600);
  await evaluate(`${BOX}.querySelector('[data-part="${wanted.at(-1)}"]').click()`);
  await sleep(1300);

  // ---------- the list below still works, and both agree ----------
  await evaluate(`document.querySelectorAll('[data-part-ticks]')[0].querySelectorAll('input')[1].click()`);
  await sleep(1300);
  check('a second part is ticked in the list, and the page keeps both', (await labels())[0] === '1(a)+1(b)', (await labels())[0]);
  await evaluate(`document.querySelectorAll('[data-part-ticks]')[0].querySelectorAll('input')[1].click()`);
  await sleep(600);

  // ---------- the file ----------
  await evaluate(`document.querySelector('#personal-info-confirmation input[type=checkbox]').click()`);
  await sleep(400);
  await evaluate(`[...document.querySelectorAll('button')].find(x => /Download submission/.test(x.innerText) && x.offsetParent).click()`);
  let zip = null;
  for (let i = 0; i < 480 && !zip; i++) {
    await evaluate(`[...document.querySelectorAll('button')].find(x => /Download anyway/.test(x.innerText))?.click()`);
    zip = readdirSync(downloads).find(f => f.endsWith('.zip')) ?? null;
    await sleep(250);
  }
  check('the submission is made', !!zip);
  if (zip) {
    await sleep(500);
    const z = await JSZip.loadAsync(readFileSync(join(downloads, zip))); // E239 bytes: the downloaded archive
    const payload = JSON.parse(await z.file(Object.keys(z.files).find(n => n.endsWith('.json') && !n.includes('/'))).async('string'));
    const got = Object.values(payload.crops).sort((a, b) => Number(/\d+/.exec(a.page_file)[0]) - Number(/\d+/.exec(b.page_file)[0])).map(c => c.part_id);
    check('in the file every page is under its part, and none is unlabelled', JSON.stringify(got) === JSON.stringify(wanted), got.join(' '));
  }

  // ---------- a computer screen ----------
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate(`document.querySelector('[data-self-check] button')?.click()`);
  await nav(0); await sleep(500);
  await evaluate(`${BOX}.scrollIntoView({ block: 'start' })`); await sleep(400);
  check('on a computer each button also shows its question\'s title', await evaluate(`${BOX}.querySelector('[data-part="1(b)"]').innerText.includes('Invented question 1b')`));
  await shot('computer');
} catch (err) {
  check('the run finished', false, err.stack);
} finally {
  ws?.close(); proc.kill(); await sleep(800);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
