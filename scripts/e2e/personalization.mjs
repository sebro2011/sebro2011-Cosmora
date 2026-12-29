/**
 * Serve the production dist locally with SPA fallback. Set PORT, CHROMIUM and
 * QA_MODULES (directory with playwright-core and @axe-core/playwright).
 * This test blocks external requests and never touches a real user profile.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(path.resolve(process.env.QA_MODULES || '.', 'package.json'));
const { chromium } = require('playwright-core');
const { default: AxeBuilder } = require('@axe-core/playwright');
const origin = 'http://127.0.0.1:' + Number(process.env.PORT || 4173);
const key = 'cosmora:personalization:v1';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const errors = [];
const headers = '.cosmora-header__row';
const order = ['sky', 'signals', 'overview', 'earth', 'discovery', 'chat'];
async function device(lang, blocked = false) {
  const ctx = await browser.newContext({ viewport: { width: 1310, height: 830 }, serviceWorkers: 'block' });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, json: {} });
    return route.continue();
  });
  ctx.on('page', p => {
    p.setDefaultTimeout(20000);
    p.on('pageerror', e => errors.push(e.stack || e.message));
  });
  await ctx.addInitScript(({ lang, key, blocked, origin }) => {
    // The context also creates blank documents for axe. Only seed the app.
    if (location.origin !== origin || window.top !== window) return;
    localStorage.setItem('i18nextLng', lang);
    localStorage.setItem('unrelated-setting', 'kept');
    if (blocked) {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new DOMException('Storage blocked', 'SecurityError');
        return original.call(this, name, value);
      };
    }
  }, { lang, key, blocked, origin });
  return ctx;
}
async function open(page) {
  await page.locator('.home-customize').click();
  await page.locator('.personalizer').waitFor();
}
const sections = page => page.locator('[data-home-section]').evaluateAll(els => els.map(el => el.dataset.homeSection));
const saved = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const pick = (page, choice) => page.locator('[data-choice="' + choice + '"]').click();
async function checkSize(page) {
  await page.evaluate(() => document.fonts.ready);
  const issues = await page.locator('.personalizer').evaluate(el => {
    const rect = el.getBoundingClientRect();
    return [el, ...el.querySelectorAll('.pc-body,.pc-tabs,.pc-footer,.pc-choices')].filter(n => n.scrollWidth > n.clientWidth + 1)
      .map(n => n.className).concat(rect.top < -1 || rect.bottom > innerHeight + 1 ? ['height'] : []);
  });
  assert.deepEqual(issues, []);
}
async function accessible(page) {
  const axe = await new AxeBuilder({ page }).include('.personalizer').withTags(['wcag2a','wcag2aa']).analyze();
  const serious = axe.violations.filter(item => ['critical','serious'].includes(item.impact));
  assert.deepEqual(serious.map(v => [v.id, v.nodes.map(n => n.target)]), []);
}
try {
  const ctx = await device('en');
  const p = await ctx.newPage();
  await p.goto(origin + '/explore');
  await p.locator('.home-customize').waitFor();
  assert.deepEqual(await sections(p), order);
  assert.equal(await p.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.includes('/Personalizer-'))), false);
  await open(p);
  await checkSize(p);
  await accessible(p);
  await pick(p, 'violet');
  await p.keyboard.press('Escape');
  await p.locator('.personalizer').waitFor({ state: 'hidden' });
  assert.equal(await p.evaluate(() => document.activeElement.className), 'home-customize');
  assert.equal(await saved(p), null);
  console.log('Default view, on-demand loading, keyboard and appearance checks passed');

  const settings = await ctx.newPage();
  await settings.goto(origin + '/settings');
  const trigger = settings.locator('#nova-settings-appearance + div button[aria-haspopup="dialog"]');
  await trigger.waitFor();
  await open(p);
  for (const id of ['mint', 'night', 'mars', 'solid']) await pick(p, id);
  assert.match(await p.locator('.pc-preview img').getAttribute('src'), /mars/);
  assert.equal(await saved(p), null);
  await p.locator('.pc-tabs button').last().click();
  await accessible(p);
  await p.locator('.pc-body > label input').uncheck();
  await p.locator('[data-panel=sky] input').uncheck();
  await p.locator('[data-panel=overview] button').first().click();
  await p.locator('.pc-apply').click();
  await p.locator('.worlds[data-world=mars]').waitFor();
  await p.locator(headers + '[data-glass=solid]').waitFor();
  await settings.locator('.nova-topbar[data-glass=solid]').waitFor();
  assert.equal(await p.locator('.moon-calendar, a[href="#tonights-sky"]').count(), 0);
  assert.deepEqual(await sections(p), ['overview','signals','earth','discovery','chat']);
  assert.equal(await p.locator('.cosmora-sky').evaluate(n => getComputedStyle(n).backgroundImage), 'none');
  assert.equal(await p.locator('.world-copy__kicker').evaluate(n => getComputedStyle(n).color), 'rgb(121, 240, 203)');
  await p.reload();
  await p.locator('.worlds[data-world=mars]').waitFor();
  assert.equal((await saved(p)).glass, 'solid');
  assert.equal(await p.locator('link[data-hero-world-preload]').getAttribute('href'), '/images/orb-mars.webp');
  assert.equal(await p.locator('link[data-hero-earth-preload]').count(), 0);
  assert.equal(await p.evaluate(() => performance.getEntriesByType('resource')
    .some(resource => resource.name.includes('/textures/earth/earth-day'))), false);
  await p.locator('.world-picker button').nth(1).click();
  await p.locator('.worlds[data-world=earth]').waitFor();
  assert.equal((await saved(p)).world, 'mars');
  console.log('Preview, section order, hidden anchors, cross-tab preferences and reload passed');

  await trigger.click();
  await settings.locator('.pc-footer button').first().click();
  await settings.locator('.pc-footer button').nth(1).click();
  assert.equal((await saved(p)).accent, 'mint');
  await trigger.click();
  await settings.locator('.pc-footer button').first().click();
  await settings.locator('.pc-apply').click();
  await p.locator('.explore-space[data-accent=blue] .moon-calendar').waitFor();
  assert.deepEqual(await sections(p), order);
  assert.equal(await saved(p), null);
  assert.equal(await p.evaluate(() => localStorage.getItem('unrelated-setting')), 'kept');
  await ctx.close();
  console.log('Settings, reset, cancel and unrelated preferences passed');

  for (const [lang, width, height] of [['si', 390, 800], ['ta', 320, 568], ['en', 568, 320]]) {
    const mobile = await device(lang);
    const page = await mobile.newPage();
    await page.setViewportSize({ width, height });
    await page.goto(origin + '/explore');
    await open(page);
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    await checkSize(page);
    await pick(page, 'aurora');
    await pick(page, 'moon');
    await pick(page, 'lite');
    await page.locator('.pc-tabs button').last().click();
    await checkSize(page);
    for (const id of order) await page.locator('[data-panel=' + id + '] input').uncheck();
    await page.locator('.pc-apply').click();
    await page.locator('.worlds[data-world=moon]').waitFor();
    assert.deepEqual(await sections(page), []);
    if (lang === 'si') {
      const calls = [];
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (['/api/apod', '/api/iss', '/api/asteroids/neows'].includes(path)) calls.push(path);
      });
      await page.reload();
      await page.locator('.worlds[data-world=moon]').waitFor();
      await page.waitForTimeout(2600);
      assert.deepEqual(await sections(page), []);
      assert.deepEqual(calls, []);
    }
    await page.emulateMedia({ forcedColors: 'active' });
    await page.locator(headers + '[data-glass=solid]').waitFor();
    await open(page);
    await page.locator('.pc-footer button').first().click();
    await page.locator('.pc-apply').click();
    assert.deepEqual(await sections(page), order);
    await mobile.close();
    console.log(lang, width, height, 'reflow, forced colors and restore passed');
  }
  const limited = await device('si', true);
  const tab = await limited.newPage();
  await tab.goto(origin + '/explore');
  await open(tab);
  await pick(tab, 'gold');
  await tab.locator('.pc-apply').click();
  await tab.locator('.pc-session [role=status]').waitFor();
  await tab.locator('.pc-session button').click();
  assert.equal(await tab.locator('.explore-space').getAttribute('data-accent'), 'gold');
  assert.equal(await saved(tab), null);
  await limited.close();
  assert.deepEqual(errors, []);
  console.log('Blocked storage and page error checks passed');
} finally {
  await browser.close();
}
