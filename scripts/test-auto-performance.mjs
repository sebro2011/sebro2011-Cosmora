/**
 * Auto Performance — site-wide device-adaptive performance tests.
 *
 * Verifies the pure decision core (`src/performance/autoPerformance.ts`):
 * spec ceilings from GPU tier + network + battery, the runtime governor's
 * hysteresis (quick demotion, patient promotion, cooldown), the tier clamp
 * mapping used by the 3D device hook, and the level publication bus that
 * the glass lens subscribes to.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-auto-performance.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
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
