/**
 * Auto Performance — site-wide device-adaptive performance tests.
 *
 * Verifies the pure decision core (`src/performance/autoPerformance.ts`):
 * spec ceilings from GPU tier + network + battery, the runtime governor's
 * hysteresis (quick demotion, patient promotion, cooldown), the tier clamp
 * mapping used by the 3D device hook, and the level publication bus that
 * the glass lens subscribes to. Also mounts the real provider and 3D hook
 * to exercise browser signals and manual modes across React renders.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-auto-performance.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { resetWebGLProbeCache, useDevicePerformance } from '../src/hooks/useDevicePerformance.ts';
import { AutoPerformanceProvider, useAutoPerformance } from '../src/performance/AutoPerformance.tsx';
import {
  createRuntimeGovernor,
  getSitePerformanceLevel,
  levelForTier,
  levelIndex,
  minLevel,
  onSitePerformanceLevel,
  publishSitePerformanceLevel,
  specCeiling,
  tierCapForLevel,
} from '../src/performance/autoPerformance.ts';

const STRONG = {
  gpuTier: 'tier-3', cores: 8, memoryGB: 16, isMobile: false,
  saveData: false, effectiveType: '4g', downlinkMbps: 10, batteryLow: false, devicePixelRatio: 2,
};

test('levels are ordered and map both ways to GPU tiers', () => {
  assert.ok(levelIndex('eco') < levelIndex('lite'));
  assert.ok(levelIndex('lite') < levelIndex('balanced'));
  assert.ok(levelIndex('balanced') < levelIndex('ultra'));
  assert.equal(minLevel('ultra', 'lite'), 'lite');
  assert.equal(levelForTier('tier-0'), 'eco');
  assert.equal(levelForTier('tier-1'), 'lite');
  assert.equal(levelForTier('tier-2'), 'balanced');
  assert.equal(levelForTier('tier-3'), 'ultra');
  for (const tier of ['tier-0', 'tier-1', 'tier-2', 'tier-3']) {
    assert.equal(tierCapForLevel(levelForTier(tier)), tier, `round trip for ${tier}`);
  }
});

test('a strong desktop on a good network may use ultra', () => {
  const { ceiling, reasons } = specCeiling(STRONG);
  assert.equal(ceiling, 'ultra');
  assert.deepEqual(reasons, []);
});

test('network conditions cap the whole site, even on strong hardware', () => {
  assert.equal(specCeiling({ ...STRONG, saveData: true }).ceiling, 'eco');
  assert.equal(specCeiling({ ...STRONG, effectiveType: '2g' }).ceiling, 'eco');
  assert.equal(specCeiling({ ...STRONG, effectiveType: 'slow-2g' }).ceiling, 'eco');
  assert.equal(specCeiling({ ...STRONG, effectiveType: '3g' }).ceiling, 'lite');
  assert.equal(specCeiling({ ...STRONG, effectiveType: null, downlinkMbps: 0.3 }).ceiling, 'eco');
  assert.equal(specCeiling({ ...STRONG, effectiveType: null, downlinkMbps: 0.8 }).ceiling, 'lite');
  assert.equal(specCeiling({ ...STRONG, effectiveType: null, downlinkMbps: null }).ceiling, 'ultra');
  const { reasons } = specCeiling({ ...STRONG, effectiveType: '3g' });
  assert.ok(reasons.some(r => r.includes('3g')), 'the cap explains itself');
});

test('a low battery caps at lite, and missing signals never raise the ceiling', () => {
  assert.equal(specCeiling({ ...STRONG, batteryLow: true }).ceiling, 'lite');
  assert.equal(specCeiling({ ...STRONG, batteryLow: false }).ceiling, 'ultra');
  // Safari-style: no deviceMemory, no effectiveType, no downlink.
  assert.equal(specCeiling({
    gpuTier: 'tier-2', cores: 6, memoryGB: null, isMobile: false, saveData: false,
  }).ceiling, 'balanced');
  assert.equal(specCeiling({ ...STRONG, gpuTier: 'tier-0' }).ceiling, 'eco');
  assert.equal(specCeiling({ ...STRONG, devicePixelRatio: 3, cores: 4 }).ceiling, 'lite');
});

test('the governor demotes quickly under sustained frame pressure', () => {
  const governor = createRuntimeGovernor('ultra');
  assert.equal(governor.level, 'ultra');
  assert.equal(governor.sample(50), 'ultra', 'one slow window is not enough');
  assert.equal(governor.sample(48), 'balanced', 'two slow windows demote one step');
  // Cooldown: immediate further samples cannot demote again.
  governor.sample(60);
  governor.sample(60);
  assert.equal(governor.sample(60), 'balanced');
});

test('the governor ignores isolated stalls and invalid samples', () => {
  const governor = createRuntimeGovernor('balanced');
  governor.sample(90);
  governor.sample(16);
  governor.sample(85);
  assert.equal(governor.level, 'balanced', 'slow samples separated by fast ones never demote');
  assert.equal(governor.sample(Number.NaN), 'balanced');
  assert.equal(governor.sample(0), 'balanced');
  assert.equal(governor.sample(-5), 'balanced');
});

test('promotion is patient and never exceeds the ceiling', () => {
  const governor = createRuntimeGovernor('balanced', 'eco');
  for (let i = 0; i < 4; i++) governor.sample(12);
  assert.equal(governor.level, 'eco', 'four fast windows are not enough');
  assert.equal(governor.sample(12), 'lite', 'five fast windows promote one step');
  for (let i = 0; i < 12; i++) governor.sample(12);
  assert.ok(levelIndex(governor.level) <= levelIndex('balanced'), 'never above the ceiling');
});

test('a lower ceiling clamps the live level immediately', () => {
  const governor = createRuntimeGovernor('ultra');
  assert.equal(governor.level, 'ultra');
  assert.equal(governor.setCeiling('lite'), 'lite');
  for (let i = 0; i < 8; i++) governor.sample(10);
  assert.equal(governor.level, 'lite', 'fast frames cannot promote past a lowered ceiling');
  governor.setCeiling('ultra');
  assert.equal(governor.level, 'lite', 'raising the ceiling does not instantly raise the level');
});

test('level publication notifies subscribers and unsubscribing is clean', () => {
  const seen = [];
  const off = onSitePerformanceLevel(level => seen.push(level));
  publishSitePerformanceLevel('lite');
  assert.equal(getSitePerformanceLevel(), 'lite');
  publishSitePerformanceLevel('lite');
  assert.deepEqual(seen, ['lite'], 'the same level is not republished');
  publishSitePerformanceLevel('eco');
  assert.deepEqual(seen, ['lite', 'eco']);
  off();
  publishSitePerformanceLevel('ultra');
  assert.deepEqual(seen, ['lite', 'eco'], 'no notifications after unsubscribe');
  // Leave the shared bus at a neutral level for any later consumer.
  publishSitePerformanceLevel('balanced');
});

async function mountProvider(t, level = 0.8) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://example.test/' });
  const { document, navigator, EventTarget, Event } = window;
  const battery = Object.assign(new EventTarget(), { level, charging: false });
  const connection = Object.assign(new EventTarget(), { effectiveType: '4g' });
  const getBattery = t.mock.fn(async () => battery);
  Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
  Object.assign(navigator, { connection, getBattery, deviceMemory: 16 });
  window.matchMedia = () => ({ matches: window.innerWidth <= 768 });
  window.HTMLCanvasElement.prototype.getContext = () => ({
    getExtension: name => name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 1 } : null,
    getParameter: () => 'NVIDIA GeForce RTX 3070',
  });

  const globals = {
    window, document, navigator, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
  };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const previousLevel = getSitePerformanceLevel();
  let root;
  t.after(async () => {
    await act(() => root?.unmount());
    resetWebGLProbeCache();
    if (previousLevel) publishSitePerformanceLevel(previousLevel);
    window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else delete globalThis[key];
    }
  });
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  resetWebGLProbeCache();
  let info, device;
  function Probe() {
    info = useAutoPerformance();
    device = useDevicePerformance();
    return null;
  }
  root = createRoot(document.getElementById('root'));
  await act(async () => root.render(createElement(AutoPerformanceProvider, null, createElement(Probe))));
  return {
    get info() { return info; },
    get device() { return device; },
    getBattery,
    async signal(target, type, changes) {
      await act(async () => {
        Object.assign(target, changes);
        target.dispatchEvent(new Event(type));
      });
    },
    battery, connection, window,
  };
}

test('provider keeps the low-battery cap across debounced resizes and charging changes', async t => {
  const view = await mountProvider(t);
  const { battery, window, signal } = view;
  assert.equal(view.info.ceiling, 'ultra');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await signal(battery, 'levelchange', { level: 0.2 });
  assert.equal(view.info.level, 'lite');
  assert.equal(getSitePerformanceLevel(), 'lite');
  assert.equal(window.document.documentElement.dataset.performance, 'lite');
  for (const width of [600, 1200]) {
    await signal(window, 'resize', { innerWidth: width });
    await act(() => t.mock.timers.tick(250));
    assert.equal(view.info.isMobile, width === 600);
    assert.equal(view.info.batteryLow, true);
    assert.equal(view.info.ceiling, 'lite');
  }
  assert.match(view.info.reason, /battery low/i);
  await signal(battery, 'chargingchange', { charging: true });
  assert.equal(view.info.batteryLow, false);
  assert.equal(view.info.ceiling, 'ultra');
  assert.equal(view.info.level, 'lite', 'the governor still promotes gradually');
  await signal(battery, 'chargingchange', { charging: false });
  assert.equal(view.info.ceiling, 'lite');
  await signal(battery, 'levelchange', { level: 0.21 });
  assert.equal(view.info.ceiling, 'ultra');
  assert.equal(view.getBattery.mock.callCount(), 1);
});

test('provider restores the battery cap when a slow connection recovers', async t => {
  const view = await mountProvider(t);
  const { battery, connection, signal } = view;
  await signal(battery, 'levelchange', { level: 0.1 });
  await signal(connection, 'change', { effectiveType: '2g' });
  assert.equal(view.info.ceiling, 'eco');
  await signal(connection, 'change', { effectiveType: '4g' });
  assert.equal(view.info.effectiveType, '4g');
  assert.equal(view.info.ceiling, 'lite');
  assert.equal(view.info.batteryLow, true);
});

test('provider respects manual modes and does not restore a stale cap after charging', async t => {
  const view = await mountProvider(t, 0.1);
  const { battery, connection, signal } = view;
  assert.equal(view.info.level, 'lite');
  await act(async () => view.device.setUserMode('optimized'));
  await signal(connection, 'change', { effectiveType: '3g' });
  assert.equal(view.info.userMode, 'optimized');
  assert.equal(view.info.level, 'eco');
  assert.equal(view.device.gpuTier, 'tier-0');

  await act(async () => view.device.setUserMode('high'));
  assert.equal(view.info.userMode, 'high');
  assert.equal(view.device.gpuTier, 'tier-3');
  await signal(battery, 'chargingchange', { charging: true });
  await signal(connection, 'change', { effectiveType: '4g' });
  assert.equal(view.info.batteryLow, false);
  assert.equal(view.info.ceiling, 'ultra');
  assert.equal(view.device.gpuTier, 'tier-3');

  await act(async () => view.device.setUserMode('auto'));
  assert.equal(view.info.userMode, 'auto');
  assert.equal(view.info.level, 'lite');
  assert.equal(view.device.gpuTier, 'tier-1');
});
