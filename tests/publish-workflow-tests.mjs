// =====================================================
// The test-site workflow can reach the test site and nothing else
// =====================================================
//   node tests/publish-workflow-tests.mjs
//
// Coordinator order 1 January 2027, 09:45, rows 1 and 2: the test address is published by GitHub
// (`.github/workflows/publish-test-site.yml`), and "the workflow has no path to the student site;
// a test shows it". Order 1505 (R6): the workflow publishes from the branch over HTTPS, and no SSH
// address or other address-like string is in the repository.
//
// This reads the workflow file as text (no YAML library is a dependency) and fails if it has any
// trigger but a push to the app branch, a publish job that does not wait for the checks job, any
// repository but the test one or any route but HTTPS, any secret but TEST_SITE_TOKEN, any write by
// its own token, any mention of `main`, or an address. Then it breaks a copy of the file on purpose,
// one way at a time, and fails if the checks do not catch each break.
// It also fails if any other workflow names the test repository or publishes a site.
// =====================================================

import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIR = join(REPO, '.github', 'workflows');
const FILE = 'publish-test-site.yml';
const TEST_REPO = 'bridgesuite/GradeBridge-Student-Submission-Test';
const TEST_URL = `https://github.com/${TEST_REPO}.git`;
const BRANCH = 'app/gbgen2-handwritten';
// Any address-like string: text, an at sign, a dotted domain. The at sign is written as \x40 so
// this file holds no such string itself.
const ADDRESS = /[A-Za-z0-9._%+-]+\x40[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const AT = String.fromCharCode(64);

// The steps of tests.yml that do the work, in order; the checks job must run the same.
const runLines = t => t.split('\n').filter(l => /^\s*-?\s*run: /.test(l)).map(l => l.replace(/^\s*-?\s*run: /, '').trim());
const testsYml = readFileSync(join(DIR, 'tests.yml'), 'utf8').replace(/\r\n/g, '\n')
  .split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
const TESTS_RUNS = runLines(testsYml);

/** Every check on the text of the workflow file, as [name, ok, detail]. */
const analyse = raw => {
  const out = [];
  const check = (name, ok, detail = '') => out.push([name, !!ok, detail]);
  raw = raw.replace(/\r\n/g, '\n');
  // Code only: whole-line comments and trailing " # ..." comments removed.
  const code = raw.split('\n').filter(l => !/^\s*#/.test(l)).map(l => l.replace(/\s+#\s.*$/, '')).join('\n');

  // ---------- the trigger ----------
  const onBlock = (code.match(/^on:\n((?:[ ]+.*\n)+)/m) ?? [])[1] ?? '';
  const onKeys = onBlock.split('\n').filter(l => /^ {2}\S/.test(l)).map(l => l.trim());
  check('the only trigger is push', JSON.stringify(onKeys) === JSON.stringify(['push:']), JSON.stringify(onKeys));
  check('of the app branch only', /^ {4}branches: \[app\/gbgen2-handwritten\]$/m.test(onBlock)
    && onBlock.trim().split('\n').length === 2, onBlock);
  check('no other trigger anywhere in the file (pull_request, workflow_run, schedule, workflow_dispatch, ...)',
    !/^\s*(pull_request|pull_request_target|schedule|workflow_dispatch|repository_dispatch|workflow_call|workflow_run|tags|branches-ignore|paths-ignore|release)\s*:/m.test(code)
      && (code.match(/^\s*branches\s*:/gm) ?? []).length === 1);

  // ---------- the two jobs ----------
  const jobsBlock = (code.match(/^jobs:\n([\s\S]*)$/m) ?? [])[1] ?? '';
  const jobNames = [...jobsBlock.matchAll(/^ {2}([\w-]+):\s*$/gm)].map(m => m[1]);
  check('two jobs, checks then publish', JSON.stringify(jobNames) === JSON.stringify(['checks', 'publish']), JSON.stringify(jobNames));
  const job = n => (jobsBlock.match(new RegExp(`^ {2}${n}:\\n((?: {4}.*\\n|\\s*\\n)+)`, 'm')) ?? [])[1] ?? '';
  const checks = job('checks'), publish = job('publish');
  check('the checks job runs the same steps as tests.yml, in the same order',
    TESTS_RUNS.length > 0 && JSON.stringify(runLines(checks)) === JSON.stringify(TESTS_RUNS),
    `${JSON.stringify(runLines(checks))} vs ${JSON.stringify(TESTS_RUNS)}`);
  check('the checks job has no condition and writes nothing', !/^\s*(if|needs):/m.test(checks) && !/secrets\./.test(checks) && !/\bpush\b/.test(checks));
  const needs = [...publish.matchAll(/^ {4}needs: (.*)$/gm)].map(m => m[1].trim());
  check('the publish job runs only after the checks job', JSON.stringify(needs) === JSON.stringify(['checks']), JSON.stringify(needs));
  const cond = (publish.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m) ?? [])[1] ?? '';
  check('the publish job runs only for a push to the app branch', [
    "github.event_name == 'push'",
    `github.ref == 'refs/heads/${BRANCH}'`,
  ].every(c => cond.includes(c)) && (cond.match(/&&/g) ?? []).length === 1 && !/\|\||always\(\)|!|failure\(\)|cancelled\(\)/.test(cond)
    && (code.match(/^\s*if:/gm) ?? []).length === 1, cond);
  check('it checks out the exact pushed commit, with no credential kept',
    /ref: \$\{\{ github\.sha \}\}/.test(publish) && (code.match(/persist-credentials: false/g) ?? []).length === 2);

  // ---------- what it can reach ----------
  const urls = [...code.matchAll(/(?:https?|ssh|git):\/\/\S+|\S+:\/\/\S+/g)].map(m => m[0].replace(/["']+$/, ''));
  check(`one address, ${TEST_URL}`, urls.length > 0 && urls.every(u => u === TEST_URL), JSON.stringify(urls));
  const ghRefs = [...code.matchAll(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?(?=[\s"']|$)/gm)].map(m => m[1]);
  check(`it names one repository, ${TEST_REPO}`, ghRefs.length > 0 && ghRefs.every(r => r === TEST_REPO), JSON.stringify(ghRefs));
  const slugs = [...code.matchAll(/\b([A-Za-z0-9-]+\/[A-Za-z0-9._-]*Student-Submission[A-Za-z0-9._-]*)/g)].map(m => m[1].replace(/\.git$/, ''));
  check('no other repository slug appears, and no student repository', slugs.every(s => s === TEST_REPO), JSON.stringify(slugs));
  check('no SSH: no ssh address, key, known_hosts or GIT_SSH',
    !raw.includes(`git${AT}`) && !/\bssh\b|known_hosts|GIT_SSH|ssh-ed25519|ssh:\/\/|deploy key|DEPLOY_KEY/i.test(code));
  check('no address-like string anywhere in the file', !ADDRESS.test(raw), (raw.match(ADDRESS) ?? [''])[0]);
  check('no mention of main', !/\bmain\b/.test(code));
  const pushes = code.split('\n').filter(l => /\bgit\b.*\bpush\b/.test(l)).map(l => l.trim());
  check('one push, to gh-pages of the clone of the test repository',
    JSON.stringify(pushes) === JSON.stringify(['git -c "$hdr" push origin HEAD:gh-pages']), JSON.stringify(pushes));
  const clones = code.split('\n').filter(l => /\bgit\b.*\bclone\b/.test(l)).map(l => l.trim());
  check('the clone pushed to is the test repository\'s gh-pages branch, over HTTPS', clones.length === 1
    && clones[0] === `git -c "$hdr" clone --depth 1 --branch gh-pages ${TEST_URL} "$site"`, JSON.stringify(clones));
  check('no remote is added or changed, and no other way to publish (gh-pages tool, npm run deploy, gh, curl)',
    !/git remote|git push -f|--force|\bgh-pages -d\b|npx gh-pages|npm run deploy|\bgh (api|release|workflow|repo)\b|\bcurl\b|\bwget\b|git config/.test(code));
  const secrets = [...code.matchAll(/secrets\.([A-Z0-9_]+)/g)].map(m => m[1]);
  check('the one secret is TEST_SITE_TOKEN, used only in the publish job (no GITHUB_TOKEN or other credential)',
    secrets.length === 1 && secrets[0] === 'TEST_SITE_TOKEN' && /secrets\.TEST_SITE_TOKEN/.test(publish)
      && !/GITHUB_TOKEN|github\.token/.test(code), JSON.stringify(secrets));
  check('its own token is read-only', /^permissions:\n {2}contents: read\n/m.test(code) && !/:\s*write\b/.test(code)
    && (code.match(/^\s*permissions:/gm) ?? []).length === 1);
  check('the build is for the test address', /APP_BASE: \/GradeBridge-Student-Submission-Test\/\n/.test(code)
    && (code.match(/APP_BASE/g) ?? []).length === 1);
  check('the build is checked to name the pushed commit', /dist\/version\.json/.test(publish) && /HEAD_SHA:0:7/.test(publish));
  check('uses only the two GitHub actions the tests workflow uses',
    [...code.matchAll(/uses: (\S+)/g)].map(m => m[1]).every(u => u === 'actions/checkout@v4' || u === 'actions/setup-node@v4'));
  return out;
};

let passed = 0, failed = 0;
const results = [];
const record = (name, ok, detail = '') => {
  if (ok) { passed++; results.push(`  PASS  ${name}`); }
  else { failed++; results.push(`  FAIL  ${name}${detail ? `\n          ${detail}` : ''}`); }
};

const raw = readFileSync(join(DIR, FILE), 'utf8');
for (const [name, ok, detail] of analyse(raw)) record(name, ok, detail);

// ---------- the checks catch each deliberate break ----------
const breaks = [
  ['a student repository as the target', t => t.replaceAll('GradeBridge-Student-Submission-Test.git', 'GradeBridge-Student-Submission.git')],
  ['a push to main', t => t.replace('push origin HEAD:gh-pages', 'push origin HEAD:main')],
  ['an extra trigger (workflow_dispatch)', t => t.replace('on:\n  push:\n', 'on:\n  workflow_dispatch:\n  push:\n')],
  ['an extra trigger (pull_request)', t => t.replace('    branches: [app/gbgen2-handwritten]\n', '    branches: [app/gbgen2-handwritten]\n  pull_request:\n')],
  ['a second branch', t => t.replace('branches: [app/gbgen2-handwritten]', 'branches: [app/gbgen2-handwritten, main]')],
  ['the needs on the checks job removed', t => t.replace('    needs: checks\n', '')],
  ['the condition weakened with ||', t => t.replace("github.event_name == 'push' &&", "github.event_name == 'push' ||")],
  ['the condition made always()', t => t.replace("github.event_name == 'push' &&", "always() &&")],
  ['a write permission', t => t.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n')],
  ['a second secret', t => t.replace('TOKEN: ${{ secrets.TEST_SITE_TOKEN }}', 'TOKEN: ${{ secrets.TEST_SITE_TOKEN }}\n          OTHER: ${{ secrets.STUDENT_SITE_TOKEN }}')],
  ['an SSH address', t => t.replace(TEST_URL, `git${AT}github.com:${TEST_REPO}.git`)],
  ['a bot address for the commit', t => t.replace('user.email=publish-test-site', `user.email=actions${AT}users.noreply.github.com`)],
  ['a checks step dropped', t => t.replace('      - run: npx tsc --noEmit\n', '')],
];
for (const [what, mutate] of breaks) {
  const broken = mutate(raw.replace(/\r\n/g, '\n'));
  const changed = broken !== raw.replace(/\r\n/g, '\n');
  const caught = analyse(broken).filter(([, ok]) => !ok).map(([n]) => n);
  record(`a copy broken by ${what} is refused`, changed && caught.length > 0, changed ? 'no check failed' : 'the break did not apply');
}

// ---------- no other workflow reaches a site ----------
const others = readdirSync(DIR).filter(f => /\.ya?ml$/.test(f) && f !== FILE);
for (const f of others) {
  const t = readFileSync(join(DIR, f), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  record(`${f}: names no test or student site and publishes nothing`,
    !t.includes('Student-Submission-Test') && !/gh-pages|npm run deploy|git push|:\s*write\b|secrets\./.test(t));
}

console.log('\nThe test-site workflow (coordinator 1 Jan 2027, 09:45, rows 1 and 2; order 1505)\n');
console.log(results.join('\n'));
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
