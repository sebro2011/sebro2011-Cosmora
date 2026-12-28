#!/usr/bin/env node
/**
 * Copy one Supabase workspace into a device-importable file.
 *
 * Cosmora no longer has a cloud data plane: conversations, projects, documents,
 * tasks and knowledge files live in the browser. This script is the one-way door
 * out of an old project. It is deliberately small and deliberately read-only:
 *
 *   * it only ever issues `GET` — no insert, upsert, delete or Storage upload;
 *   * it needs the service-role key (RLS would otherwise hide other authors'
 *     rows and, more importantly, `storage.objects`), so run it somewhere you
 *     trust and never ship the key to a browser;
 *   * it refuses to run without an explicit `--user`, because "all users at
 *     once" would be a data-leak footgun;
 *   * the file it writes is validated by the app before a single row is stored
 *     (`src/data/cloudExport.ts`), and importing it twice changes nothing.
 *
 * Usage
 *   SUPABASE_URL="https://<project>.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \
 *     node scripts/migrate-cloud-to-device.mjs --user <auth-user-uuid> \
 *       [--out cosmora-cloud-export.json] [--skip-files] [--dry-run]
 *
 * Then open Cosmora → Profile and data → "Import a cloud export" and choose the
 * file. Nothing in the Supabase project is modified; it can be exported again.
 *
 * Not copied: community posts, comments, likes and reports. Those belong to a
 * shared feed whose other authors do not exist on a device; the app says so.
 *
 * Exit codes: 0 success, 1 a request failed, 2 usage or configuration problem.
 */
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const EXPORT_FORMAT = 'cosmora-cloud-export-v1';
export const EXPORT_VERSION = 1;

/** Tables with a `user_id` column, in the order the app writes them. */
export const USER_TABLES = [
  'projects',
  'documents',
  'document_revisions',
  'conversations',
  'messages',
  'tasks',
  'knowledge_files',
];

export const PAGE_SIZE = 500;
/** Per-file ceiling for base64-embedded knowledge files (25 MB matches the bucket). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export function parseArgs(argv) {
  const args = { out: 'cosmora-cloud-export.json', files: true, dryRun: false, user: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--skip-files') args.files = false;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--user') args.user = String(argv[(index += 1)] || '');
    else if (arg.startsWith('--user=')) args.user = arg.slice('--user='.length);
    else if (arg === '--out') args.out = String(argv[(index += 1)] || args.out);
    else if (arg.startsWith('--out=')) args.out = arg.slice('--out='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

/**
 * Reject anything that is not a bare origin — the key goes in a header, so a URL
 * with a path or query is both a bug and a way to leak it. `http://localhost` and
 * `http://127.0.0.1` are allowed so a self-hosted Supabase stack (and this
 * script's own tests) can be pointed at without inventing a domain.
 */
export function resolveConfig(env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    return { ok: false, reason: 'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set.' };
  }
  const bareHttps = /^https:\/\/[a-z0-9.-]+$/i.test(url);
  const loopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url);
  if (!bareHttps && !loopback) {
    return { ok: false, reason: 'SUPABASE_URL must be a bare https origin (no path, no query).' };
  }
  return { ok: true, url, key };
}

function headers(key) {
  return { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };
}

async function getJson(fetchImpl, url, key) {
  const response = await fetchImpl(url, { method: 'GET', headers: headers(key) });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`${response.status} ${response.statusText} for ${url}${detail ? ` — ${detail.slice(0, 200)}` : ''}`);
  }
  return response.json();
}

/** Read every page of one workspace table for one user. */
export async function fetchTable(fetchImpl, { url, key }, table, userId) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const filter = table === 'profiles' ? `id=eq.${userId}` : `user_id=eq.${userId}`;
    const page = await getJson(
      fetchImpl,
      `${url}/rest/v1/${table}?select=*&${filter}&limit=${PAGE_SIZE}&offset=${offset}`,
      key,
    );
    if (!Array.isArray(page)) throw new Error(`Unexpected response for ${table}: expected an array.`);
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/** Fetch one stored object and return it base64-encoded, or null if unusable. */
export async function fetchStorageFile(fetchImpl, { url, key }, storagePath) {
  const encoded = storagePath
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const response = await fetchImpl(`${url}/storage/v1/object/knowledge/${encoded}`, {
    method: 'GET',
    headers: headers(key),
  });
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_FILE_BYTES) return null;
  return Buffer.from(bytes).toString('base64');
}

/**
 * Build the export payload. `fetchImpl` is injectable so tests can use a local
 * HTTP server instead of a real project.
 */
export async function buildCloudExport(fetchImpl, config, { userId, files = true, log = () => {} }) {
  const tables = {};
  for (const table of USER_TABLES) {
    tables[table] = await fetchTable(fetchImpl, config, table, userId);
    log(`${table}: ${tables[table].length} row(s)`);
  }
  tables.profiles = await fetchTable(fetchImpl, config, 'profiles', userId);

  const payload = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: new Date().toISOString(),
    source_user_id: userId,
    tables,
    files: [],
    skipped: [],
  };

  const knowledge = tables.knowledge_files || [];
  for (const row of knowledge) {
    if (!files) {
      payload.skipped.push(`${row.storage_path}: file bytes not requested`);
      continue;
    }
    const base64 = await fetchStorageFile(fetchImpl, config, String(row.storage_path));
    if (!base64) {
      payload.skipped.push(`${row.storage_path}: could not be downloaded (missing or larger than 25 MB)`);
      continue;
    }
    payload.files.push({ storage_path: String(row.storage_path), mime: String(row.mime || ''), base64 });
    log(`knowledge file stored: ${row.storage_path}`);
  }

  return payload;
}

const HELP = `Copy a Supabase workspace into a Cosmora device import file (read-only).

  SUPABASE_URL="https://<project>.supabase.co" \\
  SUPABASE_SERVICE_ROLE_KEY="<service-role-key>" \\
    node scripts/migrate-cloud-to-device.mjs --user <auth-user-uuid> [options]

Options
  --user <uuid>   the auth user whose workspace is exported (required; or COSMORA_CLOUD_USER)
  --out <path>    where to write the JSON (default cosmora-cloud-export.json)
  --skip-files    export knowledge rows without their stored bytes
  --dry-run       report what would be exported, write nothing
  --help          this text

Nothing is written to the Supabase project. Import the file in Cosmora →
Profile and data → "Import a cloud export".`;

export async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(String(error.message));
    return 2;
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const config = resolveConfig(env);
  if (!config.ok) {
    console.error(config.reason);
    return 2;
  }

  const userId = (args.user || env.COSMORA_CLOUD_USER || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    console.error('An explicit --user <auth-user-uuid> is required (refusing to export every account at once).');
    return 2;
  }

  const log = (line) => console.log(`  ${line}`);
  let payload;
  try {
    payload = await buildCloudExport(fetchImpl, config, {
      userId,
      files: args.files,
      log,
    });
  } catch (error) {
    console.error(`Export failed: ${error.message}`);
    return 1;
  }

  const counts = Object.entries(payload.tables)
    .map(([table, rows]) => `${table}=${rows.length}`)
    .join(' ');
  console.log(`\n${counts}`);
  console.log(`files=${payload.files.length} skipped=${payload.skipped.length}`);

  if (args.dryRun) {
    console.log('Dry run: nothing written.');
    return 0;
  }

  await writeFile(args.out, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${args.out} — open Cosmora → Profile and data → "Import a cloud export".`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => {
    process.exitCode = code;
  });
}
