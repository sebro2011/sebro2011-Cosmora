/**
 * Repository hygiene: one lockfile, one identity.
 *
 * Audit m7 — `bun.lock` and `package-lock.json` both existed. Two lockfiles mean
 * two dependency graphs that drift silently: a fix installed with bun is absent
 * from the npm graph CI actually installs from, and the next `bun install`
 * reverts it. npm is the one CI, the scripts and the docs use, so bun.lock was
 * removed and npm regenerates it if anyone runs bun again.
 *
 * Audit m8 — the package called itself `react-example`, which is both untrue and
 * the reason half a dozen tooling messages referenced a name no one recognised.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-hygiene.mjs
 */
import test from 'node:test';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

test('there is exactly one lockfile, and it is npm’s', () => {
  const lockfiles = readdirSync('.').filter((name) => /^(bun\.lockb?|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/.test(name));
  assert.deepEqual(lockfiles, ['package-lock.json'], `found ${lockfiles.join(', ')} — two dependency graphs drift apart silently`);
});

test('package.json and package-lock.json agree on name and version', () => {
  // npm tolerates a mismatch here, which is exactly why it goes unnoticed.
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  assert.equal(lock.name, pkg.name, 'lockfile name must match package.json');
  assert.equal(lock.version, pkg.version, 'lockfile version must match package.json');
  assert.equal(lock.packages[''].name, pkg.name, 'the root package entry must match too');
  assert.equal(lock.packages[''].version, pkg.version);
});

test('the package is not called react-example', () => {
  assert.notEqual(pkg.name, 'react-example', 'boilerplate identity from the template');
  assert.match(pkg.name, /^[a-z0-9][a-z0-9._-]*$/, 'npm package names are lowercase, url-safe');
  assert.ok(pkg.private, 'this app is not published; keep it private');
});

test('the reported app version is the one in package.json, and no surface hardcodes another', () => {
  // The welcome screen shows APP_VERSION; a literal version anywhere else would
  // be a second source of truth.
  const versionModule = readFileSync('src/lib/version.ts', 'utf8');
  assert.match(versionModule, /pkg\.version/, 'version.ts must read package.json');

  const offenders = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!/node_modules|dist|\.git/.test(entry.name)) walk(path);
      } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        const source = readFileSync(path, 'utf8')
          // A version inside a doc comment is documentation, not a second source
          // of truth; strip comments before looking for rendered literals.
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .split('\n')
          .filter((line) => !/^\s*\/\//.test(line))
          .join('\n');
        if (/`v?\d+\.\d+\.\d+`|>v?\d+\.\d+\.\d+</.test(source)) offenders.push(path);
      }
    }
  };
  walk('src');
  assert.deepEqual(offenders, [], `hardcoded versions:\n${offenders.join('\n')}`);
});

test('CI installs from the lockfile it shares with the docs', () => {
  const workflow = readFileSync('.github/workflows/verify.yml', 'utf8');
  assert.match(workflow, /npm ci/, 'CI must use the committed npm lockfile');
  assert.doesNotMatch(workflow, /\bbun (install|i)\b/, 'CI must not use the removed bun workflow');
  assert.ok(existsSync('package-lock.json'));

  /**
   * `npm ci` failed in CI (8 s, at the install step) because typescript-eslint@8
   * peer-requires `typescript >=4.8.4 <6.1.0` while this repository runs
   * typescript 7. The local workaround was an install flag; CI has none, so the
   * fix is checked in. These assertions keep the three halves together, because
   * dropping one of them turns either the install or the linter red:
   *   1. `.npmrc` allows the legacy peer resolution;
   *   2. `typescript-compat` (typescript 6 under an alias) is installed;
   *   3. `eslint.config.mjs` hands that compiler to typescript-eslint.
   * When typescript-eslint supports TS 7, all three go away together.
   */
  const npmrc = readFileSync('.npmrc', 'utf8');
  assert.match(npmrc, /^legacy-peer-deps=true$/m, '.npmrc must allow the peer resolution CI cannot pass any other way');
  assert.match(npmrc, /typescript-eslint/, 'the flag must say why it exists');
  assert.ok(pkg.devDependencies?.['typescript-compat'], 'typescript-compat must stay installed while the shim exists');
  assert.match(
    readFileSync('eslint.config.mjs', 'utf8'),
    /typescript-compat/,
    'eslint.config.mjs must keep loading the TS 6 compiler for typescript-eslint',
  );

  // The failure this guards against is silent: `npm ci` is the first CI step, so
  // a broken lock stops the workflow before a single test can explain itself.
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  assert.ok(
    lock.packages?.['node_modules/typescript-compat'],
    'package-lock.json must resolve the typescript-compat alias npm ci installs',
  );
});

test('the repository root holds no stray reports', () => {
  // Audit m6: two phase reports sat at the root and shadowed the docs set.
  const rootMarkdown = readdirSync('.').filter((name) => name.endsWith('.md'));
  assert.deepEqual(rootMarkdown, ['README.md'], `unexpected root-level documentation: ${rootMarkdown.join(', ')}`);

  for (const moved of ['PHASE1_AUDIT_REPORT.md', 'PHASE7_VALIDATION_REPORT.md']) {
    assert.ok(!existsSync(moved), `${moved} must stay under docs/audits/`);
    const relocated = `docs/audits/${moved}`;
    assert.ok(existsSync(relocated), `${relocated} is missing`);
    assert.match(readFileSync(relocated, 'utf8').slice(0, 400), /Moved\./, 'a moved report must say so');
  }
});

/* ------------------------------------------------- tests that actually run */

test('every scripts/test-*.mjs is reachable from an npm script', () => {
  // The audit found 20 test files that no script referenced: two of them had
  // already rotted (a translated aria-label selector, a static import of a
  // package that is not a dependency), and none of them ran in CI. A file named
  // `test-*` that nothing runs is worse than no file: it looks like coverage.
  const scripts = Object.entries(pkg.scripts ?? {})
    .map(([, command]) => command)
    .join('\n');
  const orphans = readdirSync('scripts')
    .filter((name) => /^test-.*\.mjs$/.test(name))
    .filter((name) => !scripts.includes(`scripts/${name}`));
  assert.deepEqual(orphans, [], `these test files are run by nothing: ${orphans.join(', ')}`);
});

test('every file an npm script references exists', () => {
  const missing = [];
  for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
    for (const match of command.matchAll(/(?:scripts|server|src)\/[\w./-]+\.(?:mjs|js|ts|tsx)/g)) {
      if (!existsSync(match[0])) missing.push(`${name}: ${match[0]}`);
    }
  }
  assert.deepEqual(missing, [], `npm scripts point at files that do not exist: ${missing.join(', ')}`);
});

test('the full test chain reaches every suite, directly or through another script', () => {
  // Composite scripts (`test:workspace` → `test:life` → …) mean a flat grep would
  // either miss suites or demand duplicates. Resolve the graph from `npm test`.
  const scripts = pkg.scripts ?? {};
  const manual = new Set([
    // Deliberate manual runs: they need a built server, a browser, or a live
    // analysis report. Documented in docs/TEST_RESULTS.md.
    'test:v4:browser',
    'test:e2e',
    'test:earth-smoke',
    'test:stats-calibration',
    'smoke:space-ui',
    // Needs a Python 3.11 environment with COSMORA_AI_v3/requirements.txt.
    // CI runs it as its own job (`.github/workflows/verify.yml`); the numbers it
    // produces are quoted in docs/TEST_RESULTS.md and checked by
    // scripts/test-test-results.mjs.
    'test:python',
  ]);
  const reached = new Set();
  const visit = (name) => {
    if (reached.has(name) || !scripts[name]) return;
    reached.add(name);
    for (const match of scripts[name].matchAll(/npm run ([\w:.-]+)/g)) visit(match[1]);
  };
  visit('test');

  const suites = Object.keys(scripts).filter((name) => /^test:/.test(name) && name !== 'test');
  const unreached = suites.filter((name) => !manual.has(name) && !reached.has(name));
  assert.deepEqual(unreached, [], `suites exist but npm test never reaches them: ${unreached.join(', ')}`);
});

test('deployment checks reject access challenges and unrelated HTML even on HTTP 200', async (t) => {
  const server = createServer((req, res) => {
    const json = req.url.endsWith('/config');
    res.writeHead(json ? 429 : 200, { 'content-type': json ? 'application/json' : 'text/html' });
    res.end(json ? '{"error":"challenge"}' : '<html><body>Checking browser</body></html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/check-deployment.mjs', base]), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stdout, /access-blocked/);
    assert.match(error.stdout, /invalid-response/);
    return true;
  });
});
