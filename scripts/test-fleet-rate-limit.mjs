/**
 * Fleet-wide per-client limits on the expensive routes.
 *
 * The behaviour under test is the difference between "15 requests per minute"
 * as a promise and as an implementation detail: the counter has to live in a
 * store every instance shares, and the response has to admit which scope is in
 * force (`fleet`, `instance`, or `degraded`).
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-fleet-rate-limit.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createFleetRequestLimiter, describeFleetLimiters, isDurableStore } from '../server/fleetRequestLimit.ts';
import { MemoryStore } from '../server/guardian/store.ts';

function fakeResponse() {
  const state = { status: 200, headers: {}, body: null };
  return {
    state,
    setHeader(name, value) {
      state.headers[name.toLowerCase()] = value;
    },
    status(code) {
      state.status = code;
      return this;
    },
    json(payload) {
      state.body = payload;
      return this;
    },
  };
}

/** Two independent limiters over one shared store stand in for two instances. */
function instance(store, options = {}) {
  return createFleetRequestLimiter({
    keyPrefix: 'nova-chat',
    rule: { limit: 3, windowMs: 60_000 },
    store,
    now: options.now,
  });
}

test('a store shared by two instances enforces one budget, not two', async () => {
  const store = new MemoryStore({}, () => 1_000_000);
  const a = instance(store);
  const b = instance(store);

  const calls = [];
  for (const limiter of [a, a, b]) {
    const res = fakeResponse();
    let nextCalled = false;
    await limiter({ ip: '203.0.113.9' }, res, () => {
      nextCalled = true;
    });
    calls.push({ status: res.state.status, nextCalled, headers: res.state.headers });
  }
  assert.deepEqual(calls.map((call) => call.nextCalled), [true, true, true]);

  // The fourth request, on the *other* instance, must be refused.
  const fourth = fakeResponse();
  let passed = false;
  await b({ ip: '203.0.113.9' }, fourth, () => {
    passed = true;
  });
  assert.equal(passed, false);
  assert.equal(fourth.state.status, 429);
  assert.equal(fourth.state.body.code, 'RATE_LIMITED');
  assert.equal(fourth.state.headers['ratelimit-remaining'], '0');
  assert.ok(Number(fourth.state.headers['retry-after']) >= 1);
});

test('different clients get different buckets, and the scope is stated', async () => {
  const store = new MemoryStore({}, () => 2_000_000);
  const limiter = instance(store);

  for (let index = 0; index < 3; index += 1) {
    const res = fakeResponse();
    await limiter({ ip: '198.51.100.1' }, res, () => {});
    assert.equal(res.state.headers['ratelimit-scope'], 'instance', 'MemoryStore is not fleet-wide');
    assert.equal(res.state.headers['ratelimit-limit'], '3');
  }

  const other = fakeResponse();
  let passed = false;
  await limiter({ ip: '198.51.100.2' }, other, () => {
    passed = true;
  });
  assert.equal(passed, true, 'a different IP starts with a fresh bucket');
});

test('retry headers use the limiter clock and report the full remaining window', async () => {
  let now = 1_000_000;
  const store = new MemoryStore({}, () => now);
  const limiter = createFleetRequestLimiter({
    keyPrefix: 'clock-test',
    rule: { limit: 1, windowMs: 60_000 },
    store,
    now: () => now,
  });

  await limiter({ ip: '192.0.2.20' }, fakeResponse(), () => {});
  const refused = fakeResponse();
  await limiter({ ip: '192.0.2.20' }, refused, () => {});

  assert.equal(refused.state.status, 429);
  assert.equal(refused.state.headers['ratelimit-reset'], '60');
  assert.equal(refused.state.headers['retry-after'], '60');
});

test('an unreachable store fails open and says it degraded', async () => {
  const broken = {
    async increment() {
      throw new Error('store offline');
    },
    async getJson() {
      throw new Error('store offline');
    },
  };
  const limiter = createFleetRequestLimiter({
    keyPrefix: 'nova-chat',
    rule: { limit: 1, windowMs: 60_000 },
    store: broken,
  });
  for (let index = 0; index < 3; index += 1) {
    const res = fakeResponse();
    let passed = false;
    await limiter({ ip: '192.0.2.5' }, res, () => {
      passed = true;
    });
    assert.equal(passed, true, 'the product keeps working when the store is down');
    assert.equal(res.state.headers['ratelimit-scope'], 'degraded');
  }
});

test('the boot line names the scope and the reason', async () => {
  const store = new MemoryStore({}, Date.now);
  assert.equal(isDurableStore(store), false);
  const line = describeFleetLimiters([
    createFleetRequestLimiter({ keyPrefix: 'translate', rule: { limit: 15, windowMs: 60_000 }, store }),
  ]);
  assert.match(line, /\[RateLimit\] translate: 15\/60s per IP — instance-local \(.+\)/);
});

test('server.ts routes the expensive families through the fleet limiter', () => {
  const source = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
  for (const name of ['fleetNovaChatLimit', 'fleetTranslateLimit', 'fleetCommunityLimit']) {
    assert.match(source, new RegExp(`const ${name} = createFleetRequestLimiter`), `${name} must be built once`);
  }
  assert.match(source, /NOVA_CHAT_PATHS\.has\(path\)\) return void fleetNovaChatLimit/);
  assert.match(source, /path === '\/api\/translate'\) return void fleetTranslateLimit/);
  assert.match(source, /path === '\/api\/community'\) return void fleetCommunityLimit/);
  assert.match(source, /describeFleetLimiters\(\[fleetNovaChatLimit/, 'the real scope is logged at boot');
});
