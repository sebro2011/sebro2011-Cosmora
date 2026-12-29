/**
 * Local production browser checks for the glass renderer. Serve dist with
 * SPA fallback, then run PORT=4173 CHROMIUM=... QA_MODULES=... node scripts/e2e/liquid-glass.mjs
 * QA_MODULES is a separate directory containing playwright-core and pngjs.
 * This test never needs hosted APIs or the production site.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(path.resolve(process.env.QA_MODULES || '.', 'package.json'));
const { chromium } = require('playwright-core');
const { PNG } = require('pngjs');
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 4173);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
});
const errors = [];
const bar = '.cosmora-header__row';

async function visit(route, init, width = 1300) {
  const page = await browser.newPage({ viewport: { width, height: 790 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, json: {} });
    return route.continue();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true });
    Object.defineProperty(navigator, 'deviceMemory', { value: 8 });
  });
  if (init) await page.addInitScript(init);
  await page.goto(origin + route);
  return page;
}

async function checkQuality(page, quality, selector = bar) {
  const target = page.locator(selector + '[data-glass="' + quality + '"]');
  await target.waitFor();
  const css = await target.evaluate(el => {
    const s = getComputedStyle(el);
    return [s.backdropFilter, s.filter, s.backgroundColor, el.querySelector('feImage')?.hasAttribute('href')];
  });
  assert.equal(css[1], 'none', 'the content itself is unfiltered');
  if (quality === 'balanced' || quality === 'ultra') {
    assert.match(css[0], /url\("#lg-/);
    assert.ok(css[3]);
  } else {
    assert.equal(css[0], 'none');
    assert.equal(css[3], false);
    if (quality === 'solid') assert.doesNotMatch(css[2], /rgba/);
    assert.equal(await target.locator('canvas').count(), 0);
  }
}

async function checkRefraction(page) {
  // A CSS.supports result cannot prove visible refraction. Compare the same
  // striped background with and without displacement, keeping blur constant.
  const style = await page.addStyleTag({ content: `
    .cosmora-header { background: repeating-linear-gradient(125deg, black 0 10px, white 10px 21px); }
    .cosmora-header__row { background: transparent !important; border: 0 !important; box-shadow: none !important; }
    .cosmora-header__row > :not(.lg-optics) { visibility: hidden; }
    .cosmora-header__row::after { display:none; }` });
  const header = page.locator(bar);
  await page.waitForTimeout(200);
  const a = PNG.sync.read(await header.screenshot());
  await header.evaluate(el => el.style.setProperty('--lg-lens', 'opacity(1)'));
  const b = PNG.sync.read(await header.screenshot());
  function meanDifference(start, end) {
    let sum = 0;
    for (let y = start; y < end; y++) for (let x = 75; x < a.width - 75; x++) {
      const index = (y * a.width + x) * 4;
      sum += Math.abs(a.data[index] - b.data[index]);
    }
    return sum / ((a.width - 150) * (end - start));
  }
  const centre = meanDifference(20, a.height - 20);
  const top = meanDifference(1, 9);
  const bottom = meanDifference(a.height - 9, a.height - 1);
  console.log('Mean absolute red-channel difference on a 0–255 scale', { top, centre, bottom });
  assert.ok(centre < 2 && top > 10 && bottom > 10);
  await style.evaluate(el => el.remove());
}

// Emulate only the device classification. Chromium still has to compile and
// draw the actual shader. Do not interpret this run as a hardware benchmark.
function highEndHint() {
  const proto = WebGL2RenderingContext.prototype;
  const get = proto.getParameter;
  proto.getParameter = function (id) {
    return id === 0x9246 ? 'NVIDIA GeForce RTX 4060' : get.call(this, id);
  };
  const draw = proto.drawArrays;
  window.glassDraws = 0;
  proto.drawArrays = function (...args) {
    if (this.canvas.closest('.lg-optics')) window.glassDraws++;
    return draw.apply(this, args);
  };
}

try {
  const p = await visit('/explore/saved');
  await checkQuality(p, 'balanced');
  await p.locator(bar + ' nav [aria-haspopup=menu]').first().focus();
  await p.keyboard.press('Enter');
  await p.locator(bar + ' [role=menu]').waitFor();
  await p.keyboard.press('Escape');
  await p.locator(bar + ' [role=menu]').waitFor({ state: 'hidden' });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await checkQuality(p, 'solid');
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await checkQuality(p, 'lite');
  await p.emulateMedia({ reducedMotion: 'no-preference', forcedColors: 'active' });
  await checkQuality(p, 'solid');
  await p.emulateMedia({ forcedColors: 'none', contrast: 'more' });
  await checkQuality(p, 'solid');
  await p.emulateMedia({ contrast: 'no-preference' });
  await checkQuality(p, 'balanced');
  await p.setViewportSize({ width: 1080, height: 790 });
  await p.waitForFunction(() => {
    const host = document.querySelector('.cosmora-header__row');
    return Number(host.querySelector('feImage').getAttribute('width')) === host.offsetWidth;
  });
  await checkRefraction(p);
  await p.close();

  const saved = await visit('/explore/saved', () => localStorage.setItem('i18nextLng', 'ta'), 320);
  const filters = saved.locator('main .apple-liquid-glass > button[aria-pressed]');
  await filters.first().waitFor();
  await saved.evaluate(() => document.fonts.ready);
  assert.equal(await filters.count(), 3);
  for (const width of [320, 640]) {
    await saved.setViewportSize({ width, height: 800 });
    for (const button of await filters.all()) {
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      assert.ok(await saved.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
  }
  await saved.close();

  const settings = await visit('/settings');
  const switches = settings.locator('main [role=switch]');
  await checkQuality(settings, 'balanced', '.nova-topbar');
  for (const [i, quality] of ['solid', 'lite'].entries()) {
    await switches.nth(i).click();
    await checkQuality(settings, quality, '.nova-topbar');
    await switches.nth(i).click();
    await checkQuality(settings, 'balanced', '.nova-topbar');
  }
  await settings.close();

  const eco = await visit('/explore/labs#universe');
  await checkQuality(eco, 'balanced');
  await eco.locator('.lab-eco').click();
  await checkQuality(eco, 'lite');
  await eco.locator('.lab-eco').click();
  await checkQuality(eco, 'balanced');
  await eco.close();

  for (const [width, init] of [
    [390, null],
    [1300, () => Object.defineProperty(navigator, 'connection', { value: { saveData: true } })],
    [1300, () => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2 })],
    [1300, () => { window.SVGFEDisplacementMapElement = undefined; }],
  ]) {
    const lite = await visit('/explore', init, width);
    await checkQuality(lite, 'lite');
    await lite.mouse.move(140, 32);
    assert.equal(await lite.evaluate(() => performance.getEntriesByType('resource').some(r => /\/glint-/.test(r.name))), false);
    assert.ok(await lite.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await lite.close();
  }

  const blocked = await visit('/explore', () => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (id, ...options) {
      return id.includes('webgl') ? null : get.call(this, id, ...options);
    };
  });
  await checkQuality(blocked, 'balanced');
  await blocked.mouse.move(320, 36);
  await blocked.waitForTimeout(300);
  await checkQuality(blocked, 'balanced');
  assert.equal(await blocked.locator('.lg-optics canvas').count(), 0);
  await blocked.close();

  const gpu = await visit('/explore', highEndHint);
  await checkQuality(gpu, 'balanced');
  assert.equal(await gpu.locator('.lg-optics canvas').count(), 0);
  assert.equal(await gpu.evaluate(() => performance.getEntriesByType('resource').some(r => /\/glint-/.test(r.name))), false);
  await gpu.mouse.move(380, 25);
  await checkQuality(gpu, 'ultra');
  const canvas = gpu.locator('.lg-optics canvas');
  assert.equal(await canvas.count(), 1);
  assert.ok(await canvas.evaluate(node => node.width * node.height <= 1400 * 80));
  await gpu.evaluate(() => {
    const header = document.querySelector('.cosmora-header__row');
    for (let i = 0; i < 100; i++) header.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: i + 200, clientY: 31 }));
  });
  await gpu.waitForTimeout(350);
  assert.equal(await gpu.evaluate(() => window.glassDraws), 2, '100 moves coalesce to one extra draw, no idle loop');
  await canvas.evaluate(node => node.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await checkQuality(gpu, 'balanced');
  assert.equal(await canvas.count(), 0);

  // Delay five successive pointer frames without busy-waiting. A dormant
  // pointer must never trigger this fallback just because time has passed.
  await gpu.evaluate(async () => {
    const header = document.querySelector('.cosmora-header__row');
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = cb => raf.call(window, time => setTimeout(() => cb(time), 45));
    try {
      for (let i = 0; i < 5; i++) {
        header.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 240 + i, clientY: 30 }));
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
    } finally {
      window.requestAnimationFrame = raf;
    }
  });
  await checkQuality(gpu, 'lite');
  await gpu.close();
  assert.deepEqual(errors, []);
  console.log('Glass refraction, keyboard, quality changes, GPU budget and context loss passed.');
} finally {
  await browser.close();
}
