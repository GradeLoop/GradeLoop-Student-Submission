// =====================================================
// GradeLoop: no request after the page has loaded, in a real browser
// =====================================================
// A reviewer loads the page, watches the network or switches it off, and then
// does everything a student does. This does the same, against the BUILT app:
//
//   - ON:  every request made after the page's load event is listed. There may
//          be none;
//   - OFF: mathematics is drawn in its own letters and a HEIC picture opens.
//
// The browser's cache is off throughout, so nothing passes by luck.
//
//   npm run build, serve dist/, then
//   node tests/after-load-browser.mjs [--url http://localhost:4317/GradeLoop-Student-Submission/] [--heic picture.heic]
//
// Without --heic the picture that needs the HEIC reader is left out, and the
// run says so: it then checks only that the reader came with the page.
//
// Needs Chrome (CHROME_PATH). Not part of `npm test`. Invented answers only.
// =====================================================

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import JSZip from 'jszip';
import { packageFile } from './gradeloopFixtures.mjs';

const args = process.argv.slice(2);
const APP_URL = args.includes('--url') ? args[args.indexOf('--url') + 1] : 'http://localhost:4317/GradeLoop-Student-Submission/';
const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? process.env.PROGRAMFILES ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
  : 'google-chrome');
/** No image is kept in this repository, and no library here can write HEIC. */
const HEIC = args.includes('--heic') ? args[args.indexOf('--heic') + 1] : null;
if (HEIC && !existsSync(HEIC)) { console.error(`no such file: ${HEIC}`); process.exit(2); }

const work = mkdtempSync(join(tmpdir(), 'gb-after-load-'));
const downloads = join(work, 'downloads');
mkdirSync(downloads);
const put = (name, data) => { const p = join(work, name); writeFileSync(p, data, 'utf8'); return p; }; // text and bytes alike: Node applies 'utf8' to a string and ignores it for a Buffer
const PACKAGE = put('homework.json', JSON.stringify(packageFile()));
const drawing = (type) => {
  const c = createCanvas(900, 700); const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 700); x.lineWidth = 6; x.beginPath(); x.moveTo(50, 650); x.lineTo(850, 50); x.stroke();
  return c.toBuffer(type);
};
const JPG = put('drawing.jpg', drawing('image/jpeg'));
const PNG = put('drawing.png', drawing('image/png'));

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n          ${detail}`}`);
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'gb-after-load-profile-'));
const PORT = 9484;
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let targets = [];
for (let i = 0; i < 75 && !targets.some(t => t.type === 'page'); i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
/** Every request of the page and of its workers, with whether the load event had come. */
let requests = []; let loaded = false; let open = new Map();
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId && { sessionId }) }));
});
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
  if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  if (m.method === 'Page.loadEventFired') loaded = true;
  if (m.method === 'Target.attachedToTarget') void send('Network.enable', {}, m.params.sessionId).catch(() => {});
  if (m.method === 'Network.requestWillBeSent' && /^https?:/.test(m.params.request.url)) {
    requests.push({ url: m.params.request.url.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, ''), after: loaded });
    open.set(m.params.requestId, m.params.request.url);
  }
  if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') open.delete(m.params.requestId);
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const until = async (expr, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evaluate(expr)) return true; await sleep(150); } return false; };
const pick = async (test, files, n = 0) => {
  const index = (await evaluate(`[...document.querySelectorAll('input[type=file]')].map((e, i) => (${test})(e) ? i : -1).filter(i => i >= 0)`))[n];
  const { root } = await send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId: nodeIds[index], files });
};
const press = (re) => evaluate(`(() => { const x = [...document.querySelectorAll('button')].find(e => ${re}.test(e.innerText) && e.offsetParent); x?.click(); return !!x; })()`);
const type = (n, text) => evaluate(`(() => { const t = document.querySelectorAll('textarea')[${n}];
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)});
  t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const shown = (n) => `document.querySelectorAll('img[alt^="Uploaded"]').length === ${n}`;
const network = (offline) => send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

const load = async () => {
  await network(false);
  await send('Page.navigate', { url: 'about:blank' }); await sleep(300);
  requests = []; loaded = false; open = new Map();
  await send('Page.navigate', { url: APP_URL });
  // The HEIC reader is asked for while the page loads and does not hold up the
  // load event, so loaded is: the event has come, and all that was asked for is here.
  for (let i = 0; i < 600 && !(loaded && open.size === 0); i++) await sleep(100);
};
const submission = async () => {
  for (const n of readdirSync(downloads)) rmSync(join(downloads, n));
  await evaluate(`(() => { const c = document.querySelector('input[type=checkbox]'); if (!c.checked) c.click(); })()`);
  await sleep(200);
  await press(/^\s*Download submission\s*$/);
  for (let i = 0; i < 225; i++) {
    await evaluate(`document.querySelector('[data-unfinished-answers] button:last-of-type')?.click()`);
    const f = readdirSync(downloads).find(n => n.endsWith('.bsz'));
    if (f) { await sleep(300); return JSZip.loadAsync(readFileSync(join(downloads, f))); } // E239 bytes: the downloaded archive
    await sleep(200);
  }
  return null;
};
/** Every step of a student's work, with one picture of each kind. */
const workThrough = async () => {
  await press(/I Understand|^Start$/); await sleep(200);
  await pick(`e => /zip/.test(e.accept)`, [PACKAGE]);
  await until(`document.querySelectorAll('textarea').length === 5`);
  await type(0, 'Invented: $V_T = \\frac{kT}{q}$ and $$\\int_0^T \\mathbf{x}\\,dt = \\sum_{n} \\mathcal{L}\\{x_n\\}$$');
  await type(1, 'Invented: ' + 'word '.repeat(55));
  await pick(`e => /heic/.test(e.accept)`, [JPG, PNG], 0);
  const two = await until(shown(2));
  if (HEIC) await pick(`e => /heic/.test(e.accept)`, [HEIC], 1);
  const three = HEIC ? await until(shown(3), 45000) : null;
  await sleep(500);
  return { two, three };
};
const katex = () => evaluate(`document.fonts.ready.then(() => { const f = [...document.fonts].filter(x => /KaTeX/.test(x.family)); const is = (s) => f.filter(x => x.status === s).map(x => x.family + ' ' + x.style + ' ' + x.weight); return { drawn: is('loaded'), missing: [...is('error'), ...is('loading')] }; })`);

try {
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable'); await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log('\nafter the page has loaded, network on');
  await load();
  check('the load event came, and nothing was still on its way', loaded && open.size === 0, [...open.values()].join());
  const on = await workThrough();
  check(HEIC ? 'the work can be done: three pictures, one of each kind' : 'the work can be done, with a JPG and a PNG', on.two && on.three !== false, JSON.stringify(on));
  check('the HEIC reader came with the page', requests.some(r => !r.after && /\/assets\/.*heic-to/.test(r.url)));
  check('a first submission file is made', !!await submission());
  check('and a second', !!await submission());
  await sleep(1000);
  const late = requests.filter(r => r.after).map(r => r.url);
  check('no request at all', late.length === 0, [...new Set(late)].join('\n          '));
  check('version.json was asked for once, while loading', requests.filter(r => r.url.endsWith('/version.json')).length === 1);

  console.log('\nafter the page has loaded, network off');
  await load();
  await evaluate(`localStorage.clear()`);
  await load();
  await network(true);
  const off = await workThrough();
  check('the JPG and the PNG are added', off.two);
  if (HEIC) check('the HEIC picture opens', off.three, await evaluate(`document.getElementById('main-scroll').innerText.match(/.*cannot be opened.*/)?.[0] ?? 'nothing said'`));
  const letters = await katex();
  check('the mathematics is drawn in its own letters', letters.drawn.length >= 4 && letters.missing.length === 0, JSON.stringify(letters));
  const z = await submission();
  check('the submission file is made', !!z);
  if (z && off.three) {
    const p = JSON.parse(await z.file(Object.keys(z.files).find(n => n.endsWith('.json'))).async('string'));
    const img = await loadImage(await z.file('q03_image_1.jpg').async('nodebuffer'));
    const c = createCanvas(img.width, img.height); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const [r, , b] = x.getImageData(20, 20, 1, 1).data;
    check('and holds the HEIC drawing, the right way up', p.submission_data.q03.images_submitted === 1 && b > 180 && r < 110, `${img.width}x${img.height}, corner ${r},${b}`);
  }
} catch (err) {
  check('the run finished', false, err.stack);
} finally {
  ws.close(); proc.kill(); await sleep(800);
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed${HEIC ? '' : ' (no HEIC picture given: --heic)'}\n`);
process.exit(failed ? 1 : 0);