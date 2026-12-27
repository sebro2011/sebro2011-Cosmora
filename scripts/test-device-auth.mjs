/**
 * Device mode vs cloud: what the workspace actually promises.
 *
 * The bug this file pins down: `getSession()` used to *create* a workspace
 * account (`local@nova.workspace`, password `local-workspace`) as a side effect
 * of being read. Sign-out therefore never stuck — the next read signed the
 * person back in — and a known password hash sat in localStorage for anyone to
 * crack.
 *
 * The rules tested here:
 *   1. reading auth state never writes it;
 *   2. device mode is entered explicitly, and says so (`provider: 'device'`,
 *      no email, no password);
 *   3. sign-out really signs out, including across a fresh client;
 *   4. passwords, when local accounts do exist, are salted PBKDF2;
 *   5. password reset reports "no email delivery" instead of pretending to send;
 *   6. a configured deployment gets the real Supabase client (which is what
 *      makes the server's bearer requirement satisfiable).
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-device-auth.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DEVICE_USER_ID,
  LOCAL_ACCOUNTS_KEY,
  LOCAL_AUTH_STORAGE_KEY,
  LOCAL_DEVICE_MODE_KEY,
  createLocalSupabaseClient,
  hashPassword,
  verifyPassword,
} from '../src/data/localSupabaseClient.ts';
import { mapAuthError } from '../src/data/authApi.ts';
import { getCloudClient, getDeviceClient, isDeviceClient, resetCloudClient } from '../src/data/supabaseClient.ts';
import { isUnconfiguredDeployment, resetCloudConfigCache } from '../src/data/config.ts';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const rawSession = (storage) => {
  const value = storage.getItem(LOCAL_AUTH_STORAGE_KEY);
  return value ? JSON.parse(value) : null;
};

/* ------------------------------------------------------------ no ghost login */

test('reading auth state does not create an account or a session', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);

  const session = await client.auth.getSession();
  assert.equal(session.data.session, null, 'a fresh browser is signed out, not secretly signed in');
  const user = await client.auth.getUser();
  assert.equal(user.data.user, null);
  assert.equal(storage.getItem(LOCAL_AUTH_STORAGE_KEY), null, 'nothing was written');
  assert.equal(storage.getItem(LOCAL_ACCOUNTS_KEY), null, 'no account was seeded');
});

test('device mode is explicit, credential-less, and labelled provider: device', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);

  const entered = await client.auth.enterDeviceMode();
  const session = entered.data.session;
  assert.equal(session.user.id, DEVICE_USER_ID);
  assert.equal(session.user.email, null, 'a device identity has no email');
  assert.equal(session.user.app_metadata.provider, 'device');

  const accounts = JSON.parse(storage.getItem(LOCAL_ACCOUNTS_KEY));
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].id, DEVICE_USER_ID);
  assert.equal(accounts[0].passwordHash, '', 'there is no password to crack');
  assert.equal(JSON.stringify(storage.data).includes('local-workspace'), false, 'no seeded credential');
});

test('sign-out ends the session and the next read does not undo it', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  assert.ok((await client.auth.getSession()).data.session, 'device mode starts with a device session');

  await client.auth.signOut();
  assert.equal((await client.auth.getSession()).data.session, null, 'sign-out is not undone by reading');
  assert.equal(storage.getItem(LOCAL_DEVICE_MODE_KEY), '0', 'the decision is remembered');

  // A reload builds a new client over the same storage: still signed out.
  const reloaded = createLocalSupabaseClient(storage, { deviceMode: true });
  assert.equal((await reloaded.auth.getSession()).data.session, null);
  assert.equal(reloaded.auth.deviceModeState(), 'signed-out');

  // ...until the person chooses device mode again.
  await reloaded.auth.enterDeviceMode();
  assert.ok((await reloaded.auth.getSession()).data.session);
  assert.equal(reloaded.auth.deviceModeState(), 'active');
});

test('signed out of device mode, community queries return nothing instead of leaking rows', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  await client.from('community_posts').insert({ body: 'Kepler field notes' });
  assert.equal((await client.from('community_posts').select()).data.length, 1);

  await client.auth.signOut();
  assert.deepEqual((await client.from('community_posts').select()).data, [], 'no owner, no rows');
});

test('rows written by the old implicit account are adopted by the device identity', async () => {
  const storage = memoryStorage();
  storage.setItem(
    'nova-local-db:community_posts',
    JSON.stringify([
      { id: 'p1', author_id: 'local-workspace-user', body: 'legacy post', status: 'local', created_at: '2026-01-01T00:00:00.000Z' },
    ]),
  );
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  const { data } = await client.from('community_posts').select();
  assert.equal(data.length, 1, 'old local posts stay visible');
  assert.equal(data[0].author_id, DEVICE_USER_ID);
});

/* ------------------------------------------------------------------ password */

test('local account passwords are salted PBKDF2, not a 64-bit digest', async () => {
  const first = await hashPassword('correct horse battery staple');
  const second = await hashPassword('correct horse battery staple');
  assert.match(first, /^pbkdf2-sha256\$120000\$/);
  assert.notEqual(first, second, 'a fresh salt per hash means equal passwords differ');
  assert.equal(await verifyPassword('correct horse battery staple', first), 'match');
  assert.equal(await verifyPassword('wrong password entirely', first), 'mismatch');
  assert.equal(first.includes('lhash_'), false);
});

test('a legacy digest still signs in once and is upgraded in place', async () => {
  // The exact digest the pre-fix client wrote: unsalted FNV, `lhash_<16 hex>`.
  const legacyDigest = (password) => {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < password.length; i++) {
      const c = password.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `lhash_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  };

  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);
  const seed = (passwordHash) =>
    storage.setItem(
      LOCAL_ACCOUNTS_KEY,
      JSON.stringify([
        {
          id: 'acct-old',
          email: 'old@example.com',
          passwordHash,
          createdAt: '2026-01-01T00:00:00.000Z',
          userMetadata: {},
        },
      ]),
    );

  seed(legacyDigest('hunter2hunter2'));

  const wrong = await client.auth.signInWithPassword({ email: 'old@example.com', password: 'not-the-password' });
  assert.ok(wrong.error, 'a wrong password is still rejected');

  const ok = await client.auth.signInWithPassword({ email: 'old@example.com', password: 'hunter2hunter2' });
  assert.equal(ok.error, null);
  const upgraded = JSON.parse(storage.getItem(LOCAL_ACCOUNTS_KEY))[0];
  assert.match(upgraded.passwordHash, /^pbkdf2-sha256\$/, 'the weak digest is replaced on success');
  assert.equal(upgraded.passwordHash.includes('lhash_'), false);

  // The upgraded account signs in normally afterwards.
  await client.auth.signOut();
  const again = await client.auth.signInWithPassword({ email: 'old@example.com', password: 'hunter2hunter2' });
  assert.equal(again.error, null);
});

test('an account cannot be created when the browser has no WebCrypto', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  // Simulate an environment without SubtleCrypto.
  Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
  try {
    const result = await client.auth.signUp({ email: 'nobody@example.com', password: 'longenough1' });
    assert.ok(result.error, 'refusing is correct; a weak digest would be worse');
    assert.match(result.error.message, /WebCrypto/);
    assert.equal(storage.getItem(LOCAL_ACCOUNTS_KEY), null);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'crypto', saved);
  }
});

/* --------------------------------------------------------------- reset email */

test('password reset reports that no email can be sent', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);
  const result = await client.auth.resetPasswordForEmail('someone@example.com');
  assert.ok(result.error, 'the caller must not be told a message was sent');
  assert.equal(mapAuthError(result.error), 'no-email-delivery');
  assert.equal((await client.auth.resend({ email: 'someone@example.com' })).error !== null, true);
});

/* --------------------------------------------------------------- cloud choice */

test('an unconfigured deployment resolves to device, a configured one to Supabase', async () => {
  const originalFetch = globalThis.fetch;
  resetCloudClient();
  resetCloudConfigCache();
  try {
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      headers: { get: () => 'text/html' },
      json: async () => ({}),
    });
    assert.equal(await getCloudClient(), null, 'no configuration means no cloud client');

    const device = await getDeviceClient();
    assert.equal(isDeviceClient(device), true);
    assert.ok(device.auth.getSession, 'device mode still has a usable auth surface');
  } finally {
    globalThis.fetch = originalFetch;
    resetCloudClient();
    resetCloudConfigCache();
  }

  resetCloudClient();
  resetCloudConfigCache();
  try {
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        enabled: true,
        url: 'https://example-project.supabase.co',
        publishableKey: 'sb_publishable_test_key_value_1234567890',
      }),
    });
    const client = await getCloudClient();
    assert.ok(client, 'a configured deployment gets a real client');
    assert.equal(isDeviceClient(client), false, 'and it is NOT the localStorage shim');
  } finally {
    globalThis.fetch = originalFetch;
    resetCloudClient();
    resetCloudConfigCache();
  }
});

test('only an explicit "no cloud here" answer may move a reader onto the device', async () => {
  // A 200 with no url/key is a *decision*: this deployment has no cloud.
  assert.equal(isUnconfiguredDeployment({ enabled: false, reason: 'not-configured' }), true);
  assert.equal(isUnconfiguredDeployment({ enabled: false, reason: 'invalid-key' }), true);

  // A probe that failed is an outage, not a decision: retrying may find a
  // perfectly configured deployment, and switching to device mode would hide
  // that and start writing device data behind the operator's back.
  for (const reason of ['unreachable', 'timeout', 'server-error', 'invalid-response', 'route-missing']) {
    assert.equal(
      isUnconfiguredDeployment({ enabled: false, reason }),
      false,
      `${reason} must not be treated as "device mode"`,
    );
  }
  assert.equal(isUnconfiguredDeployment(null), false, 'no answer yet is not an answer');
  assert.equal(
    isUnconfiguredDeployment({ enabled: true, url: 'https://x.supabase.co', publishableKey: 'k' }),
    false,
    'a configured deployment never resolves to device mode',
  );
});

/* ------------------------------------------------------------ wiring assertions */

test('the app no longer forces device mode for every visitor', () => {
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.equal(/<AuthProvider deviceOnly>/.test(main), false, 'the deployment chooses the mode at runtime');
  const provider = readFileSync(new URL('../src/auth/AuthProvider.tsx', import.meta.url), 'utf8');
  assert.match(provider, /getDeviceClient/, 'device mode uses the explicit device client');
  assert.match(provider, /getCloudClient/, 'cloud mode uses the real client factory');
});
