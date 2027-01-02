// =====================================================
// Photographs and Download, pressed at the worst moments, many times in a row
// =====================================================
//   npm run build && npx vite preview --port 4317 --strictPort
//   node tests/pending-photos-browser.mjs [--url <app>] [--runs 10]
//
// On 24 December 2026 a student who picked photographs and pressed Download at
// once could get a file without them, and the app called it complete. It
// happened now and then, because the page usually caught up in time. Here the
// page is made slow on purpose, so what depended on luck fails every time:
//
//   A  React draws 400 ms late, as on a busy phone. Photographs are picked and
//      Download is pressed while they are being prepared.
//   B  The app's own question to the server ("am I the live build?") takes
//      1.5 s. Photographs are picked in that time, after Download was pressed.
//   C  One of the picked files cannot be read. No file may be made as if
//      nothing were missing.
//   D  Save Backup in the situation of A.
//   E  Counting the photographs in the finished file fails. No file is saved,
//      the page says to try again, and trying again gives the file.
//
// The rule in every case: a file on disk holds every photograph on the page.
// Not in `npm test`: it needs Chrome and a server. CHROME_PATH overrides.
// Every image and answer is invented here.
// =====================================================

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { createCanvas } from '@napi-rs/canvas';
import { packageFile } from './gradeloopFixtures.mjs';

const args = process.argv.slice(2);
const opt = (name, otherwise) => (args.includes(name) ? args[args.indexOf(name) + 1] : otherwise);
const APP_URL = opt('--url', 'http://localhost:4317/GradeLoop-Student-Submission/');
const RUNS = Number(opt('--runs', '10'));
const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? process.env.PROGRAMFILES ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
  : 'google-chrome');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const work = mkdtempSync(join(tmpdir(), 'gb-pending-photos-'));
const downloads = join(work, 'downloads');
mkdirSync(downloads);
const put = (name, data) => { const p = join(work, name); writeFileSync(p, data, 'utf8'); return p; }; // text and bytes alike: Node applies 'utf8' to a string and ignores it for a Buffer
const PACKAGE = put('homework.json', JSON.stringify(packageFile()));
const photo = (seed) => {
  const c = createCanvas(1600, 1200);
  const x = c.getContext('2d');
  const d = x.createImageData(1600, 1200);
  let r = seed * 7919 + 1;
  for (let i = 0; i < d.data.length; i += 4) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = 120 + ((r >> 16) & 63);
    d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c.toBuffer('image/jpeg', 90);
};
const PHOTOS = [1, 2].map(s => put(`photo${s}.jpg`, photo(s)));
const BROKEN = put('broken.jpg', Buffer.alloc(6000, 0x5a));

/** Switched on by the test, off by default: late drawing, and a slow answer from the server. */
const SLOW = `(() => {
  window.__late = 0; window.__slowServer = 0;
  const post = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (...a) {
    if (window.__late > 0) setTimeout(() => post.apply(this, a), window.__late); else post.apply(this, a);
  };
  const ask = window.fetch.bind(window);
  window.fetch = async (...a) => {
    if (window.__slowServer > 0 && String(a[0]?.url ?? a[0]).includes('version.json')) await new Promise(r => setTimeout(r, window.__slowServer));
    return ask(...a);
  };
})()`;

const profile = join(work, 'profile');
const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9474', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
let ws;
let failed = 0;
try {
  let targets = [];
  for (let i = 0; i < 75 && !targets.some(t => t.type === 'page'); i++) {
    try { targets = await (await fetch('http://127.0.0.1:9474/json/list')).json(); } catch { /* starting */ }
    await sleep(200);
  }
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === 'Page.javascriptDialogOpening') void send('Page.handleJavaScriptDialog', { accept: true });
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await evaluate(expression)) return true; await sleep(50); } return false; };
  const setFiles = async (accepts, n, files) => {
    const { root } = await send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
    const idx = await evaluate(`[...document.querySelectorAll('input[type=file]')].map((e, i) => (${accepts})(e) ? i : -1).filter(i => i >= 0)`);
    await send('DOM.setFileInputFiles', { nodeId: nodeIds[idx[n]], files });
  };
  const pickPhotos = (files) => setFiles(`e => /heic/.test(e.accept)`, 0, files);
  // The GradeLoop step screens (work order of 31 December 2026, T6): Download is on step 4, named
  // "Download"; the backup button is "Save backup". A build without them is driven as before.
  const press = (label) => evaluate(`(() => {
    const names = { 'Download submission': ['Download submission', 'Download'], 'Save Backup': ['Save Backup', 'Save backup'] }['${label}'] ?? ['${label}'];
    if (names.includes('Download')) document.querySelector('[data-step-tab="4"]')?.click();
    [...document.querySelectorAll('button')].find(e => names.includes(e.innerText.trim()) && e.offsetParent).click(); })()`);
  const tick = () => evaluate(`(() => { const c = document.querySelector('input[type=checkbox]'); if (!c.checked) c.click(); })()`);
  /** Answers the list of empty and short answers, if it is up. */
  const anyway = () => evaluate(`document.querySelector('[data-unfinished-answers] button:last-of-type')?.click()`);
  const onPage = () => evaluate(`document.querySelectorAll('img[alt^="Uploaded"]').length`);

  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: SLOW });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  /** A fresh assignment with one typed answer. */
  const fresh = async () => {
    for (const n of readdirSync(downloads)) rmSync(join(downloads, n));
    for (const clear of [true, false]) {
      await send('Page.navigate', { url: APP_URL });
      await until(`document.querySelectorAll('input[type=file]').length > 0`, 60000);
      if (clear) await evaluate('localStorage.clear()');
    }
    await evaluate(`[...document.querySelectorAll('button')].find(x => /I Understand|^Start$/.test(x.innerText.trim()))?.click()`);
    await setFiles(`e => /zip/.test(e.accept)`, 0, [PACKAGE]);
    if (!await until(`document.querySelectorAll('textarea').length === 5`)) throw new Error('the assignment did not open');
    await evaluate(`(() => { const t = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'typed'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await tick();
    await sleep(100);
  };
  /** The first file saved within `ms`, or null once the page asks or refuses and stays quiet. */
  const saved = async (re, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      await anyway();
      const f = readdirSync(downloads).find(n => re.test(n));
      if (f) { await sleep(150); return readFileSync(join(downloads, f)); } // E239 bytes: the downloaded file
      if (await evaluate(`!!document.querySelector('[role=dialog]')`)) { await sleep(400); if (!readdirSync(downloads).some(n => re.test(n))) return null; }
      await sleep(50);
    }
    return null;
  };
  /** Images the payload counts, and images actually in the archive, for the unit the photographs went to. */
  const inFile = async (bytes) => {
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files);
    const payload = JSON.parse(await zip.file(names.find(n => n.endsWith('.json'))).async('string'));
    return { counted: payload.submission_data.q02.images_submitted, there: names.filter(n => /^q02_image_\d+\.jpg$/.test(n)).length };
  };
  const report = (name, results) => {
    const bad = results.filter(r => !r.ok);
    if (bad.length) failed += 1;
    console.log(`  ${bad.length ? 'FAIL' : 'PASS'}  ${name}: right ${results.length - bad.length} of ${results.length}${bad.length ? `\n          first wrong: ${bad[0].said}` : ''}`);
  };
  /** Pressed too early: no file, or a file with both. Then asked again and ticked: a file with both. */
  const bothOrNone = async () => {
    const early = await saved(/\.bsz$/, 12000);
    if (early) {
      await until(`document.querySelectorAll('img[alt^="Uploaded"]').length === 2`);
      const f = await inFile(early);
      return { ok: f.counted === 2 && f.there === 2, said: `the file has ${f.there} photographs, the page ${await onPage()}` };
    }
    await until(`document.querySelectorAll('img[alt^="Uploaded"]').length === 2`);
    await evaluate(`window.__late = 0; window.__slowServer = 0; [...document.querySelectorAll('[role=dialog] button')].at(-1)?.click()`);
    await sleep(300);
    await tick(); await sleep(100); await press('Download submission');
    const file = await saved(/\.bsz$/, 12000);
    if (!file) return { ok: false, said: 'no file, also after confirming again' };
    const f = await inFile(file);
    return { ok: f.counted === 2 && f.there === 2, said: `after confirming again the file has ${f.there} photographs` };
  };
  const many = async (n, one) => { const out = []; for (let i = 0; i < n; i++) { await fresh(); out.push(await one()); } return out; };

  console.log(`\nPhotographs and Download, ${RUNS} times each: ${APP_URL}\n`);
  report('A  pressed while photographs are prepared, on a page that draws late', await many(RUNS, async () => {
    await evaluate('window.__late = 400');
    await pickPhotos(PHOTOS);
    await press('Download submission');
    return bothOrNone();
  }));
  report('B  photographs picked after Download was pressed, before the file was made', await many(RUNS, async () => {
    await evaluate('window.__slowServer = 1500');
    await press('Download submission');
    await until(`!!document.querySelector('[data-unfinished-answers]')`, 3000);
    await anyway();
    await sleep(100);
    await pickPhotos(PHOTOS);
    return bothOrNone();
  }));
  report('C  a file that cannot be read stops the download, and is named on the page', await many(Math.ceil(RUNS / 2), async () => {
    await pickPhotos([BROKEN]);
    await press('Download submission');
    const file = await saved(/\.bsz$/, 2500);
    const named = await evaluate(`[...document.querySelectorAll('[role=alert]')].some(e => /broken\\.jpg/.test(e.innerText)
      && e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().bottom <= innerHeight)`);
    return { ok: !file && named, said: file ? 'a file was made all the same' : 'the line is not in view' };
  }));
  report('D  a backup saved while photographs are prepared holds them', await many(Math.ceil(RUNS / 2), async () => {
    await evaluate('window.__late = 400');
    await pickPhotos(PHOTOS);
    await press('Save Backup');
    const file = await saved(/_backup\.json$/, 8000);
    const n = file ? Object.values(JSON.parse(file.toString()).submission_data).reduce((k, a) => k + (a.imageAnswers?.length ?? 0), 0) : -1;
    return { ok: n === 2, said: n < 0 ? 'no backup' : `the backup has ${n}` };
  }));
  report('E  no file when its photographs cannot be counted, and one on trying again', await many(Math.ceil(RUNS / 2), async () => {
    await pickPhotos(PHOTOS);
    await until(`document.querySelectorAll('img[alt^="Uploaded"]').length === 2`);
    await sleep(200); await tick(); await sleep(100);
    // Reading the finished file's own data fails, and nothing else does.
    await evaluate(`(() => { const real = JSON.parse; window.__real = real; JSON.parse = function (t, ...a) {
      if (String(t).includes('images_submitted')) throw new Error('made to fail'); return real.call(JSON, t, ...a); }; })()`);
    await press('Download submission');
    const file = await saved(/\.bsz$/, 12000);
    const asked = await evaluate(`!!document.querySelector('[data-package-incomplete]')`);
    await evaluate('JSON.parse = window.__real');
    if (file || !asked) return { ok: false, said: file ? 'a file was saved uncounted' : 'the page did not say to try again' };
    await press('Try again');
    const again = await saved(/\.bsz$/, 12000);
    const f = again && await inFile(again);
    return { ok: !!f && f.counted === 2 && f.there === 2, said: 'no complete file on trying again' };
  }));
} catch (err) {
  failed += 1;
  console.log(`  FAIL  the run finished\n          ${err.stack}`);
} finally {
  ws?.close(); proc.kill(); await sleep(800);
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
console.log(`\n${failed ? `${failed} failed` : 'all passed'}\n`);
process.exit(failed ? 1 : 0);
