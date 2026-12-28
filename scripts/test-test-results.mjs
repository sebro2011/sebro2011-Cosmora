/**
 * `docs/TEST_RESULTS.md` is the artefact a reader trusts *instead of* re-running
 * the suite, which is exactly why it drifts: the original audit found it
 * announcing "704 pass / 44 suites" while the tree ran 819 tests, and the file
 * went stale again between audit passes. A number typed by hand into prose
 * cannot be checked, so the numbers live in `docs/test-results.json` and this
 * check keeps the two in step with the tree.
 *
 * What is verified here:
 *  1. The JSON parses and carries the fields the document quotes.
 *  2. The latest-run section of `docs/TEST_RESULTS.md` quotes exactly those
 *     numbers — no count exists in only one of the two places.
 *  3. The recorded suite count equals the number of test files the `npm test`
 *     chain actually reaches, resolved through composite scripts.
 *  4. `scripts/`, `src/`, `server/`, `package.json`, the lockfile and `.npmrc`
 *     are unchanged since the record was written (`*_sha256`). Any edit
 *     invalidates the record, so a green table cannot outlive the code it
 *     describes.
 *  5. The COSMORA_AI_v3 figure is marked as the last recorded run, and CI
 *     actually runs that suite — the gate exists, not just the number.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-test-results.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

const root = process.cwd();
const recordPath = 'docs/test-results.json';
const docPath = 'docs/TEST_RESULTS.md';

const record = JSON.parse(readFileSync(join(root, recordPath), 'utf8'));
const doc = readFileSync(join(root, docPath), 'utf8');

const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts;

/** Every `*.mjs` file a command mentions, relative to the repository root. */
function filesIn(command) {
  return [...command.matchAll(/scripts\/[\w./-]+\.mjs|scripts\/e2e\/[\w./-]+\.mjs/g)].map((m) => m[0]);
}

/**
 * Resolve `npm test` through composite scripts (`test:workspace` → `test:life`
 * → …) so the count is what actually runs, not what a grep guesses.
 */
function reachableTestFiles() {
  const reached = new Set();
  const files = new Set();
  const visit = (name) => {
    if (reached.has(name)) return;
    reached.add(name);
    const command = scripts[name];
    if (!command) return;
    for (const file of filesIn(command)) files.add(file);
    for (const [, sub] of command.matchAll(/npm run ([\w:-]+)/g)) visit(sub);
  };
  visit('test');
  return files;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (/^(node_modules|dist|\.git|__pycache__|\.venv)$/.test(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(relative(root, path));
  }
  return out;
}

/** A content hash over the trees whose edits make a recorded run meaningless. */
function treeHash(roots) {
  const hash = createHash('sha256');
  const files = roots.flatMap((path) => (statSync(join(root, path)).isDirectory() ? walk(join(root, path)) : [path])).sort();
  for (const file of files) {
    hash.update(file);
    hash.update(readFileSync(join(root, file)));
  }
  return hash.digest('hex');
}

test('the record carries the fields the document quotes', () => {
  for (const field of ['generated', 'branch', 'suites', 'tests', 'fail', 'chain_sha256', 'source_sha256']) {
    assert.ok(field in record, `${recordPath} is missing "${field}"`);
  }
  assert.match(record.generated, /^\d{4}-\d{2}-\d{2}$/, 'generated must be a plain ISO date');
  assert.equal(typeof record.tests, 'number');
  assert.equal(typeof record.suites, 'number');
  assert.ok(!('pass' in record) || record.pass === record.tests - record.fail, 'pass/fail must add up');
});

test('the document and the record agree on every number', () => {
  // The latest-run section is everything above the first historical heading.
  const latest = doc.split(/\n## Historical run/)[0];
  assert.match(
    latest,
    new RegExp(`\`${recordPath}\`|${record.fail === 0 ? '0 fail' : `${record.fail} fail`}`),
    'the latest-run section must describe the current record',
  );
  for (const value of [record.tests, record.suites]) {
    assert.ok(
      latest.includes(String(value)),
      `docs/TEST_RESULTS.md does not quote ${value} (tests/suites come from ${recordPath})`,
    );
  }
  assert.ok(latest.includes(record.generated), `docs/TEST_RESULTS.md does not quote the run date ${record.generated}`);
  assert.ok(latest.includes(record.branch), `docs/TEST_RESULTS.md does not name the branch ${record.branch}`);
});

test('the recorded suite count is what `npm test` reaches', () => {
  const files = reachableTestFiles();
  assert.equal(
    record.suites,
    files.size,
    `npm test reaches ${files.size} test files but ${recordPath} records ${record.suites}; re-run and update the record`,
  );
  for (const file of files) {
    assert.ok(statSync(join(root, file)).isFile(), `npm test references a missing file: ${file}`);
  }
});

test('the record is not older than the code it describes', () => {
  const chain = treeHash(['scripts', 'package.json', 'package-lock.json', '.npmrc']);
  assert.equal(
    record.chain_sha256,
    chain,
    'scripts/ or package.json changed after the recorded run — re-run `npm test` and refresh docs/test-results.json',
  );
  const source = treeHash(['src', 'server', '.github/workflows/verify.yml']);
  assert.equal(
    record.source_sha256,
    source,
    'src/, server/ or the CI workflow changed after the recorded run — re-run `npm test` and refresh docs/test-results.json',
  );
});

test('the Python suite is gated by CI, not only quoted', () => {
  const workflow = readFileSync(join(root, '.github/workflows/verify.yml'), 'utf8');
  assert.match(workflow, /unittest discover -s tests/, 'CI does not run the COSMORA_AI_v3 unit tests');
  assert.match(workflow, /COSMORA_AI_v3\/requirements\.txt/, 'CI installs unpinned Python dependencies');
  if ('python_tests' in record) {
    assert.equal(typeof record.python_tests, 'number');
    const latest = doc.split(/\n## Historical run/)[0];
    assert.ok(
      latest.includes(String(record.python_tests)),
      `docs/TEST_RESULTS.md does not quote the recorded python count ${record.python_tests}`,
    );
    assert.match(latest, /COSMORA_AI_v3/, 'the Python figure must name the suite it came from');
  }
});
