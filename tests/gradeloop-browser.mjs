// =====================================================
// A GradeLoop assignment, start to finish, in a real browser
// =====================================================
//   npm run build && npx vite preview --port 4317 --strictPort
//   node tests/gradeloop-browser.mjs [--url <app>] [--shots <dir>] [--faults-only]
//
// What `tests/gradeloop-tests.mjs` cannot see: the page itself, the browser's
// own image decoder, its small store, and the file as it lands on disk. The
// four faults of the interface report are each checked here by what a student
// meets, with no use of the app's own code, so the same checks can be run
// against an older build (`--faults-only`), where they fail:
//
//   fault 1  a photograph is kept so large that the autosave stops
//   fault 2  a clear background is handed in as black
//   fault 3  an image that cannot be read leaves the download waiting for good
//   fault 4  loading the assignment again erases the answers without asking
//
// Not in `npm test`: it needs Chrome and a server. CHROME_PATH overrides.
// Every image and answer is invented here; nothing is written to the repository.
// =====================================================

import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { packageFile } from './gradeloopFixtures.mjs';

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const APP_URL = opt('--url') ?? 'http://localhost:4317/GradeLoop-Student-Submission/';
const SHOTS = opt('--shots');
const FAULTS_ONLY = args.includes('--faults-only');
/** Draws every change this many milliseconds late, as a busy computer does. A check that then fails looked too early. */
const LATE = Number(opt('--late') ?? 0);
const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32'
  ? join(process.env.ProgramFiles ?? process.env.PROGRAMFILES ?? '', 'Google', 'Chrome', 'Application', 'chrome.exe')
  : 'google-chrome');

// ---------- the files ----------
const work = mkdtempSync(join(tmpdir(), 'gb-gradeloop-browser-'));
const downloads = join(work, 'downloads');
mkdirSync(downloads);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const put = (name, data) => { const p = join(work, name); writeFileSync(p, data, 'utf8'); return p; }; // text and bytes alike: Node applies 'utf8' to a string and ignores it for a Buffer
const PACKAGE = put('homework.json', JSON.stringify(packageFile()));
const PACKAGE_COPY = put('homework (1).json', JSON.stringify(packageFile()));
/** The case of the walk of 26 December 2026: four parts, the second asking for 50 words. */
const WALK = put('walk.json', (() => {
  const p = packageFile();
  p.problems = [{ ...p.problems[0], subsections: ['a', 'b', 'c', 'd'].map((l, i) => ({
    id: `q0${i}`, name: `1(${l})`, description: 'Invented.', points: i === 0 ? 1 : 3, submissionType: 'Text', ...(l === 'b' ? { minWords: 50 } : {}) })) }];
  return JSON.stringify(p);
})());
const LATER = put('later.json', JSON.stringify({ ...packageFile(), format: 'gradeloop-student-package-2.0' }));
const REPUBLISHED = put('republished.json', JSON.stringify({ ...packageFile(), assignment_fingerprint: 'e'.repeat(64) }));

/** Noise on a gradient: compresses about as badly as a photograph does. */
const photo = (seed, w = 2600, h = 1950) => {
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  const d = x.createImageData(w, h);
  let r = seed * 7919 + 1;
  for (let i = 0; i < d.data.length; i += 4) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    const v = 110 + ((i / 4) % w) / w * 90 + ((r >> 16) & 31);
    d.data[i] = v; d.data[i + 1] = v * 0.95; d.data[i + 2] = v * 0.9; d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return c.toBuffer('image/jpeg', 92);
};
const PHOTOS = [1, 2, 3].map(s => put(`photo${s}.jpg`, photo(s)));
/** The largest assignment allowed asks for 8 images, with a package just under 1 MB. Room for 12 here, for a margin. */
const TWELVE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(s => put(`eight${s}.jpg`, photo(s + 10)));
const LARGEST = put('largest.json', (() => {
  const p = packageFile();
  p.problems[0].subsections[2].maxImages = 8;
  p.problems[1].subsections[0].maxImages = 4;
  const c = createCanvas(640, 400);
  const x = c.getContext('2d');
  const d = x.createImageData(640, 400);
  let r = 5;
  for (let i = 0; i < d.data.length; i += 1) { r = (r * 1103515245 + 12345) & 0x7fffffff; d.data[i] = i % 4 === 3 ? 255 : r >> 16; }
  x.putImageData(d, 0, 0);
  const png = c.toBuffer('image/png');
  // A real picture, then bytes after its end, which decoders ignore, up to the size.
  const room = 1048576 - 1000 - JSON.stringify(p).length;
  const padded = Buffer.concat([png, Buffer.alloc(Math.max(0, Math.floor(room * 3 / 4) - png.length), 7)]);
  p.problems[1].description += `\n![Noise that fills the package](data:image/png;base64,${padded.toString('base64')})`;
  return JSON.stringify(p);
})());
const CLEAR = put('plot.png', (() => {
  const c = createCanvas(800, 600);
  const x = c.getContext('2d');
  x.strokeStyle = '#0033cc'; x.lineWidth = 6;
  x.beginPath(); x.moveTo(50, 550); x.lineTo(750, 50); x.stroke();
  return c.toBuffer('image/png');
})());
const BROKEN = put('broken.jpg', Buffer.alloc(6000, 0x5a));
const NOT_ONE = put('notes.json', 'only some notes');
/** An electronic assignment of the older kind, which loads without asking. */
const OLDER = put('older.json', JSON.stringify({ courseCode: 'TEST7', title: 'Older kind', preamble: '', problems: [
  { name: 'One', description: '', subsections: [{ name: 'a', description: 'Invented.', points: 1, submissionType: 'Text' }] }] }));
// ---------- the browser ----------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const openBrowser = async (port) => {
  const profile = mkdtempSync(join(tmpdir(), 'gb-gradeloop-profile-'));
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  let targets = [];
  for (let i = 0; i < 75 && !targets.some(t => t.type === 'page'); i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch {}
    await sleep(200);
  }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map(); const dialogs = [];
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    if (m.method === 'Page.javascriptDialogOpening') { dialogs.push(`${m.params.type}: ${m.params.message}`); send('Page.handleJavaScriptDialog', { accept: true }); }
  });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await evaluate(expr)) return true; await sleep(150); }
    return false;
  };
  const waitFor = async (expr, what, ms) => { if (!await until(expr, ms)) throw new Error(`timed out waiting for ${what}`); };
  const setFiles = async (index, files) => {
    const { root } = await send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId: nodeIds[index], files });
  };
  const inputs = (test) => evaluate(`[...document.querySelectorAll('input[type=file]')].map((e, i) => (${test})(e) ? i : -1).filter(i => i >= 0)`);
  const close = async () => { ws.close(); proc.kill(); await sleep(800); try { rmSync(profile, { recursive: true, force: true }); } catch {} };
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  if (LATE) await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...a) { setTimeout(() => post.apply(this, a), ${LATE}); }; })()` });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const open = async () => {
    await send('Page.navigate', { url: APP_URL });
    await waitFor(`document.querySelectorAll('input[type=file]').length > 0`, 'the app', 60000);
    await evaluate(`[...document.querySelectorAll('button')].find(x => /I Understand|^Start$/.test(x.innerText.trim()))?.click()`);
    await sleep(300);
  };
  const shot = async (name) => {
    if (!SHOTS) return;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64')); // E239 bytes: a PNG
  };
  return { send, evaluate, until, waitFor, setFiles, inputs, close, open, shot, dialogs };
};

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n          ${detail}`}`);
};

const STATE = `JSON.parse(localStorage.getItem('gradebridge_submission') || '{}')`;
const PANEL = `document.querySelector('[data-gradeloop-panel]')`;
const click = (b, re) => b.evaluate(`(() => { const x = [...document.querySelectorAll('button')].find(e => ${re}.test(e.innerText) && e.offsetParent); x?.click(); return !!x; })()`);
const panelButton = (b, n) => b.evaluate(`[...${PANEL}.querySelectorAll('button')][${n}].click()`);
const type = (b, n, text) => b.evaluate(`(() => { const t = document.querySelectorAll('textarea')[${n}];
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)});
  t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const typed = (b, n) => b.evaluate(`document.querySelectorAll('textarea')[${n}]?.value`);
const loader = async (b, file) => b.setFiles((await b.inputs(`e => /zip/.test(e.accept)`))[0], [file]);
const backupLoader = async (b, file) => b.setFiles((await b.inputs(`e => e.accept === '.json'`))[0], [file]);
/** Presses the button first, as a person does; no window opens, since no person pressed it. */
const pressAndPick = async (b, button, load, file) => { await click(b, button); await load(b, file); await sleep(700); };
const images = async (b, n, files) => b.setFiles((await b.inputs(`e => /heic/.test(e.accept)`))[n], files);
const shown = (n) => `document.querySelectorAll('img[alt^="Uploaded"]').length === ${n}`;
const loadFresh = async (b) => {
  await b.open();
  await b.evaluate(`localStorage.clear()`);
  await b.open();
  await loader(b, PACKAGE);
  await b.waitFor(`document.querySelectorAll('textarea').length === 5`, 'the assignment');
  await stepTo(b, 2);
};
/**
 * The GradeLoop step screens (work order of 31 December 2026, T6): answers are typed on step 2,
 * the box and Download are on step 4. A no-op on a build without them.
 */
const stepTo = (b, n) => b.evaluate(`document.querySelector('[data-step-tab="${n}"]')?.click()`);
const DOWNLOAD = /^\s*Download( submission)?\s*$/;
const tick = (b) => b.evaluate(`(() => { const c = document.querySelector('input[type=checkbox]'); if (!c.checked) c.click(); })()`);
const LIST = `document.querySelector('[data-unfinished-answers]')`;
const newFile = async (seen, ms, course = 'TEST6', each = null) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (each) await each();
    const f = readdirSync(downloads).find(n => !seen.has(n) && n.startsWith(`${course}_`) && /\.(json|zip|bsz)$/.test(n));
    if (f) return f;
    await sleep(200);
  }
  return null;
};
const download = async (b, ms = 45000, course = 'TEST6') => {
  // Driven this way Chrome overwrites a file of the same name, and names repeat
  // within a minute, so earlier submissions are cleared out of the test's folder.
  for (const n of readdirSync(downloads)) if (/\.(zip|bsz)$/.test(n)) rmSync(join(downloads, n));
  const seen = new Set(readdirSync(downloads));
  await stepTo(b, 4);
  await tick(b);
  await sleep(200);
  await click(b, DOWNLOAD);
  // Most checks leave answers empty: "Download anyway" answers the list of them.
  return newFile(seen, ms, course, () => b.evaluate(`${LIST}?.querySelector('button:last-of-type').click()`));
};
const openArchive = (name) => JSZip.loadAsync(readFileSync(join(downloads, name))); // E239 bytes: the downloaded archive
/** The colour in a corner of a JPEG entry, where the plot has nothing drawn. */
const cornerOf = async (bytes) => {
  const img = await loadImage(bytes);
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  return [...c.getContext('2d').getImageData(5, 5, 1, 1).data.slice(0, 3)];
};

console.log(`\nGradeLoop in a real browser: ${APP_URL}\n`);
const b = await openBrowser(9470);
try {
  // =====================================================
  console.log('  the four faults');
  await loadFresh(b);
  await type(b, 0, 'typed before the photographs');
  await images(b, 0, [PHOTOS[0], PHOTOS[1]]);
  await b.until(shown(2), 30000);
  await images(b, 1, [PHOTOS[2]]);
  const three = await b.until(shown(3), 30000);
  await sleep(1800);
  const kept = await b.evaluate(`Object.values((${STATE}).submissionData ?? {}).reduce((n, a) => n + (a.imageAnswers?.length ?? 0), 0)`);
  const stored = await b.evaluate(`(localStorage.getItem('gradebridge_submission') ?? '').length`);
  check('fault 1: three photographs are added and all three are in the autosave', three && kept === 3,
    `on screen: ${three ? 3 : 'fewer'}, autosaved: ${kept}`);
  console.log(`          (${PHOTOS.map(p => (readFileSync(p).length / 1e6).toFixed(1)).join(', ')} MB picked; ${(stored / 1e6).toFixed(2)} million characters stored)`); // E239 bytes: only the size is used
  await b.open();
  check('fault 1: after a reload the answer and the photographs are still there',
    await b.until(shown(3), 5000) && await typed(b, 0) === 'typed before the photographs', String(await typed(b, 0)));

  await loadFresh(b);
  await images(b, 1, [CLEAR]);
  await b.until(shown(1));
  const plotFile = await download(b);
  let corner = null;
  if (plotFile) {
    const z = await openArchive(plotFile);
    const entry = Object.keys(z.files).find(n => /image_\d+\.jpg$/.test(n));
    corner = entry ? await cornerOf(await z.file(entry).async('nodebuffer')) : null;
  }
  check('fault 2: a plot with a clear background is handed in on white', !!corner && corner.every(v => v > 240), `file ${plotFile}, corner ${corner}`);

  await loadFresh(b);
  await images(b, 1, [BROKEN]);
  await sleep(2500);
  const alertText = await b.evaluate(`[...document.querySelectorAll('[role=alert]')].map(e => e.innerText).join(' | ')`);
  check('fault 3: an image that cannot be read is refused when it is added, by name', alertText.includes('broken.jpg') && await b.evaluate(shown(0)), alertText || 'nothing said');
  check('fault 3: and the download still finishes', await download(b, 15000) !== null, 'no file after 15 s');

  await loadFresh(b);
  await type(b, 0, 'an hour of work');
  await sleep(300);
  // A second copy: the browser ignores a file box given the very same file.
  await loader(b, PACKAGE_COPY);
  await sleep(1200);
  check('fault 4: loading the assignment again asks first, and the answer is still there',
    await typed(b, 0) === 'an hour of work' && await b.evaluate(`!!${PANEL}`), `answer now: ${JSON.stringify(await typed(b, 0))}`);

  if (!FAULTS_ONLY) {
    // =====================================================
    console.log('  the words');
    const waiting = await b.evaluate(`Promise.all([...document.querySelectorAll('script[src]')].map(s => fetch(s.src).then(r => r.text())))
      .then(all => ({ scripts: all.length, placeholders: all.join('').split('[WORDS').length - 1 }))`);
    check('RELEASE: no placeholder is left in the built app', waiting.scripts > 0 && waiting.placeholders === 0, JSON.stringify(waiting));
    // =====================================================
    console.log('  the largest assignment allowed');
    await b.open();
    await b.evaluate(`localStorage.clear()`);
    await b.open();
    await loader(b, LARGEST);
    await b.waitFor(`document.querySelectorAll('textarea').length === 5`, 'the largest assignment');
    await type(b, 0, 'typed first');
    await images(b, 0, TWELVE.slice(0, 5));
    await b.until(shown(5), 60000);
    await images(b, 1, TWELVE.slice(5, 8));
    const all = await b.until(shown(8), 60000);
    await sleep(2500);
    const count = await b.evaluate(`Object.values((${STATE}).submissionData ?? {}).reduce((n, a) => n + (a.imageAnswers?.length ?? 0), 0)`);
    const sizes = await b.evaluate(`({ stored: (localStorage.getItem('gradebridge_submission') ?? '').length,
      images: [...document.querySelectorAll('img[alt^="Uploaded"]')].map(i => i.src.length), failed: /Auto-save failed/.test(document.body.innerText) })`);
    console.log(`          (package ${(readFileSync(LARGEST).length / 1e6).toFixed(2)} MB; photographs ${TWELVE.slice(0, 8).map(p => (readFileSync(p).length / 1e6).toFixed(1)).join(', ')} MB, kept as ${(sizes.images.reduce((n, v) => n + v, 0) / 1e6).toFixed(2)} million characters; ${(sizes.stored / 1e6).toFixed(2)} million stored; autosave message: ${sizes.failed})`); // E239 bytes: only the sizes are used
    check('8 photographs and a 1 MB package are all in the autosave', all && count === 8, `on screen: ${all ? 8 : 'fewer'}, autosaved: ${count}`);
    await b.open();
    check('and survive a reload, with the typed answer', await b.until(shown(8), 8000) && await typed(b, 0) === 'typed first');
    const before = await b.evaluate(`[...document.querySelectorAll('img[alt^="Uploaded"]')].map(i => i.src).join()`);
    await images(b, 0, TWELVE.slice(8, 11));
    await images(b, 1, TWELVE.slice(11));
    await b.until(shown(12), 60000);
    await sleep(3000);
    await b.open();
    check('12 photographs survive a reload too', await b.until(shown(12), 8000));
    await b.evaluate(`[...document.querySelectorAll('button[title="Remove image"]')].slice(-1)[0].click()`);
    await sleep(2500);
    const KEYS = `new Promise(r => { const o = indexedDB.open('gradebridge_pages'); o.onsuccess = () => { const q = o.result.transaction('pages').objectStore('pages').getAllKeys(); q.onsuccess = () => { o.result.close(); r(q.result.length); }; }; })`;
    check('a removed photograph is deleted from the store, and only that one', await b.evaluate(KEYS) === 11, String(await b.evaluate(KEYS)));
    await b.open();
    await b.until(shown(11), 8000);
    const after = await b.evaluate(`[...document.querySelectorAll('img[alt^="Uploaded"]')].map(i => i.src).join()`);
    check('the photographs come back byte for byte and in their order', before.split(',data:').slice(0, 5).join() === after.split(',data:').slice(0, 5).join());
    await b.evaluate(`new Promise(r => { const o = indexedDB.open('gradebridge_pages'); o.onsuccess = () => { const t = o.result.transaction('pages', 'readwrite'); t.objectStore('pages').clear(); t.oncomplete = () => { o.result.close(); r(true); }; }; })`);
    await b.open();
    check('photographs the browser has lost are reported, and the typed answer is kept',
      await b.until(`/^11 of your images are no longer in this browser/.test((document.getElementById('load-refusal')?.innerText ?? '').trim())`, 8000) && await typed(b, 0) === 'typed first');
    // A browser without the larger store: small work is still saved, as before.
    const { identifier } = await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'indexedDB', { value: undefined });" });
    await loadFresh(b);
    await images(b, 1, [CLEAR]);
    await b.until(shown(1));
    await sleep(1800);
    await b.open();
    check('without the larger store, a small image is still saved', await b.until(shown(1), 5000));
    await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

    await loadFresh(b);
    await type(b, 0, 'an hour of work');
    await loader(b, PACKAGE_COPY);
    await b.waitFor(`!!${PANEL}`, 'the question');

    // =====================================================
    console.log('  the questions, answered both ways');
    // The panel listens for Escape from the moment it takes the focus.
    await b.until(`document.activeElement?.id === 'gradeloop-panel-heading'`, 5000);
    await b.shot('replace_question');
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(300);
    check('Escape keeps the answers', await b.evaluate(`!${PANEL}`) && await typed(b, 0) === 'an hour of work');
    const seen = new Set(readdirSync(downloads));
    await click(b, /^\s*Save [Bb]ackup\s*$/);
    const backup = join(downloads, await newFile(seen, 8000));
    check('a backup names the assignment by its fingerprint',
      JSON.parse(readFileSync(backup, 'utf8')).assignment_fingerprint === packageFile().assignment_fingerprint);
    // The very same file again: a student who kept their answers may change their mind.
    await loader(b, PACKAGE_COPY);
    await b.waitFor(`!!${PANEL}`, 'the question');
    await panelButton(b, 1);
    await sleep(500);
    check('the other choice loads the assignment afresh', await typed(b, 0) === '');
    await backupLoader(b, backup);
    check('its own backup, onto nothing, is restored without a question', await b.until(`document.querySelectorAll('textarea')[0]?.value === 'an hour of work'`, 5000));
    await loader(b, REPUBLISHED);
    await b.waitFor(`!!${PANEL}`, 'the question');
    await panelButton(b, 1);
    await sleep(500);
    await backupLoader(b, backup);
    await b.waitFor(`!!${PANEL}`, 'the question about the backup');
    check('a backup from the version before asks, and changes nothing yet', await typed(b, 0) === '');
    await b.shot('other_backup_question');
    await panelButton(b, 1);
    check('and is restored when the student says so', await b.until(`document.querySelectorAll('textarea')[0]?.value === 'an hour of work'`, 5000));

    // =====================================================
    console.log('  loading, answering, handing in');
    await loadFresh(b);
    await type(b, 0, 'kept');
    await loader(b, LATER);
    check('a package of a later kind is refused in the page, and the work stays',
      await b.until(`!!document.getElementById('load-refusal')`, 5000) && await typed(b, 0) === 'kept');
    await b.shot('refused_package');

    await loadFresh(b);
    // Math is typeset just after the text is first shown.
    await b.until(`document.querySelectorAll('#main-scroll .katex').length >= 2 && !/\\$V_T/.test(document.getElementById('main-scroll').innerText)`, 5000);
    const text = await b.evaluate(`document.getElementById('main-scroll').innerText`);
    check('the package\'s names are shown as they are', ['Problem 1: Common-emitter stage', '1(b)(ii)', '3(b)'].every(s => text.includes(s)) && !/PART [A-Z]\b/i.test(text));
    check('math is typeset in the instructions and in the reference', !/\$V_T/.test(text) && await b.evaluate(`document.querySelectorAll('#main-scroll .katex').length`) >= 2);
    check('the figure is drawn', await b.evaluate(`[...document.querySelectorAll('#main-scroll img')].some(i => /stands for a circuit/.test(i.alt) && i.naturalWidth > 0)`));
    await b.shot('assignment');

    await type(b, 3, 'x'.repeat(201));
    await sleep(200);
    check('an answer over its limit gives no file, and is named', await download(b, 2500) === null
      && await b.evaluate(`!!${PANEL} && ${PANEL}.innerText.includes('3(a): 201 / 200')`));
    await b.shot('answer_too_long');
    await panelButton(b, 0);
    check('the answer was not shortened', (await typed(b, 3)).length === 201);

    await type(b, 3, 'It saturates at $V_{CC}$.');
    await type(b, 0, '$A_v = -150$');
    // Picked and pressed at once: the file must hold the photographs, and what
    // was typed while they were being prepared must not be lost.
    await images(b, 0, [PHOTOS[0], PHOTOS[1]]);
    await type(b, 2, 'typed while the photographs were prepared');
    const early = await download(b, 6000);
    check('photographs picked a moment before Download are waited for, and the confirmation asked again', early === null && await b.evaluate(shown(2)));
    await b.evaluate(`document.querySelectorAll('[role=dialog] button').forEach((x, i, all) => { if (i === all.length - 1) x.click(); })`);
    await sleep(500);
    const name = await download(b);
    check('the file is a .bsz, named for the assignment and the moment', /^TEST6_Homework_1_submission_\d{8}-\d{4}\.bsz$/.test(name ?? ''), String(name));
    if (name) {
      const z = await openArchive(name);
      const stem = name.replace(/\.bsz$/, '');
      const p = JSON.parse(await z.file(`${stem}.json`).async('string'));
      check('format 1.0, with the package\'s fingerprint and unit ids', p.format === 'gradeloop-submission-1.0'
        && p.assignment_fingerprint === packageFile().assignment_fingerprint
        && Object.keys(p.submission_data).join() === 'q00,q01,q02,q03,q04,q05', JSON.stringify(p).slice(0, 300));
      check('both photographs and the text typed meanwhile are in it', p.submission_data.q02.images_submitted === 2
        && p.submission_data.q02.answer === 'typed while the photographs were prepared', JSON.stringify(p.submission_data.q02));
      check('each typed answer has its fingerprint in the file', (() => { const typed = Object.entries(p.submission_data).filter(([, d]) => d.answer !== null);
        return typed.length > 0 && JSON.stringify(Object.entries(p.files).filter(([k]) => k.endsWith('.answer'))) === JSON.stringify(typed.map(([u, d]) => [`${u}.answer`, createHash('sha256').update(d.answer, 'utf8').digest('hex')])); })(), JSON.stringify(p.files));
      check('the app finds its own file complete', await b.until(`document.body.innerText.includes('Your submission file is complete.')`, 5000));
      check('entries: payload, PDF, images from 1', Object.keys(z.files).join() === `${stem}.json,${stem}.pdf,q02_image_1.jpg,q02_image_2.jpg`, Object.keys(z.files).join());
      const img = await loadImage(await z.file('q02_image_1.jpg').async('nodebuffer'));
      check('a photograph is handed in at 1920 pixels', img.width === 1920 && img.height === 1440, `${img.width} by ${img.height}`);
      check('the PDF is a PDF', (await z.file(`${stem}.pdf`).async('nodebuffer')).subarray(0, 5).toString() === '%PDF-');
    }
    await sleep(500);
    await b.shot('after_download');

    // =====================================================
    console.log('  answers empty or short when Download is pressed');
    await b.evaluate(`localStorage.clear()`);
    await b.open();
    await loader(b, WALK);
    await b.waitFor(`document.querySelectorAll('textarea').length === 4`, 'the walk\'s homework');
    await type(b, 0, 'Invented answer.');
    await type(b, 1, 'three words only');
    await type(b, 2, 'Invented answer.');
    await tick(b);
    await sleep(300);
    const press = async () => { await stepTo(b, 4); await click(b, DOWNLOAD); };
    const files = () => readdirSync(downloads).filter(n => /\.bsz$/.test(n));
    for (const n of files()) rmSync(join(downloads, n));
    await press();
    await b.until(`!!${LIST}`, 5000);
    check('the list names the short answer and the empty one, and nothing else',
      await b.evaluate(`JSON.stringify([...(${LIST}?.querySelectorAll('li') ?? [])].map(e => e.innerText))`) === JSON.stringify(['1(b) has 3 of 50 words.', '1(d) is empty.']));
    check('"Go back and finish" is red, "Download anyway" is plain, and the list has the focus', await b.evaluate(`(() => { const [x, y] = ${LIST}.querySelectorAll('button'); const rgb = (e) => getComputedStyle(e).backgroundColor;
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const px = (e) => { c.fillStyle = rgb(e); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
      const [r, g] = px(x), white = px(y); return x.innerText.trim() === 'Go back and finish' && y.innerText.trim() === 'Download anyway' && r > 180 && g < 80 && white.slice(0, 3).every(v => v === 255) && document.activeElement.id === 'unfinished-answers'; })()`));
    await b.shot('unfinished_list');
    await sleep(1500);
    check('nothing is saved while it is up', files().length === 0);
    await b.evaluate(`${LIST}.querySelector('button').click()`);
    await sleep(1500);
    check('"Go back and finish": no file, and every answer is still there', files().length === 0 && !await b.evaluate(`!!${LIST}`) && await typed(b, 1) === 'three words only');
    await press();
    await b.until(`!!${LIST}`, 5000);
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(1000);
    check('Escape goes back too, and downloads nothing', files().length === 0 && !await b.evaluate(`!!${LIST}`));
    await click(b, /^\s*Preview\s*$/);
    await sleep(300);
    await press();
    await b.until(`!!${LIST}`, 5000);
    await b.evaluate(`${LIST}.querySelector('button').click()`);
    check('from the preview it goes back to where answers are typed', await b.until(`[...document.querySelectorAll('textarea')].some(t => t.offsetParent)`, 3000));
    await press();
    await b.until(`!!${LIST}`, 5000);
    await b.evaluate(`${LIST}.querySelector('button:last-of-type').click()`);
    const anyway = await newFile(new Set(readdirSync(downloads)), 45000);
    check('"Download anyway" saves the .bsz', /\.bsz$/.test(anyway ?? ''), String(anyway));
    if (anyway) {
      const p = JSON.parse(await (await openArchive(anyway)).file(anyway.replace(/\.bsz$/, '.json')).async('string'));
      check('with the short answer as typed and the empty one as null', p.submission_data.q01.answer === 'three words only' && p.submission_data.q03.answer === null, JSON.stringify(p.submission_data));
    }
    await type(b, 1, 'word '.repeat(50));
    await type(b, 3, 'Invented answer.');
    await sleep(200);
    await tick(b);
    for (const n of files()) rmSync(join(downloads, n));
    await sleep(300);
    await press();
    check('with every answer finished no list is shown and the file is saved', await newFile(new Set(readdirSync(downloads)), 45000) !== null && !await b.evaluate(`!!${LIST}`));

    // =====================================================
    console.log('  the sidebar');
    await stepTo(b, 2);
    const side = (await b.evaluate(`document.querySelector('h1').closest('.bg-slate-900').innerText`)).replace(/\s+/g, ' ');
    check('counts are singular for one: "1 problem"', /\b1 problem\b(?!s)/.test(side) && /\b10 pts\b/.test(side) && await b.evaluate(`document.getElementById('main-scroll').innerText.includes('(1 pt)')`), side);
    check('"Open another assignment file" is a full-size button; Save Backup is on the page once', await b.evaluate(`(() => { const all = [...document.querySelectorAll('button')].filter(e => e.offsetParent); const c = all.find(e => /^\\s*Open another assignment file\\s*$/.test(e.innerText)).getBoundingClientRect();
      return c.height >= 44 && c.width > 150 && all.filter(e => /Save [Bb]ackup/.test(e.innerText)).length === 1; })()`));
    check('the preview and the PDF say "(1 point)" and "(3 points)"', await b.evaluate(`(() => { const t = document.getElementById('pdf-content').textContent; return t.includes('(1 point)') && t.includes('(3 points)') && !t.includes('(1 points)'); })()`));
    check('Clear All Data is the last control of the sidebar', await b.evaluate(`/Clear All Data/.test([...document.querySelector('h1').closest('.bg-slate-900').querySelectorAll('button')].filter(e => e.offsetParent).at(-1).innerText)`));
    await b.shot('sidebar_after');

    // =====================================================
    console.log('  an app\'s built-in browser');
    const NOTICE = `[...document.querySelectorAll('#main-scroll [role=status]')].find(e => /built-in browser/.test(e.innerText))`;
    await loadFresh(b);
    check('in Chrome itself there is no warning', !await b.evaluate(`!!${NOTICE}`));
    await b.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 300.0.0.0' });
    await loadFresh(b);
    check('in Instagram the warning stands above the first question, once, with the words given', await b.evaluate(`(() => { const n = ${NOTICE}; const first = document.querySelector('#main-scroll textarea');
      return !!n && /Check that every photo you add appears in your answer\\./.test(n.innerText) && !!(n.compareDocumentPosition(first) & 4)
        && (document.getElementById('main-scroll').innerText.match(/built-in browser/g) || []).length === 1; })()`));
    await b.shot('built_in_browser');
    await b.evaluate(`${NOTICE}?.querySelector('[aria-label=Dismiss]').click()`);
    await sleep(300);
    check('it goes when dismissed, and the answers are still there', !await b.evaluate(`!!${NOTICE}`) && await b.evaluate(`document.querySelectorAll('textarea').length === 5`));
    await b.send('Emulation.setUserAgentOverride', { userAgent: '' });

    // =====================================================
    console.log('  the same file, chosen again');
    // Side panel words of 1 Jan 2027, 09:20 (E107): "Open assignment file" and "Open backup".
    const UPLOAD = /^\s*Open assignment file\s*$/, CHANGE = /^\s*Open another assignment file\s*$/, LOAD_WORK = /^\s*Open backup\s*$/, CLEAR_ALL = /Clear All Data/;
    const fields = (n) => `document.querySelectorAll('textarea').length === ${n}`;
    const afresh = async () => { await b.open(); await b.evaluate(`localStorage.clear()`); await b.open(); };
    await afresh();
    await pressAndPick(b, UPLOAD, loader, PACKAGE);
    await b.waitFor(fields(5), 'the assignment');
    await type(b, 0, 'an hour of work');
    await sleep(300);
    await pressAndPick(b, CHANGE, loader, PACKAGE);
    check('with answers on the page: it asks first, and the answers are still there', await b.evaluate(`!!${PANEL}`) && await typed(b, 0) === 'an hour of work');
    if (await b.evaluate(`!!${PANEL}`)) await panelButton(b, 0);
    await sleep(300);
    await click(b, CLEAR_ALL);
    await b.until(fields(0), 5000);
    await pressAndPick(b, UPLOAD, loader, PACKAGE);
    check('after Clear All Data: it opens, with nothing in it', await b.evaluate(fields(5)) && await typed(b, 0) === '');
    await afresh();
    // Opened before its assignment, a backup shows nothing; the student opens the assignment, then the backup again.
    await pressAndPick(b, LOAD_WORK, backupLoader, backup);
    await pressAndPick(b, UPLOAD, loader, PACKAGE);
    if (await b.evaluate(`!!${PANEL}`)) await panelButton(b, 1);
    await b.waitFor(fields(5), 'the assignment');
    const atFirst = await typed(b, 0);
    await pressAndPick(b, LOAD_WORK, backupLoader, backup);
    check('a backup opened too early: chosen again after the assignment, it is restored', atFirst === '' && await typed(b, 0) === 'an hour of work', JSON.stringify([atFirst, await typed(b, 0)]));
    await afresh();
    await pressAndPick(b, UPLOAD, loader, OLDER);
    await b.waitFor(fields(1), 'the older kind');
    await type(b, 0, 'an hour of work');
    await sleep(300);
    await pressAndPick(b, CHANGE, loader, OLDER);
    check('an assignment of the older kind loads without asking, so there its answers stay', await typed(b, 0) === 'an hour of work', String(await typed(b, 0)));

    // =====================================================
    console.log('  the start screen and the demo');
    await b.open();
    await b.evaluate(`localStorage.clear()`);
    await b.open();
    const start = (await b.evaluate(`document.getElementById('main-scroll').innerText`)).replace(/\s+/g, ' ');
    check('the start screen has the three steps given (1 Jan 09:20), and names no zip', start.includes('Open the assignment file.')
      && start.includes('Answer the questions.') && start.includes('Download, and hand in the file where your instructor asked.')
      && !start.includes('Download submission') && !/\bzip\b/i.test(start) && !start.includes('.bsz'), start);
    await b.shot('start_screen');
    check('the line under the demo button is the one given', start.includes('Try a sample homework with typed answers, math and photos.'));
    await loader(b, NOT_ONE);
    await sleep(800);
    check('a file that is not an assignment gets the line given', b.dialogs.some(d => d.includes('This file is not an assignment. Open the assignment file your instructor gave you.')), b.dialogs.slice(-1).join());
    await click(b, /Try a demo/);
    check('the demo opens, titled "(demo)"', await b.until(`document.body.innerText.includes('Homework 1 (demo)') && document.querySelectorAll('textarea').length === 2`, 5000));
    await type(b, 0, 'Invented: $V = IR$');
    await type(b, 1, 'Invented.');
    await images(b, 0, [PHOTOS[0]]);
    await b.until(shown(1), 30000);
    await b.shot('demo');
    const demoFile = await download(b, 45000, 'DEMO');
    check('the demo\'s download is a .bsz', /\.bsz$/.test(demoFile ?? ''), String(demoFile));
    if (demoFile) {
      const z = await openArchive(demoFile);
      const p = JSON.parse(await z.file(demoFile.replace(/\.bsz$/, '.json')).async('string'));
      check('in format 1.0, with its answers and its photograph', p.format === 'gradeloop-submission-1.0'
        && p.submission_data.q00.answer === 'Invented: $V = IR$' && !!z.file('q01_image_1.jpg'), JSON.stringify(p).slice(0, 300));
    }

    // =====================================================
    console.log('  at phone width');
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await loadFresh(b);
    check('no sideways scrolling', await b.evaluate(`document.scrollingElement.scrollWidth <= innerWidth`), String(await b.evaluate(`document.scrollingElement.scrollWidth`)));
    await type(b, 0, 'x');
    await loader(b, PACKAGE_COPY);
    await b.waitFor(`!!${PANEL}`, 'the question');
    check('the question and both choices fit the screen', await b.evaluate(`[...${PANEL}.querySelectorAll('h2, button')].every(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })`));
    await b.shot('phone_question');
    await panelButton(b, 1);
    await sleep(400);
    await stepTo(b, 4);
    await tick(b);
    await sleep(200);
    await click(b, DOWNLOAD);
    await b.until(`!!${LIST}`, 5000);
    check('the list of six answers and both choices fit a phone', await b.evaluate(`${LIST}.querySelectorAll('li').length === 6 && [...${LIST}.querySelectorAll('li, button')].every(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })`));
    await b.shot('phone_unfinished_list');
    check('no confirm dialog was used, but for Clear All Data and a backup with no assignment', !b.dialogs.some(d => d.startsWith('confirm') && !/clear all work|Really delete everything|haven't loaded an assignment/.test(d)), b.dialogs.join(' | '));
  }
} catch (err) {
  check('the run finished', false, err.stack);
} finally {
  await b.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed${existsSync(work) ? ' (temporary folder left behind)' : ''}\n`);
process.exit(failed ? 1 : 0);
