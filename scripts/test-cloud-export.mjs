/**
 * Cloud → device migration.
 *
 * Two things have to stay true now that the app is device-only:
 *
 *   1. `scripts/migrate-cloud-to-device.mjs` reads an old Supabase workspace and
 *      writes a file it can import — and it *only* reads (no POST/PATCH/DELETE,
 *      no Storage upload), because someone else's project is on the other side;
 *   2. `src/data/cloudExport.ts` refuses anything that is not one of those files
 *      before writing a row, and importing the same file twice changes nothing.
 *
 * The script is exercised against a local HTTP server that mimics PostgREST, so
 * no project and no network are involved.
 *
 * Run: node --import tsx --test --test-force-exit scripts/test-cloud-export.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildCloudExport,
  main,
  parseArgs,
  resolveConfig,
  EXPORT_FORMAT,
} from './migrate-cloud-to-device.mjs';
import {
  MIGRATABLE_TABLES,
  applyCloudExport,
  parseCloudExport,
} from '../src/data/cloudExport.ts';

const USER = '11111111-2222-3333-4444-555555555555';

/* ------------------------------------------------------------- fake PostgREST */

function startProject({ requests, files = {} }) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push({ method: req.method, path: url.pathname, query: url.search, headers: req.headers });

    // Every call must carry the service-role key and must be a read.
    const authorised = req.headers.authorization === 'Bearer service-role-key' && req.headers.apikey === 'service-role-key';
    if (!authorised) {
      res.writeHead(401).end('unauthorised');
      return;
    }
    if (req.method !== 'GET') {
      res.writeHead(405).end('read-only');
      return;
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.slice('/rest/v1/'.length);
      const offset = Number(url.searchParams.get('offset') || 0);
      const rows = {
        projects: [
          { id: 'project-1', user_id: USER, name: 'Sky notes', description: '', instructions: '', color: null, archived: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        ],
        conversations: [
          { id: 'conversation-1', user_id: USER, project_id: 'project-1', title: 'First light', archived: false, pinned: false, last_message_at: '2026-01-02T00:00:00Z', deleted_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' },
        ],
        messages: [
          { id: 'message-1', conversation_id: 'conversation-1', user_id: USER, role: 'user', content: 'Hello', provider: null, model: null, is_error: false, seq: 1, created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' },
        ],
        documents: [
          { id: 'document-1', user_id: USER, project_id: 'project-1', kind: 'note', title: 'Seeing', content: 'Clear skies', language: 'en', metadata: {}, pinned: false, deleted_at: null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        ],
        document_revisions: [],
        tasks: [
          { id: 'task-1', user_id: USER, project_id: 'project-1', title: 'Check the Moon', notes: '', status: 'todo', priority: 'low', due_date: null, position: 1, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        ],
        knowledge_files: [
          { id: 'file-1', user_id: USER, project_id: null, name: 'notes.txt', mime: 'text/plain', size_bytes: 5, storage_path: `${USER}/file-1-notes.txt`, extracted_text: 'notes', index_status: 'ready', created_at: '2026-01-01T00:00:00Z' },
        ],
        profiles: [
          { id: USER, display_name: 'Cloud Ada', locale: 'en', theme: 'dark', reduce_motion: false, high_contrast: false, sidebar_collapsed: false, font_scale: 1, preferred_provider: 'auto', default_surface: 'home', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        ],
      }[table];
      if (!rows) {
        res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
        return;
      }
      const page = offset === 0 ? rows : [];
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(page));
      return;
    }

    if (url.pathname.startsWith('/storage/v1/object/knowledge/')) {
      const key = decodeURIComponent(url.pathname.slice('/storage/v1/object/knowledge/'.length));
      const body = files[key];
      if (!body) {
        res.writeHead(404).end('missing');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' }).end(body);
      return;
    }

    res.writeHead(404).end('not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

/* --------------------------------------------------------------------- script */

test('the script refuses to run without a key, a bare origin or an explicit user', async () => {
  assert.equal(resolveConfig({}).ok, false);
  assert.equal(
    resolveConfig({ SUPABASE_URL: 'https://x.supabase.co/rest/v1', SUPABASE_SERVICE_ROLE_KEY: 'k' }).ok,
    false,
    'a path in the URL would break every request',
  );
  assert.equal(
    resolveConfig({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }).ok,
    true,
  );

  const noKey = await main([], {}, () => {
    throw new Error('must not be called');
  });
  assert.equal(noKey, 2);

  const noUser = await main([], { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }, () => {
    throw new Error('must not be called');
  });
  assert.equal(noUser, 2, 'exporting every account at once is refused');
});

test('parseArgs is strict about what it accepts', () => {
  const args = parseArgs(['--user', USER, '--out', 'x.json', '--skip-files', '--dry-run']);
  assert.equal(args.user, USER);
  assert.equal(args.out, 'x.json');
  assert.equal(args.files, false);
  assert.equal(args.dryRun, true);
  assert.throws(() => parseArgs(['--nope']), /Unknown argument/);
});

test('the export reads every workspace table and downloads knowledge bytes', async () => {
  const requests = [];
  const project = await startProject({ requests, files: { [`${USER}/file-1-notes.txt`]: 'notes' } });
  try {
    const config = { url: project.url, key: 'service-role-key' };
    const payload = await buildCloudExport(fetch, config, { userId: USER });

    assert.equal(payload.format, EXPORT_FORMAT);
    assert.equal(payload.version, 1);
    assert.equal(payload.source_user_id, USER);
    assert.deepEqual(Object.keys(payload.tables).sort(), [...MIGRATABLE_TABLES].sort());
    assert.equal(payload.tables.projects.length, 1);
    assert.equal(payload.tables.messages.length, 1);
    assert.equal(payload.files.length, 1, 'the stored object travelled with the row');
    assert.equal(Buffer.from(payload.files[0].base64, 'base64').toString(), 'notes');

    // Read-only is the whole safety story: no write verb reached the project.
    const verbs = new Set(requests.map((request) => request.method));
    assert.deepEqual([...verbs], ['GET'], 'the script never writes to the project');
    const tableRequests = requests.filter((request) => request.path.startsWith('/rest/v1/'));
    assert.ok(
      tableRequests.every(
        (request) => request.query.includes(`user_id=eq.${USER}`) || request.query.includes(`id=eq.${USER}`),
      ),
      'every table request is scoped to the requested user',
    );

    // And the app accepts what it produced.
    const parsed = parseCloudExport(JSON.parse(JSON.stringify(payload)));
    assert.equal(parsed.tables.knowledge_files.length, 1);
  } finally {
    await project.close();
  }
});

test('a file that cannot be downloaded is reported, not silently dropped', async () => {
  const requests = [];
  const project = await startProject({ requests, files: {} });
  try {
    const payload = await buildCloudExport(fetch, { url: project.url, key: 'service-role-key' }, { userId: USER });
    assert.equal(payload.files.length, 0);
    assert.equal(payload.skipped.length, 1);
    assert.match(payload.skipped[0], /could not be downloaded/);
  } finally {
    await project.close();
  }
});

test('--skip-files keeps the rows and skips the bytes', async () => {
  const requests = [];
  const project = await startProject({ requests, files: { [`${USER}/file-1-notes.txt`]: 'notes' } });
  try {
    const payload = await buildCloudExport(
      fetch,
      { url: project.url, key: 'service-role-key' },
      { userId: USER, files: false },
    );
    assert.equal(payload.tables.knowledge_files.length, 1);
    assert.equal(payload.files.length, 0);
    assert.equal(requests.some((request) => request.path.startsWith('/storage/')), false);
  } finally {
    await project.close();
  }
});

test('the CLI writes the documented file and a dry run writes nothing', async () => {
  const requests = [];
  const project = await startProject({ requests, files: { [`${USER}/file-1-notes.txt`]: 'notes' } });
  const dir = await mkdtemp(join(tmpdir(), 'cosmora-export-'));
  try {
    const env = { SUPABASE_URL: project.url, SUPABASE_SERVICE_ROLE_KEY: 'service-role-key' };
    const dry = await main(['--user', USER, '--out', join(dir, 'dry.json'), '--dry-run'], env);
    assert.equal(dry, 0);
    await assert.rejects(() => readFile(join(dir, 'dry.json'), 'utf8'), /ENOENT/, 'dry run writes nothing');

    let out = '';
    const log = console.log;
    console.log = (line) => {
      out += `${line}\n`;
    };
    try {
      const code = await main(['--user', USER, '--out', join(dir, 'export.json')], env);
      assert.equal(code, 0);
    } finally {
      console.log = log;
    }
    assert.match(out, /projects=1/, 'the summary states what was exported');

    const written = JSON.parse(await readFile(join(dir, 'export.json'), 'utf8'));
    assert.equal(written.format, EXPORT_FORMAT);
    assert.equal(written.tables.conversations.length, 1);
    assert.equal(written.files.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await project.close();
  }
});

test('a failing request exits non-zero instead of writing a partial file', async () => {
  const code = await main(
    ['--user', USER, '--out', '/tmp/never-written.json'],
    { SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' },
    async () => ({ ok: false, status: 500, statusText: 'boom', text: async () => 'nope', json: async () => ({}) }),
  );
  assert.equal(code, 1);
  await assert.rejects(() => readFile('/tmp/never-written.json', 'utf8'), /ENOENT/);
});

/* ------------------------------------------------------------ validation side */

test('the app rejects anything that is not a Cosmora cloud export', () => {
  const good = {
    format: EXPORT_FORMAT,
    version: 1,
    exported_at: '2026-06-01T00:00:00.000Z',
    source_user_id: USER,
    tables: { messages: [{ id: 'm1', conversation_id: 'c1', role: 'user', content: 'hi' }] },
  };
  assert.doesNotThrow(() => parseCloudExport(good));

  const reject = (payload, label) => {
    assert.throws(() => parseCloudExport(payload), /invalid-export|\w/, label);
  };
  reject(null, 'null');
  reject({ ...good, format: 'other-format' }, 'wrong format');
  reject({ ...good, version: 2 }, 'newer version');
  reject({ ...good, exported_at: 'yesterday' }, 'bad timestamp');
  reject({ ...good, tables: [] }, 'tables is not an object');
  reject({ ...good, tables: { nope: [] } }, 'unknown table');
  reject({ ...good, tables: { messages: [{ role: 'user', content: 'x' }] } }, 'row without id');
  reject({ ...good, tables: { messages: [{ id: 'm1', conversation_id: 'c1', role: 'ghost', content: 'x' }] } }, 'unknown role');
  reject({ ...good, tables: { messages: [{ id: 'm1', role: 'user', content: 'x' }] } }, 'message without conversation');
  reject({ ...good, tables: { conversations: [{ id: 'c1' }] } }, 'conversation without title');
  reject({ ...good, tables: { knowledge_files: [{ id: 'k1' }] } }, 'knowledge row without storage path');
  reject({ ...good, files: [{ storage_path: 'x' }] }, 'file without bytes');
});

test('applyCloudExport re-keys rows, keeps ids and is idempotent', async () => {
  const { createLocalSupabaseClient } = await import('../src/data/localSupabaseClient.ts');
  const storage = new Map();
  storage.getItem = (key) => (storage.has(key) ? storage.get(key) : null);
  storage.setItem = (key, value) => storage.set(key, String(value));
  storage.removeItem = (key) => storage.delete(key);
  const client = createLocalSupabaseClient(storage, { deviceMode: true });
  await client.auth.enterDeviceMode();
  const { data } = await client.auth.getSession();
  const userId = data.session.user.id;

  const payload = {
    format: EXPORT_FORMAT,
    version: 1,
    exported_at: '2026-06-01T00:00:00.000Z',
    source_user_id: USER,
    tables: {
      projects: [{ id: 'p1', user_id: USER, name: 'P', archived: false, created_at: 'a', updated_at: 'a' }],
      conversations: [{ id: 'c1', user_id: USER, project_id: 'p1', title: 'T', last_message_at: 'a', created_at: 'a', updated_at: 'a' }],
      messages: [
        { id: 'm1', user_id: USER, conversation_id: 'c1', role: 'user', content: 'one', seq: 1, created_at: 'a', updated_at: 'a' },
        { id: 'm2', user_id: USER, conversation_id: 'c1', role: 'assistant', content: 'two', seq: 2, created_at: 'b', updated_at: 'b' },
      ],
    },
  };

  const first = await applyCloudExport(client, userId, payload);
  assert.equal(first.tables.messages, 2);

  const { data: rows } = await client.from('messages').select('*');
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.user_id === userId), 'rows belong to the device identity');

  const second = await applyCloudExport(client, userId, payload);
  assert.equal(second.tables.messages, 2, 'a repeated import reports the same rows');
  const { data: again } = await client.from('messages').select('*');
  assert.equal(again.length, 2, 'and does not duplicate them');
});
