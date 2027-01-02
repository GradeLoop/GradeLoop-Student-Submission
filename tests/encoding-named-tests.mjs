// =====================================================
// Every text read, text write and child process names its encoding (E239)
// =====================================================
// Register entry E239 (coordinator order inbox/APP/2027-01-01_1324): every
// text `open()` and every `subprocess` call with `text=True` passes
// `encoding="utf-8"`, with `errors="replace"` for another program's output.
// A call that leaves the encoding to the machine reads and writes differently
// on a Windows laptop (cp1252) than on GitHub's runner (UTF-8), and the
// difference shows only on a name with an accent.
//
// This file scans every tracked source file (`git ls-files`) and fails on any
// call that does not name its encoding:
//
// PYTHON, the ruling as written:
//   * `open(...)` and `io.open(...)` / `codecs.open(...)`: a text mode (no `b`
//     in the mode) must pass `encoding=`.
//   * `.read_text(...)`, `.write_text(...)`: must pass `encoding=`.
//   * `subprocess.*(...)` with `text=True` or `universal_newlines=True`, or
//     with `encoding=`: must pass both `encoding=` and `errors=`.
//
// NODE, the same intent:
//   * `readFileSync`, `readFile`, `createReadStream`: name 'utf8' (or pass an
//     options object with `encoding:`).
//   * `writeFileSync`, `writeFile`, `appendFileSync`, `appendFile`,
//     `createWriteStream`: the same.
//   * `execSync`, `execFileSync`, `spawnSync`, `exec`, `execFile`: pass
//     `encoding: 'utf8'`, unless the options send every stream to 'inherit' or
//     'ignore' (no output comes back to be decoded).
//   * `spawn`: every stream 'inherit' or 'ignore', or the caller decodes the
//     pipes with `setEncoding('utf8')`.
//
// A call that moves BYTES (a JPEG, a PDF, a zip, a process whose output is
// bytes) has nothing to decode and names no encoding. It says so with the
// comment `E239 bytes` on its own line or the line above, so a reader and this
// check can both tell a byte call from a forgotten text call. There is no other
// way past the check, and no list of exempt files.
//
// The check proves itself first: a set of planted calls, good and bad, must be
// judged as written, or the run fails before it looks at the repository.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MARK = /\bE239 bytes\b/;

// ---------- masking: comments and string contents become spaces ----------
// Calls are looked for in the masked text, so a name in a comment or a string
// is not a call; arguments are read from the original text at the same offsets.

const blank = (s) => s.replace(/[^\n]/g, ' ');

function maskJs(src) {
  const out = src.split('');
  const n = src.length;
  let i = 0;
  let prev = ''; // last significant code character, to tell a regex from a division
  const stack = []; // template-literal brace depths
  const wipe = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  const regexCanStart = () => prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || /\b(return|typeof|case|of|in)$/.test(src.slice(Math.max(0, i - 7), i).trimEnd());
  const scanTemplate = () => { // at a backtick or just after a closing `}` of ${...}
    let j = i;
    while (j < n) {
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === '`') { wipe(i, j); i = j + 1; prev = '`'; return; }
      if (src[j] === '$' && src[j + 1] === '{') { wipe(i, j); i = j + 2; stack.push(0); prev = '{'; return; }
      j++;
    }
    wipe(i, n); i = n;
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; wipe(i, end); i = end; continue; }
    if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; wipe(i, end); i = end; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      wipe(i + 1, j); i = j + 1; prev = c; continue;
    }
    if (c === '`') { i += 1; scanTemplate(); continue; }
    if (c === '/' && regexCanStart()) {
      let j = i + 1; let cls = false;
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false;
        else if (src[j] === '/' && !cls) break;
        j++;
      }
      wipe(i + 1, j); i = j + 1; prev = '/'; continue;
    }
    if (stack.length) {
      if (c === '{') stack[stack.length - 1]++;
      else if (c === '}') {
        if (stack[stack.length - 1] === 0) { stack.pop(); i += 1; scanTemplate(); continue; }
        stack[stack.length - 1]--;
      }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return out.join('');
}

function maskPy(src) {
  const out = src.split('');
  const n = src.length;
  let i = 0;
  const wipe = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  while (i < n) {
    const c = src[i];
    if (c === '#') { const e = src.indexOf('\n', i); const end = e < 0 ? n : e; wipe(i, end); i = end; continue; }
    if (c === "'" || c === '"') {
      const triple = src.startsWith(c.repeat(3), i);
      const q = triple ? c.repeat(3) : c;
      let j = i + q.length;
      while (j < n && !src.startsWith(q, j) && (triple || src[j] !== '\n')) j += src[j] === '\\' ? 2 : 1;
      wipe(i + q.length, j); i = j + q.length; continue;
    }
    i++;
  }
  return out.join('');
}

// ---------- arguments ----------

/** From the `(` at `open`, the offset just past the matching `)`, on masked text. */
function closeParen(masked, open) {
  let depth = 0;
  for (let k = open; k < masked.length; k++) {
    const c = masked[k];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return k + 1; }
  }
  return masked.length;
}

/** Top-level arguments of the call whose `(` is at `open`: [{ masked, text }]. */
function args(masked, src, open, close) {
  const list = [];
  let depth = 0;
  let start = open + 1;
  for (let k = open + 1; k < close - 1; k++) {
    const c = masked[k];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { list.push({ masked: masked.slice(start, k), text: src.slice(start, k) }); start = k + 1; }
  }
  const last = { masked: masked.slice(start, close - 1), text: src.slice(start, close - 1) };
  if (last.text.trim()) list.push(last);
  return list;
}

const lineOf = (src, at) => src.slice(0, at).split('\n').length;

/** True when the comment `E239 bytes` sits on a line of the call or the line above it. */
function marked(src, at, close) {
  const lines = src.split('\n');
  const first = lineOf(src, at);
  const last = lineOf(src, close);
  for (let l = first - 1; l <= last; l++) if (l >= 1 && MARK.test(lines[l - 1])) return true;
  return false;
}

// ---------- the rules ----------

const NODE_IO = {
  readFileSync: 1, readFile: 1, createReadStream: 1,
  writeFileSync: 2, writeFile: 2, appendFileSync: 2, appendFile: 2, createWriteStream: 1,
};
const NODE_PROC = { execSync: 1, execFileSync: 2, spawnSync: 2, exec: 1, execFile: 2, spawn: 2 };
const NAMES_UTF8 = /^\s*(['"`])utf-?8\1\s*$/i;
const HAS_ENCODING_KEY = /\bencoding\s*:\s*(['"`])utf-?8\1/i;
const NO_OUTPUT = /\bstdio\s*:\s*(['"`])(inherit|ignore)\1/;
const STDIO_ARRAY = /\bstdio\s*:\s*\[([^\]]*)\]/;

function nodeEncodingNamed(a) {
  if (!a) return false;
  return NAMES_UTF8.test(a.text) || HAS_ENCODING_KEY.test(a.text);
}

function noOutput(optsText) {
  if (NO_OUTPUT.test(optsText)) return true;
  const m = optsText.match(STDIO_ARRAY);
  if (!m) return false;
  return m[1].split(',').map((s) => s.trim().replace(/['"`]/g, '')).every((s) => s === 'inherit' || s === 'ignore' || s === '');
}

export function scanJs(src) {
  const masked = maskJs(src);
  const found = [];
  const re = /(?<![\w$])(?:(\w+)\s*\.\s*)?(readFileSync|readFile|createReadStream|writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|execSync|execFileSync|spawnSync|execFile|exec|spawn)\s*\(/g;
  let m;
  while ((m = re.exec(masked))) {
    const [whole, obj, name] = m;
    const at = m.index;
    const before = masked.slice(Math.max(0, at - 20), at);
    if (/\bfunction\s*\*?\s*$/.test(before)) continue; // a definition, not a call
    if (/[.]\s*$/.test(before)) continue; // a method on something else, e.g. `x.y.exec(`
    // `re.exec(`, `cursor.exec(` and the like are not child_process calls.
    if (obj && (name === 'exec' || name === 'spawn' || name === 'execFile') && !/^(child_process|cp|childProcess)$/.test(obj)) continue;
    const open = at + whole.length - 1;
    const close = closeParen(masked, open);
    if (/^\s*\{/.test(masked.slice(close))) continue; // a method definition `readFile(p) {`
    const a = args(masked, src, open, close);
    let ok;
    if (name in NODE_IO) {
      ok = nodeEncodingNamed(a[NODE_IO[name]]);
    } else {
      const optsIdx = NODE_PROC[name];
      // execFileSync(file, opts) and spawnSync(cmd, opts) also exist without an argv array.
      const opts = a.slice(optsIdx - 1).map((x) => x.text).join(',');
      if (name === 'spawn') {
        ok = noOutput(opts) || /\.setEncoding\(\s*(['"`])utf-?8\1\s*\)/i.test(src.slice(close, close + 1500));
      } else {
        ok = HAS_ENCODING_KEY.test(opts) || noOutput(opts);
      }
    }
    if (!ok && !marked(src, at, close)) found.push({ line: lineOf(src, at), call: src.slice(at, Math.min(close, at + 90)).replace(/\s+/g, ' ') });
  }
  return found;
}

export function scanPy(src) {
  const masked = maskPy(src);
  const found = [];
  const re = /(?<![\w])((?:\w+\s*\.\s*)*)(open|read_text|write_text|run|call|check_call|check_output|Popen|getoutput|getstatusoutput)\s*\(/g;
  let m;
  while ((m = re.exec(masked))) {
    const [whole, chain, name] = m;
    const at = m.index;
    if (/\bdef\s+$/.test(masked.slice(Math.max(0, at - 8), at))) continue;
    const obj = chain.replace(/\s/g, '');
    const open = at + whole.length - 1;
    const close = closeParen(masked, open);
    const a = args(masked, src, open, close);
    const kw = (k) => a.some((x) => new RegExp(`^\\s*${k}\\s*=`).test(x.text));
    const kwVal = (k) => { const x = a.find((y) => new RegExp(`^\\s*${k}\\s*=`).test(y.text)); return x ? x.text.split('=').slice(1).join('=').trim() : null; };
    let ok = true;
    const method = obj !== '' ? !/^(io|codecs|builtins)\.$/.test(obj) : /\.\s*$/.test(masked.slice(Math.max(0, at - 3), at));
    if (name === 'open') {
      // open(file, mode) as a function; x.open(mode) or x.open(name, mode) as a method.
      const positional = a.filter((x) => !/^\s*\w+\s*=/.test(x.text));
      const modeArg = kwVal('mode') ?? (method ? positional.find((x) => /^\s*[rRbBuUfF]?(['"])[rwxabt+]*\1\s*$/.test(x.text))?.text : positional[1]?.text) ?? null;
      const mode = modeArg === null ? 'r' : modeArg.trim();
      if (!method) ok = /b/.test(mode.replace(/^[rRuUfF]*(?=['"])/, '')) || kw('encoding');
      // A method with no mode: Path.open() is text, zipfile's z.open(name) is bytes; only a
      // mode written out can tell them apart, so a method is judged on its written mode.
      else ok = modeArg === null || /b/.test(mode.replace(/^[rRuUfF]*(?=['"])/, '')) || kw('encoding');
    } else if (name === 'read_text' || name === 'write_text') {
      ok = kw('encoding');
    } else if (obj === 'subprocess.' || (obj === '' && !method)) {
      if (obj === 'subprocess.' || new RegExp(`\\bfrom\\s+subprocess\\s+import\\b[^\\n]*\\b${name}\\b`).test(masked)) {
        if (name === 'getoutput' || name === 'getstatusoutput') ok = false; // always text, never names it
        else {
          const text = /^\s*True\s*$/.test(kwVal('text') ?? '') || /^\s*True\s*$/.test(kwVal('universal_newlines') ?? '') || kw('encoding');
          ok = !text || (kw('encoding') && kw('errors'));
        }
      }
    }
    if (!ok && !marked(src, at, close)) found.push({ line: lineOf(src, at), call: src.slice(at, Math.min(close, at + 90)).replace(/\s+/g, ' ') });
  }
  return found;
}

// ---------- the check proves itself on planted calls ----------

let fails = 0;
const check = (name, cond, detail = '') => {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name);
  if (!cond) { fails++; if (detail) console.log('          ' + detail); }
};

console.log('\nE239: every text read, text write and child process names its encoding\n');
console.log('The check on planted calls:');

const JS_BAD = [
  "const s = readFileSync(p);",
  "const s = fs.readFileSync(join(a, 'b.json')).toString();",
  "writeFileSync(out, JSON.stringify(x));",
  "await writeFile(out, text);",
  "appendFileSync(log, line);",
  "const v = execSync('git rev-parse HEAD').toString();",
  "const v = execFileSync('git', ['ls-files'], { cwd: REPO });",
  "const r = spawnSync('python3', [f], { stdio: 'pipe' });",
  "const c = spawn(cmd, [x], { stdio: ['ignore', 'pipe', 'pipe'] });\nc.stdout.on('data', (b) => b.toString());",
  "const s = readFileSync(p, { flag: 'r' });",
  "const t = `${readFileSync(p)}`;",
];
const JS_GOOD = [
  "const s = readFileSync(p, 'utf8');",
  "const s = fs.readFileSync(p, 'utf-8');",
  "const s = readFileSync(p, { encoding: 'utf8' });",
  "writeFileSync(out, JSON.stringify(x), 'utf8');",
  "const v = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8' });",
  "execSync('npm run build', { stdio: 'inherit' });",
  "spawnSync('node', [f], { stdio: ['ignore', 'inherit', 'inherit'] });",
  "const c = spawn(cmd, [x], { stdio: 'ignore' });",
  "const c = spawn(cmd, [x], { stdio: ['ignore', 'pipe', 'pipe'] });\nc.stdout.setEncoding('utf8');",
  "const jpeg = readFileSync(p); // E239 bytes: a JPEG",
  "// E239 bytes: the zip\nwriteFileSync(out, buf);",
  "const m = /a(b)/.exec(s);",
  "// readFileSync(p) in a comment is not a call",
  "const s = 'readFileSync(p) in a string';",
  "import { readFileSync, writeFileSync } from 'node:fs';",
  "const w = /['\"]/.test(s); const s2 = readFileSync(p, 'utf8');",
];
for (const s of JS_BAD) check(`node, flagged:     ${s.split('\n')[0]}`, scanJs(s).length === 1, JSON.stringify(scanJs(s)));
for (const s of JS_GOOD) check(`node, not flagged: ${s.split('\n')[0]}`, scanJs(s).length === 0, JSON.stringify(scanJs(s)));

const PY_BAD = [
  "data = open(p).read()",
  "with open(p, 'w') as f: f.write(s)",
  "with open(p, mode='r') as f: pass",
  "s = Path(p).read_text()",
  "Path(p).write_text(s)",
  "out = subprocess.run(['git', 'log'], capture_output=True, text=True).stdout",
  "out = subprocess.check_output(['git', 'log'], text=True, encoding='utf-8')",
  "out = subprocess.check_output(['git', 'log'], universal_newlines=True)",
  "out = subprocess.getoutput('git log')",
];
const PY_GOOD = [
  "data = open(p, encoding='utf-8').read()",
  "with open(p, 'w', encoding='utf-8') as f: f.write(s)",
  "with open(p, 'rb') as f: b = f.read()",
  "s = Path(p).read_text(encoding='utf-8')",
  "out = subprocess.run(['git', 'log'], capture_output=True, text=True, encoding='utf-8', errors='replace').stdout",
  "raw = subprocess.check_output(['git', 'log'])",
  "raw = z.read(name)",
  "# open(p) in a comment",
  "s = 'open(p) in a string'",
  "def open(self, p):\n    pass",
];
for (const s of PY_BAD) check(`python, flagged:     ${s}`, scanPy(s).length === 1, JSON.stringify(scanPy(s)));
for (const s of PY_GOOD) check(`python, not flagged: ${s.split('\n')[0]}`, scanPy(s).length === 0, JSON.stringify(scanPy(s)));

if (fails) {
  console.log(`\n${fails} planted call(s) judged wrongly: the check itself is broken, so the repository is not judged.`);
  process.exit(1);
}

// ---------- the repository ----------

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 })
  .split('\0').filter(Boolean);
const JS = /\.(mjs|cjs|js|jsx|ts|tsx|mts|cts)$/;
const PY = /\.py$/;
const files = tracked.filter((f) => JS.test(f) || PY.test(f));
console.log(`\nThe repository: ${files.length} tracked source files (${files.filter((f) => PY.test(f)).length} Python).`);

const offenders = [];
for (const f of files) {
  const src = readFileSync(resolve(REPO, f), 'utf8');
  const hits = PY.test(f) ? scanPy(src) : scanJs(src);
  for (const h of hits) offenders.push(`${f}:${h.line}  ${h.call}`);
}
check('every text read, text write and child process in a tracked file names its encoding', offenders.length === 0,
  offenders.length ? `${offenders.length} call(s) without a named encoding:\n          ` + offenders.join('\n          ') : '');

console.log(fails ? `\n${fails} check(s) FAILED\n` : '\nAll checks passed.\n');
process.exit(fails ? 1 : 0);
