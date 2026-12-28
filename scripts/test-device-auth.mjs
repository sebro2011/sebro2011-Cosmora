/**
 * The workspace identity: one device, no account.
 *
 * The bugs this file pins down, in order of how they bit:
 *   1. `getSession()` used to *create* an account (`local@nova.workspace`,
 *      password `local-workspace`) as a side effect of being read, so sign-out
 *      never stuck and a crackable hash sat in localStorage;
 *   2. there were two identities to choose between, and a sign-in panel to
 *      reach the other one;
 *   3. passwords were salted PBKDF2 — better, but still a credential nobody
 *      needed for a browser-local workspace.
 *
 * The rules now:
 *   1. reading auth state never writes it;
 *   2. one identity exists, it is created by `enterDeviceMode()` and only by it,
 *      and it carries no email and no password;
 *   3. there is no sign-in, sign-up, sign-out, password reset or account
 *      creation API left on the client;
 *   4. rows written by the old implicit account are adopted, not orphaned;
 *   5. the workspace client is always the device adapter — no cloud client, no
 *      configuration probe, no runtime mode choice.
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
  createLocalSupabaseClient,
} from '../src/data/localSupabaseClient.ts';
import { getDeviceClient, getWorkspaceClient, isDeviceClient, resetWorkspaceClient } from '../src/data/supabaseClient.ts';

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
  assert.deepEqual(Object.keys(accounts[0]).sort(), ['createdAt', 'id', 'userMetadata'],
    'the stored identity has no email and no password hash');
  assert.equal(JSON.stringify(storage.data).includes('local-workspace'), false, 'no seeded credential');
});

test('the client exposes no sign-in, sign-up, sign-out or password API', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  for (const method of ['signInWithPassword', 'signUp', 'signOut', 'resetPasswordForEmail', 'updateUser', 'resend']) {
    assert.equal(method in client.auth, false, `auth.${method} must be gone`);
  }
  for (const helper of ['hashPassword', 'verifyPassword']) {
    const module = await import('../src/data/localSupabaseClient.ts');
    assert.equal(helper in module, false, `${helper} must be gone`);
  }
});

test('entering device mode twice keeps one identity, and a reload re-reads it', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage);
  const first = await client.auth.enterDeviceMode();
  const second = await client.auth.enterDeviceMode();
  assert.equal(second.data.session.user.id, first.data.session.user.id);
  assert.equal(JSON.parse(storage.getItem(LOCAL_ACCOUNTS_KEY)).length, 1, 'no second account');

  const reloaded = createLocalSupabaseClient(storage, { deviceMode: true });
  const session = (await reloaded.auth.getSession()).data.session;
  assert.equal(session.user.id, DEVICE_USER_ID);
  assert.equal(session.user.app_metadata.provider, 'device');
});

test('community rows stay readable because nothing can sign the device out', async () => {
  const storage = memoryStorage();
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  await client.from('community_posts').insert({ body: 'Kepler field notes' });
  assert.equal((await client.from('community_posts').select()).data.length, 1);

  const reloaded = createLocalSupabaseClient(storage, { deviceMode: true });
  assert.equal((await reloaded.from('community_posts').select()).data.length, 1, 'still owned and visible');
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

test('the workspace client is the device adapter, never a Supabase client', async () => {
  // A deployment that "has Supabase configured" changes nothing: the app no
  // longer probes for one and there is no code path that builds a cloud client.
  const originalFetch = globalThis.fetch;
  let probed = false;
  resetWorkspaceClient();
  try {
    globalThis.fetch = async () => {
      probed = true;
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({}) };
    };
    const client = await getWorkspaceClient();
    assert.equal(isDeviceClient(client), true, 'the workspace client is local');
    assert.equal(await getDeviceClient(), client, 'one instance per page');
    assert.equal(probed, false, 'opening the workspace never calls the network');
    assert.ok(client.auth.getSession, 'device mode still has a usable auth surface');
  } finally {
    globalThis.fetch = originalFetch;
    resetWorkspaceClient();
  }
});

test('cloud storage code, routes and settings are gone from the tree', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const path of [
    '../src/data/config.ts',
    '../src/data/outbox.ts',
    '../src/data/sync.ts',
    '../src/data/authApi.ts',
    '../src/auth/AuthPanel.tsx',
    '../src/auth/SyncBadge.tsx',
    '../server/workspaceConfig.ts',
  ]) {
    assert.throws(() => read(path), /ENOENT/, `${path} must be deleted`);
  }

  const client = read('../src/data/supabaseClient.ts');
  assert.doesNotMatch(client, /getCloudClient|loadCloudConfig|@supabase\/supabase-js';\)?\nimport \{ createClient/,
    'no cloud client factory remains');
  assert.match(client, /createLocalSupabaseClient/, 'the device adapter is the only client');

  const provider = read('../src/auth/AuthProvider.tsx');
  assert.doesNotMatch(provider, /signInWithPassword|resetPasswordForEmail|SyncEngine|Outbox/,
    'no sign-in, password or sync machinery remains');

  const server = read('../server.ts');
  assert.doesNotMatch(server, /workspaceConfigRouter|workspace\/config/, 'the config route is unmounted');
});

test('the shell has no sign-in affordance left', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const path of [
    '../src/auth/AccountMenu.tsx',
    '../src/auth/RequireAuth.tsx',
    '../src/workspace/profile/ProfileSurface.tsx',
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /signIn|signUp|signOut|resetPassword|resendVerification/,
      `${path} must not offer a cloud account action`);
  }
  const provider = read('../src/auth/AuthProvider.tsx');
  assert.match(provider, /importCloudExport/, 'the cloud export import is wired');
  assert.match(provider, /status: AuthStatus/, 'the provider still reports readiness');
});
