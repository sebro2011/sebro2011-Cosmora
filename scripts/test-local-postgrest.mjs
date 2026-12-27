/**
 * The device-mode PostgREST shim in `src/data/localSupabaseClient.ts`.
 *
 * Why this file exists: the shim is a hand-written subset of PostgREST, and the
 * *differences* are what produce "works on the device, wrong in the cloud" bugs
 * — the worst kind, because neither path fails loudly. Each test below pins one
 * documented behaviour of the supported subset:
 *
 *   eq/neq/in/is  — compare after a Postgres-style cast, so eq('id', 5) matches
 *                   the string '5' just as the server does;
 *   order         — honours `nullsFirst` (and the PostgREST default per
 *                   direction) instead of silently ignoring it;
 *   or            — evaluates the same typed comparisons, including is.null;
 *   count/head    — reported honestly (`head` returns no rows, only a count);
 *   upsert        — resolves on the requested conflict columns.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-local-postgrest.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { createLocalSupabaseClient } from '../src/data/localSupabaseClient.ts';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

function clientWith(rows, table = 'documents') {
  const storage = memoryStorage();
  if (rows) storage.setItem(`nova-local-db:${table}`, JSON.stringify(rows));
  return { client: createLocalSupabaseClient(storage, { deviceMode: false }), storage };
}

const ROWS = [
  { id: '1', title: 'Alpha', score: 10, pinned: true, note: null, created_at: '2026-01-02T00:00:00.000Z' },
  { id: '2', title: 'Beta', score: 2, pinned: false, note: 'n', created_at: '2026-01-03T00:00:00.000Z' },
  { id: '3', title: 'gamma', score: 7, pinned: null, note: null, created_at: '2026-01-01T00:00:00.000Z' },
];

/* ------------------------------------------------------------------ filters */

test('eq casts like Postgres, instead of comparing JavaScript types', async () => {
  const { client } = clientWith(ROWS);
  // The bug: eq('score', '7') returned nothing because 7 !== '7', while the real
  // server (integer column) matched. Both directions now match.
  assert.deepEqual((await client.from('documents').select().eq('score', '7')).data.map((r) => r.id), ['3']);
  assert.deepEqual((await client.from('documents').select().eq('score', 7)).data.map((r) => r.id), ['3']);
  assert.deepEqual((await client.from('documents').select().eq('id', 2)).data.map((r) => r.id), ['2']);
  assert.deepEqual((await client.from('documents').select().eq('id', '2')).data.map((r) => r.id), ['2']);
  assert.deepEqual((await client.from('documents').select().eq('score', 99)).data, []);
});

test('neq, in and is follow the same casting rules (is.null is genuine SQL NULL)', async () => {
  const { client } = clientWith(ROWS);
  assert.deepEqual((await client.from('documents').select().neq('score', '7')).data.map((r) => r.id), ['1', '2']);
  assert.deepEqual((await client.from('documents').select().in('score', ['2', 7])).data.map((r) => r.id), ['2', '3']);
  assert.deepEqual((await client.from('documents').select().in('id', [1])).data.map((r) => r.id), ['1']);
  // null and undefined are both "missing"; false is a value, not null.
  assert.deepEqual((await client.from('documents').select().is('note', null)).data.map((r) => r.id), ['1', '3']);
  assert.deepEqual((await client.from('documents').select().is('pinned', null)).data.map((r) => r.id), ['3']);
  assert.deepEqual((await client.from('documents').select().is('pinned', false)).data.map((r) => r.id), ['2']);
});

test('or() evaluates typed comparisons and null checks', async () => {
  const { client } = clientWith(ROWS);
  assert.deepEqual(
    (await client.from('documents').select().or('score.eq.7,id.eq.1')).data.map((r) => r.id),
    ['1', '3'],
  );
  assert.deepEqual(
    (await client.from('documents').select().or('note.is.null,pinned.is.true')).data.map((r) => r.id),
    ['1', '3'],
  );
  assert.deepEqual((await client.from('documents').select().or('title.ilike.%AMMA%')).data.map((r) => r.id), ['3']);
  assert.deepEqual((await client.from('documents').select().or('score.eq.999')).data, []);
});

/* -------------------------------------------------------------------- order */

test('order honours ascending, nullsFirst and the PostgREST default per direction', async () => {
  const { client } = clientWith(ROWS);
  const ids = async (builder) => (await builder).data.map((r) => r.id);

  assert.deepEqual(await ids(client.from('documents').select().order('score')), ['2', '3', '1']);
  assert.deepEqual(await ids(client.from('documents').select().order('score', { ascending: false })), ['1', '3', '2']);
  // Ascending defaults to NULLS LAST, descending to NULLS FIRST — that is what
  // PostgREST sends, so the device must not disagree.
  assert.deepEqual(await ids(client.from('documents').select().order('pinned')), ['2', '1', '3']);
  assert.deepEqual(await ids(client.from('documents').select().order('pinned', { ascending: false })), ['3', '1', '2']);
  // ...and an explicit nullsFirst wins over the default.
  assert.deepEqual(
    await ids(client.from('documents').select().order('pinned', { ascending: true, nullsFirst: true })),
    ['3', '2', '1'],
  );
  assert.deepEqual(
    await ids(client.from('documents').select().order('pinned', { ascending: false, nullsFirst: false })),
    ['1', '2', '3'],
  );
});

/* -------------------------------------------------------------- count / head */

test('count and head report what PostgREST reports', async () => {
  const { client } = clientWith(ROWS);
  const counted = await client.from('documents').select('id', { count: 'exact' }).limit(2);
  assert.equal(counted.count, 3, 'count is the filtered total, not the page size');
  assert.equal(counted.data.length, 2);

  const head = await client.from('documents').select('id', { count: 'exact', head: true });
  assert.equal(head.count, 3);
  assert.equal(head.data, null, 'head returns no rows');

  const filtered = await client.from('documents').select('id', { count: 'exact' }).eq('score', 7);
  assert.equal(filtered.count, 1);
});

test('single() and maybeSingle() report missing rows the way PostgREST does', async () => {
  const { client } = clientWith(ROWS);
  const missing = await client.from('documents').select().eq('id', 'nope').single();
  assert.equal(missing.data, null);
  assert.equal(missing.error.code, 'PGRST116');

  const maybe = await client.from('documents').select().eq('id', 'nope').maybeSingle();
  assert.equal(maybe.data, null);
  assert.equal(maybe.error, null);
});

/* ------------------------------------------------------------------- writes */

test('insert, update and delete persist through the injected storage backend', async () => {
  const { client, storage } = clientWith(ROWS);

  const inserted = await client.from('documents').insert({ title: 'Delta', score: 1 }).select();
  assert.equal(inserted.data.length, 1);
  assert.ok(inserted.data[0].id);
  assert.equal(JSON.parse(storage.getItem('nova-local-db:documents')).length, 4);

  await client.from('documents').update({ title: 'Beta II' }).eq('score', '2').select();
  const updated = await client.from('documents').select().eq('id', '2').single();
  assert.equal(updated.data.title, 'Beta II');
  assert.ok(updated.data.updated_at);

  await client.from('documents').delete().eq('title', 'gamma').select();
  assert.equal((await client.from('documents').select()).data.length, 3);
  assert.equal(JSON.parse(storage.getItem('nova-local-db:documents')).some((row) => row.title === 'gamma'), false);
});

test('upsert resolves on the requested conflict columns', async () => {
  const { client } = clientWith([
    { id: 'slug-1', slug: 'alpha', title: 'Old' },
    { id: 'slug-2', slug: 'beta', title: 'Keep' },
  ]);

  await client.from('documents').upsert({ slug: 'alpha', title: 'New' }, { onConflict: 'slug' });
  const rows = (await client.from('documents').select()).data;
  assert.equal(rows.length, 2, 'the conflicting row is updated, not duplicated');
  assert.equal(rows.find((row) => row.slug === 'alpha').title, 'New');
  assert.equal(rows.find((row) => row.slug === 'alpha').id, 'slug-1', 'the existing id survives');

  await client.from('documents').upsert({ slug: 'gamma', title: 'Added' }, { onConflict: 'slug' });
  assert.equal((await client.from('documents').select()).data.length, 3);
});

test('storage is the only side effect: no network, no globals', async () => {
  const savedFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    throw new Error('the device client must not call the network');
  };
  try {
    const { client } = clientWith(ROWS);
    await client.from('documents').select();
    await client.from('documents').insert({ title: 'No network' });
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = savedFetch;
  }
});
