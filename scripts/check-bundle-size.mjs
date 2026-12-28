/**
 * Bundle budgets, enforced after `npm run build`.
 *
 * The audit found the bundle described only in prose ("entry 245.83 kB gzip"),
 * with nothing that fails when it grows. A number in a document is a claim; a
 * number in a check is a budget. These ceilings are the current size plus about
 * 15 % headroom, so a refactor has room to breathe and an accidental import of a
 * whole library does not slip through review.
 *
 * What is measured (gzip level 9, the closest local equivalent to the CDN's
 * `content-encoding: gzip`):
 *
 *   - the entry chunk (`index-*.js`) — what every visitor downloads first;
 *   - the largest single chunk — route chunks must stay lazy, and one huge
 *     shared chunk means something that should be lazy is not;
 *   - all JS together — the total the app can ever ask for;
 *   - all CSS together.
 *
 * Measured 2026-12-27 on this tree: entry 103.3 kB, largest 176.5 kB
 * (`three.module`), JS 2137.3 kB, CSS 99.5 kB.
 *
 * Run: node scripts/check-bundle-size.mjs   (after `npm run build`)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const BUDGETS = {
  /** Entry chunk, gzip. */
  entryKb: 120,
  /** Any single chunk, gzip. */
  chunkKb: 200,
  /** Every JS chunk combined, gzip. */
  totalJsKb: 2400,
  /** Every CSS file combined, gzip. */
  totalCssKb: 130,
};

const assets = 'dist/assets';
if (!existsSync(assets)) {
  console.error('check:bundle-size — no dist/assets. Run `npm run build` first.');
  process.exit(1);
}

const gzipKb = (file) => gzipSync(readFileSync(join(assets, file)), { level: 9 }).length / 1024;

const js = readdirSync(assets).filter((name) => name.endsWith('.js'));
const css = readdirSync(assets).filter((name) => name.endsWith('.css'));

const sizes = js.map((name) => ({ name, kb: gzipKb(name) })).sort((a, b) => b.kb - a.kb);
const entry = sizes.find((chunk) => /^index-/.test(chunk.name));
const totalJs = sizes.reduce((sum, chunk) => sum + chunk.kb, 0);
const totalCss = css.reduce((sum, name) => sum + gzipKb(name), 0);

const failures = [];
if (!entry) {
  failures.push('no index-*.js entry chunk — did the build change its naming scheme?');
} else if (entry.kb > BUDGETS.entryKb) {
  failures.push(`entry ${entry.name} is ${entry.kb.toFixed(1)} kB gzip, budget ${BUDGETS.entryKb} kB`);
}
const largest = sizes[0];
if (largest && largest.kb > BUDGETS.chunkKb) {
  failures.push(`largest chunk ${largest.name} is ${largest.kb.toFixed(1)} kB gzip, budget ${BUDGETS.chunkKb} kB`);
}
if (totalJs > BUDGETS.totalJsKb) {
  failures.push(`all JS is ${totalJs.toFixed(1)} kB gzip, budget ${BUDGETS.totalJsKb} kB`);
}
if (totalCss > BUDGETS.totalCssKb) {
  failures.push(`all CSS is ${totalCss.toFixed(1)} kB gzip, budget ${BUDGETS.totalCssKb} kB`);
}

const row = (label, value, budget) =>
  `  ${label.padEnd(34)} ${value.padStart(9)}   budget ${budget}`;

console.log(`\ncheck:bundle-size — ${js.length} JS chunks, ${css.length} CSS files (gzip)`);
console.log(row(`entry ${entry?.name ?? '(missing)'}`, `${entry?.kb.toFixed(1) ?? '—'} kB`, `${BUDGETS.entryKb} kB`));
console.log(row(`largest ${largest?.name ?? '—'}`, `${largest?.kb.toFixed(1) ?? '—'} kB`, `${BUDGETS.chunkKb} kB`));
console.log(row('all JS', `${totalJs.toFixed(1)} kB`, `${BUDGETS.totalJsKb} kB`));
console.log(row('all CSS', `${totalCss.toFixed(1)} kB`, `${BUDGETS.totalCssKb} kB`));

if (failures.length) {
  console.error('\nBundle budget exceeded:');
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  console.error('\nIf the growth is intended, raise the budget in scripts/check-bundle-size.mjs');
  console.error('and say why in the commit — otherwise find the import that got heavier.');
  process.exit(1);
}
console.log('\n✓ bundle within budget\n');
