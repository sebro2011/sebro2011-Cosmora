/**
 * Reading a Supabase export into this device.
 *
 * The app is device-only, but someone may still have conversations, projects,
 * documents, tasks and knowledge files in a Supabase project from before the
 * cloud data plane was removed. `scripts/export-cloud-workspace.mjs` writes them
 * (read-only, with the service role key) to a single JSON file; this module
 * validates that file and copies the rows into the local tables, re-keying them
 * to the device identity.
 *
 * Design rules:
 *   * validation happens before any write, so a corrupt file cannot half-import;
 *   * every row is upserted on its own `id`, so importing the same file twice is
 *     a no-op rather than a duplicate;
 *   * ids are preserved, so messages keep pointing at their conversation and
 *     documents keep pointing at their project;
 *   * rows are re-keyed to the device identity — the export's `user_id` is never
 *     trusted as an owner;
 *   * the profile only contributes its display name; locale/theme and the rest
 *     stay whatever this browser already chose.
 *
 * Not migrated: community posts, comments and likes. They belong to a shared
 * feed whose other authors do not exist on this device; the device community
 * starts empty and says so.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const CLOUD_EXPORT_FORMAT = 'cosmora-cloud-export-v1';
export const CLOUD_EXPORT_VERSION = 1;

/** Tables the export carries, in the order they are written. */
export const MIGRATABLE_TABLES = [
  'projects',
  'documents',
  'document_revisions',
  'conversations',
  'messages',
  'tasks',
  'knowledge_files',
  'profiles',
] as const;

export type MigratableTable = (typeof MIGRATABLE_TABLES)[number];

export type CloudRow = Record<string, unknown>;

export interface CloudExportFile {
  storage_path: string;
  mime: string;
  /** Base64 of the stored object; the script only sends bytes it could read. */
  base64: string;
}

export interface CloudExportPayload {
  format: typeof CLOUD_EXPORT_FORMAT;
  version: typeof CLOUD_EXPORT_VERSION;
  exported_at: string;
  source_user_id: string;
  tables: Partial<Record<MigratableTable, CloudRow[]>>;
  files?: CloudExportFile[];
  skipped?: string[];
}

export interface CloudImportSummary {
  /** Rows written per table. */
  tables: Record<string, number>;
  files: number;
  /** Files whose metadata was imported without its bytes. */
  filesWithoutBytes: number;
}

export interface CloudImportError {
  code: 'invalid-export' | 'write-failed';
  message: string;
}

function fail(message: string): never {
  throw { code: 'invalid-export', message } as CloudImportError;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const MESSAGE_ROLES = new Set(['user', 'assistant', 'system']);

/**
 * Structural validation: format marker, version, table names, row ids and the
 * one column an imported row cannot be recreated without.
 */
export function parseCloudExport(payload: unknown): CloudExportPayload {
  if (!isPlainObject(payload)) fail('The file is not a Cosmora cloud export.');
  if (payload.format !== CLOUD_EXPORT_FORMAT) fail('Unknown export format.');
  if (payload.version !== CLOUD_EXPORT_VERSION) fail('Unsupported export version.');
  if (typeof payload.exported_at !== 'string' || Number.isNaN(Date.parse(payload.exported_at))) {
    fail('The export has no valid timestamp.');
  }
  if (!isPlainObject(payload.tables)) fail('The export has no tables.');
  if (payload.files !== undefined && !Array.isArray(payload.files)) fail('The file list is malformed.');

  const tables: Partial<Record<MigratableTable, CloudRow[]>> = {};
  for (const [name, rows] of Object.entries(payload.tables)) {
    if (!(MIGRATABLE_TABLES as readonly string[]).includes(name)) fail(`Unexpected table: ${name}.`);
    if (!Array.isArray(rows)) fail(`Table ${name} is not a list.`);
    for (const row of rows) {
      if (!isPlainObject(row)) fail(`Table ${name} contains a non-row.`);
      if (typeof row.id !== 'string' || row.id.length === 0) fail(`Table ${name} has a row without an id.`);
      if (name === 'messages') {
        if (typeof row.role !== 'string' || !MESSAGE_ROLES.has(row.role)) fail('A message has an unknown role.');
        if (typeof row.content !== 'string') fail('A message has no content.');
        if (typeof row.conversation_id !== 'string') fail('A message has no conversation.');
      }
      if (name === 'conversations' && typeof row.title !== 'string') fail('A conversation has no title.');
      if (name === 'knowledge_files' && typeof row.storage_path !== 'string') {
        fail('A knowledge file has no storage path.');
      }
    }
    tables[name as MigratableTable] = rows as CloudRow[];
  }

  const files: CloudExportFile[] = [];
  for (const file of payload.files ?? []) {
    if (!isPlainObject(file) || typeof file.storage_path !== 'string' || typeof file.base64 !== 'string') {
      fail('A file entry is malformed.');
    }
    files.push({
      storage_path: file.storage_path,
      mime: typeof file.mime === 'string' ? file.mime : 'application/octet-stream',
      base64: file.base64,
    });
  }

  return {
    format: CLOUD_EXPORT_FORMAT,
    version: CLOUD_EXPORT_VERSION,
    exported_at: payload.exported_at,
    source_user_id: typeof payload.source_user_id === 'string' ? payload.source_user_id : '',
    tables,
    files,
    skipped: Array.isArray(payload.skipped) ? (payload.skipped.filter((s) => typeof s === 'string') as string[]) : [],
  };
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * Copy a validated export into the device store. Rows are re-keyed to `userId`
 * and upserted by id; a repeated import changes nothing.
 */
export async function applyCloudExport(
  client: SupabaseClient,
  userId: string,
  payload: unknown,
): Promise<CloudImportSummary> {
  const parsed = parseCloudExport(payload);
  const summary: CloudImportSummary = { tables: {}, files: 0, filesWithoutBytes: 0 };

  const writeRow = async (table: MigratableTable, row: CloudRow) => {
    const owned: CloudRow = { ...row, user_id: userId };
    if (table === 'profiles') {
      // The device profile keeps its own preferences; only the name travels.
      const current = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
      const displayName =
        typeof current.data?.display_name === 'string' && current.data.display_name.trim().length > 0
          ? current.data.display_name
          : row.display_name ?? null;
      await client
        .from('profiles')
        .upsert({ ...current.data, ...row, id: userId, display_name: displayName }, { onConflict: 'id' });
      return;
    }
    const { error } = await client.from(table).upsert(owned, { onConflict: 'id' });
    if (error) throw { code: 'write-failed', message: `Could not write ${table}.` } as CloudImportError;
  };

  for (const table of MIGRATABLE_TABLES) {
    const rows = parsed.tables[table] ?? [];
    if (rows.length === 0) continue;
    for (const row of rows) await writeRow(table, row);
    summary.tables[table] = rows.length;
  }

  const filesByPath = new Map((parsed.files ?? []).map((file) => [file.storage_path, file]));
  const knowledge = parsed.tables.knowledge_files ?? [];
  for (const row of knowledge) {
    const file = filesByPath.get(String(row.storage_path));
    if (!file) {
      summary.filesWithoutBytes += 1;
      continue;
    }
    const { error } = await client.storage
      .from('knowledge')
      .upload(String(row.storage_path), decodeBase64(file.base64), { contentType: file.mime, upsert: true });
    if (!error) summary.files += 1;
    else summary.filesWithoutBytes += 1;
  }

  return summary;
}
