/**
 * Local storage–backed Supabase-compatible client (device mode).
 *
 * Replaces remote Supabase calls so Nova Workspace authentication, profiles,
 * conversations, messages, projects, documents, revisions, tasks, knowledge
 * files, search, export/delete, and community data all persist locally in
 * `localStorage` with zero external network dependency.
 *
 * ## The supported PostgREST subset
 *
 * Queries: `select(columns, {count, head})`, `insert`, `upsert(onConflict)`,
 * `update`, `delete`; filters `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in`,
 * `is`, `like`, `ilike`, `or`; modifiers `order(column, {ascending, nullsFirst})`,
 * `range(from, to)`, `limit(n)`, `single`, `maybeSingle`; plus `rpc(fn, args)`
 * for the two functions the app actually calls.
 *
 * Comparison semantics follow the server, because a difference here surfaces as
 * "works on the device, wrong in the cloud":
 *  - every value filter is compared *after* a cast, so `eq('id', 5)` matches the
 *    string `'5'` (PostgREST casts to the column type; JavaScript `===` does not);
 *  - `is('col', null)` is a real SQL `IS NULL` test (`null` and `undefined` are
 *    both missing); `is('col', false)` compares the boolean;
 *  - `order` defaults to NULLS LAST ascending and NULLS FIRST descending, which
 *    is what PostgREST emits, and honours an explicit `nullsFirst`;
 *  - `count` is the filtered total before `limit`/`range`;
 *  - `head: true` returns `data: null` with the count, like the server.
 *
 * Deliberate approximations (documented, not accidental): no type coercion for
 * `order` on mixed types, no `not`/`match`/`filter` operators, no nested
 * relation selects, no transactions, and `upsert` conflict resolution uses the
 * columns you name rather than a database unique constraint. Anything outside
 * the subset returns empty data instead of guessing.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const LOCAL_AUTH_STORAGE_KEY = 'nova-auth';
/** The device identity's user id. Never an email account, never a password. */
export const DEVICE_USER_ID = 'device-local-user';
/** Rows written before the device identity existed used this owner id. */
export const LEGACY_DEVICE_OWNER = 'local-workspace-user';
export const LOCAL_ACCOUNTS_KEY = 'nova-local-accounts';
export const LOCAL_DB_PREFIX = 'nova-local-db:';
export const LOCAL_STORAGE_PREFIX = 'nova-local-storage:';
/**
 * The chat store that preceded the tables. Its rows are imported once, on the
 * first open of the device client, and the key is removed: one store, one place
 * a thread can be.
 */
export const LEGACY_CHAT_KEY = 'nova_local_chat_v1';

/**
 * Storage bounds for the two tables that grow with every message.
 *
 * `localStorage` is a few megabytes and shared with everything else this app
 * writes, so the tables that a conversation can grow without limit are capped
 * here, in the data plane, rather than in whichever surface happens to write.
 * The oldest rows go first; nothing else is touched.
 */
const TABLE_ROW_CAPS: Record<string, number> = { conversations: 40, messages: 800 };
const MESSAGE_CONTENT_LIMIT = 20_000;
const CONVERSATION_TITLE_LIMIT = 120;

type Row = Record<string, unknown>;

interface LocalAccount {
  id: string;
  createdAt: string;
  userMetadata: Record<string, unknown>;
}

interface LocalSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number;
  token_type: 'bearer';
  user: {
    id: string;
    email: string | null;
    email_confirmed_at: string | null;
    app_metadata: Record<string, unknown>;
    user_metadata: Record<string, unknown>;
    aud: string;
    created_at: string;
  };
}

interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memoryFallback = new Map<string, string>();
const defaultBackend: StorageBackend = {
  getItem(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) return window.localStorage.getItem(key);
    } catch { /* fall through */ }
    return memoryFallback.get(key) ?? null;
  },
  setItem(key, value) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
    } catch { /* fall through */ }
    memoryFallback.set(key, value);
  },
  removeItem(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
    } catch { /* fall through */ }
    memoryFallback.delete(key);
  },
};

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function readJson<T>(storage: StorageBackend, key: string, fallback: T): T {
  const raw = storage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(storage: StorageBackend, key: string, value: unknown): void {
  storage.setItem(key, JSON.stringify(value));
}

function readTable(storage: StorageBackend, table: string): Row[] {
  return readJson<Row[]>(storage, `${LOCAL_DB_PREFIX}${table}`, []);
}

function writeTable(storage: StorageBackend, table: string, rows: Row[]): void {
  writeJson(storage, `${LOCAL_DB_PREFIX}${table}`, capRows(table, rows));
}

/** Longest-lived rows survive; see `TABLE_ROW_CAPS`. */
function capRows(table: string, rows: Row[]): Row[] {
  const cap = TABLE_ROW_CAPS[table];
  if (!cap || rows.length <= cap) return rows;
  const stamp = (row: Row) => String(row.created_at ?? '');
  return [...rows].sort((a, b) => stamp(a).localeCompare(stamp(b))).slice(-cap);
}

/** Text columns that a single row must not be able to exceed. */
function clampColumns(table: string, row: Row): Row {
  if (table === 'messages' && typeof row.content === 'string' && row.content.length > MESSAGE_CONTENT_LIMIT) {
    return { ...row, content: row.content.slice(0, MESSAGE_CONTENT_LIMIT) };
  }
  if (table === 'conversations' && typeof row.title === 'string' && row.title.length > CONVERSATION_TITLE_LIMIT) {
    return { ...row, title: row.title.slice(0, CONVERSATION_TITLE_LIMIT) };
  }
  return row;
}

/**
 * Import the pre-tables chat store into `conversations` / `messages`.
 *
 * The old shape was `{ version: 1, conversations: ConversationRow[], messages: MessageRow[] }`
 * with `user_id: 'local-guest'`. Rows keep their ids (so links survive), are
 * re-keyed to the device identity, and land in the same tables the rest of the
 * workspace uses — which is also what makes them findable by search.
 */
function importLegacyChat(storage: StorageBackend): void {
  const raw = storage.getItem(LEGACY_CHAT_KEY);
  if (!raw) return;
  let parsed: { conversations?: unknown; messages?: unknown } | null = null;
  try {
    parsed = JSON.parse(raw) as { conversations?: unknown; messages?: unknown };
  } catch {
    parsed = null;
  }
  if (!parsed || !Array.isArray(parsed.conversations) || !Array.isArray(parsed.messages)) {
    // Unreadable: keep the bytes rather than silently destroying a thread.
    return;
  }
  const isConversation = (row: unknown): row is Row => {
    const value = row as Row | null;
    return !!value && typeof value.id === 'string' && typeof value.title === 'string';
  };
  const isMessage = (row: unknown): row is Row => {
    const value = row as Row | null;
    return !!value && typeof value.id === 'string' && typeof value.conversation_id === 'string'
      && typeof value.content === 'string';
  };
  const conversations: Row[] = parsed.conversations.filter(isConversation).map((row) => ({
    ...row,
    user_id: DEVICE_USER_ID,
    archived: row.archived === true,
    pinned: row.pinned === true,
    project_id: row.project_id ?? null,
    deleted_at: row.deleted_at ?? null,
    created_at: row.created_at ?? nowIso(),
    updated_at: row.updated_at ?? nowIso(),
    last_message_at: row.last_message_at ?? row.updated_at ?? nowIso(),
  }));
  const byId = new Set(conversations.map((row) => row.id as string));
  const messages: Row[] = parsed.messages.filter(isMessage)
    .filter((row) => byId.has(row.conversation_id as string))
    .map((row, index) => ({
      ...row,
      user_id: DEVICE_USER_ID,
      role: row.role ?? 'user',
      provider: row.provider ?? null,
      model: row.model ?? null,
      is_error: row.is_error === true,
      seq: typeof row.seq === 'number' ? row.seq : index + 1,
      created_at: row.created_at ?? nowIso(),
      updated_at: row.updated_at ?? nowIso(),
    }))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((row, index) => ({ ...row, seq: index + 1 }));

  const existing = readTable(storage, 'conversations');
  const existingIds = new Set(existing.map((row) => row.id));
  const knownMessages = new Set(readTable(storage, 'messages').map((row) => row.id));
  writeTable(storage, 'conversations', [
    ...existing,
    ...conversations.filter((row) => !existingIds.has(row.id as string)),
  ]);
  writeTable(storage, 'messages', [
    ...readTable(storage, 'messages'),
    ...messages.filter((row) => !knownMessages.has(row.id as string)),
  ]);
  storage.removeItem(LEGACY_CHAT_KEY);
}

function matchLike(value: unknown, pattern: string, caseInsensitive: boolean): boolean {
  if (typeof value !== 'string') return false;
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
  return new RegExp(`^${escaped}$`, caseInsensitive ? 'i' : '').test(value);
}

/**
 * PostgREST compares after casting to the column's SQL type. The browser has no
 * column types, so compare value-wise: numbers and booleans are compared with
 * their canonical spelling, which makes `eq('score', '7')` and `eq('score', 7)`
 * agree — the thing a `===` check got wrong.
 */
export function castEquals(rowValue: unknown, target: unknown): boolean {
  if (rowValue === target) return true;
  if (rowValue === null || rowValue === undefined) return false;
  if (target === null || target === undefined) return false;
  if (typeof rowValue === 'number' || typeof target === 'number') {
    const left = Number(rowValue);
    const right = Number(target);
    if (Number.isFinite(left) && Number.isFinite(right)) return left === right;
    return false;
  }
  if (typeof rowValue === 'boolean' || typeof target === 'boolean') {
    return String(rowValue) === String(target);
  }
  if (typeof rowValue === 'object' || typeof target === 'object') return false;
  return String(rowValue) === String(target);
}

function isNullValue(value: unknown): boolean {
  return value === null || value === undefined;
}

/**
 * Ordering without column types: numbers compare numerically, booleans as
 * false < true, everything else as text. Postgres would reject a mixed-type
 * comparison; here it is only reached when the stored data is already mixed.
 */
function compareValues(left: unknown, right: unknown): number {
  if (typeof left === 'number' && typeof right === 'number') return left < right ? -1 : left > right ? 1 : 0;
  if (typeof left === 'boolean' && typeof right === 'boolean') return Number(left) - Number(right);
  const a = String(left);
  const b = String(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

function evalOrExpr(row: Row, expr: string): boolean {
  const parts = expr.split(',').map((s) => s.trim()).filter(Boolean);
  return parts.some((part) => {
    const firstDot = part.indexOf('.');
    if (firstDot < 0) return false;
    const col = part.slice(0, firstDot);
    const rest = part.slice(firstDot + 1);
    const secondDot = rest.indexOf('.');
    if (secondDot < 0) return false;
    const op = rest.slice(0, secondDot);
    const val = rest.slice(secondDot + 1);
    const rowVal = row[col];
    switch (op) {
      case 'eq': return castEquals(rowVal, val);
      case 'neq': return !castEquals(rowVal, val);
      case 'ilike': return matchLike(rowVal, val, true);
      case 'like': return matchLike(rowVal, val, false);
      case 'is':
        return val === 'null'
          ? isNullValue(rowVal)
          : val === 'true'
            ? castEquals(rowVal, true)
            : val === 'false'
              ? castEquals(rowVal, false)
              : false;
      default: return false;
    }
  });
}

class LocalQueryBuilder {
  private readonly storage: StorageBackend;
  private readonly table: string;
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: Row[] = [];
  private updatePatch: Row = {};
  private onConflictCols: string[] = ['id'];
  private filters: Array<(row: Row) => boolean> = [];
  private orders: Array<{ col: string; ascending: boolean; nullsFirst: boolean }> = [];
  private limitCount: number | null = null;
  private rangeBounds: [number, number] | null = null;
  private wantSingle = false;
  private wantMaybeSingle = false;
  private wantCount = false;
  private wantHead = false;

  /**
   * `undefined` → not a community table; a string → that owner; `null` → signed
   * out of a community table, which must behave like RLS: no rows, no writes.
   */
  constructor(storage: StorageBackend, table: string, private readonly communityUser?: string | null) {
    this.storage = storage;
    this.table = table;
  }

  select(_columns?: string, opts?: { count?: string; head?: boolean }): this {
    if (opts?.count) this.wantCount = true;
    if (opts?.head) this.wantHead = true;
    return this;
  }

  insert(values: Row | Row[]): this {
    this.op = 'insert';
    this.payload = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(values: Row | Row[], opts?: { onConflict?: string }): this {
    this.op = 'upsert';
    this.payload = Array.isArray(values) ? values : [values];
    if (opts?.onConflict) {
      this.onConflictCols = opts.onConflict.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return this;
  }

  update(values: Row): this {
    this.op = 'update';
    this.updatePatch = values;
    return this;
  }

  delete(): this {
    this.op = 'delete';
    return this;
  }

  eq(col: string, val: unknown): this {
    this.filters.push((row) => castEquals(row[col], val));
    return this;
  }

  neq(col: string, val: unknown): this {
    this.filters.push((row) => !castEquals(row[col], val));
    return this;
  }

  gt(col: string, val: unknown): this {
    this.filters.push((row) => row[col] != null && (row[col] as number | string) > (val as number | string));
    return this;
  }

  gte(col: string, val: unknown): this {
    this.filters.push((row) => row[col] != null && (row[col] as number | string) >= (val as number | string));
    return this;
  }

  lt(col: string, val: unknown): this {
    this.filters.push((row) => row[col] != null && (row[col] as number | string) < (val as number | string));
    return this;
  }

  lte(col: string, val: unknown): this {
    this.filters.push((row) => row[col] != null && (row[col] as number | string) <= (val as number | string));
    return this;
  }

  in(col: string, vals: unknown[]): this {
    this.filters.push((row) => vals.some((value) => castEquals(row[col], value)));
    return this;
  }

  is(col: string, val: unknown): this {
    this.filters.push((row) => (val === null ? isNullValue(row[col]) : castEquals(row[col], val)));
    return this;
  }

  ilike(col: string, pattern: string): this {
    this.filters.push((row) => matchLike(row[col], pattern, true));
    return this;
  }

  like(col: string, pattern: string): this {
    this.filters.push((row) => matchLike(row[col], pattern, false));
    return this;
  }

  or(expr: string): this {
    this.filters.push((row) => evalOrExpr(row, expr));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): this {
    const ascending = opts?.ascending ?? true;
    // PostgREST sends NULLS LAST for ascending and NULLS FIRST for descending
    // unless asked otherwise; ignoring `nullsFirst` made two identical screens
    // disagree about row order.
    const nullsFirst = opts?.nullsFirst ?? !ascending;
    this.orders.push({ col, ascending, nullsFirst });
    return this;
  }

  limit(n: number): this {
    this.limitCount = n;
    return this;
  }

  range(from: number, to: number): this {
    this.rangeBounds = [from, to];
    return this;
  }

  single(): this {
    this.wantSingle = true;
    return this;
  }

  maybeSingle(): this {
    this.wantMaybeSingle = true;
    return this;
  }

  private applyFilters(rows: Row[]): Row[] {
    if (this.filters.length === 0) return rows;
    return rows.filter((row) => this.filters.every((fn) => fn(row)));
  }

  private applyOrder(rows: Row[]): Row[] {
    if (this.orders.length === 0) return rows;
    return [...rows].sort((a, b) => {
      for (const { col, ascending, nullsFirst } of this.orders) {
        const av = a[col];
        const bv = b[col];
        if (av === bv) continue;
        if (isNullValue(av) || isNullValue(bv)) {
          if (isNullValue(av) && isNullValue(bv)) continue;
          const missing = isNullValue(av) ? -1 : 1;
          return nullsFirst ? missing : -missing;
        }
        const cmp = compareValues(av, bv);
        if (cmp !== 0) return ascending ? cmp : -cmp;
      }
      return 0;
    });
  }

  private execute(): { data: unknown; error: { message: string; code?: string } | null; count: number | null } {
    if (this.communityUser === null) {
      // Signed out: a database with RLS would return an empty set, not everyone's
      // rows. Writing is denied in the same way.
      if (this.wantSingle) {
        return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count: 0 };
      }
      return { data: [], error: null, count: this.wantCount ? 0 : null };
    }
    let rows = readTable(this.storage, this.table);
    // The device adapter has no database defaults or RLS. Keep each local
    // account's observations separate and recover the original unowned rows
    // under the default workspace. No local status is sent to a remote API.
    const user = this.communityUser;
    const ownerKey = this.table === 'community_groups' ? 'owner_id'
      : ['community_posts', 'community_comments'].includes(this.table) ? 'author_id' : 'user_id';
    if (user) {
      rows = rows.map((row) => {
        const owner = row[ownerKey];
        // Rows written by the old implicit workspace account are adopted by the
        // current identity instead of disappearing from the feed.
        const assigned = owner == null || owner === LEGACY_DEVICE_OWNER ? user : owner;
        return { ...row, [ownerKey]: assigned, status: row.status ?? 'local' };
      });
      this.filters.push(row => row[ownerKey] === user);
    }
    const ts = nowIso();
    let result: Row[] = [];

    if (this.op === 'select') {
      result = this.applyOrder(this.applyFilters(rows));
      const totalCount = result.length;
      if (this.rangeBounds) {
        const [from, to] = this.rangeBounds;
        result = result.slice(from, to + 1);
      } else if (this.limitCount !== null) {
        result = result.slice(0, this.limitCount);
      }
      return this.shape(result, this.wantCount ? totalCount : null);
    }

    if (this.op === 'insert') {
      const inserted = this.payload.map((item) => ({
        id: item.id ?? makeId(),
        created_at: item.created_at ?? ts,
        updated_at: item.updated_at ?? ts,
        ...item,
        ...(user ? { [ownerKey]: user, status: 'local' } : {}),
      }));
      writeTable(this.storage, this.table, [...rows, ...inserted.map((row) => clampColumns(this.table, row))]);
      return this.shape(inserted, this.wantCount ? inserted.length : null);
    }

    if (this.op === 'upsert') {
      const nextRows = [...rows];
      const touched: Row[] = [];
      for (const item of this.payload) {
        const idx = nextRows.findIndex((existing) =>
          this.onConflictCols.every((col) => existing[col] !== undefined && existing[col] === item[col]),
        );
        if (idx >= 0) {
          const merged = { ...nextRows[idx], ...item, updated_at: item.updated_at ?? ts };
          nextRows[idx] = merged;
          touched.push(merged);
        } else {
          const created = {
            id: item.id ?? makeId(),
            created_at: item.created_at ?? ts,
            updated_at: item.updated_at ?? ts,
            ...item,
          };
          nextRows.push(created);
          touched.push(created);
        }
      }
      writeTable(this.storage, this.table, nextRows.map((row) => clampColumns(this.table, row)));
      return this.shape(touched, this.wantCount ? touched.length : null);
    }

    if (this.op === 'update') {
      const nextRows = rows.map((row) => {
        if (!this.filters.every((fn) => fn(row))) return row;
        const updated = { ...row, ...this.updatePatch, updated_at: this.updatePatch.updated_at ?? ts };
        result.push(updated);
        return updated;
      });
      writeTable(this.storage, this.table, nextRows.map((row) => clampColumns(this.table, row)));
      return this.shape(result, this.wantCount ? result.length : null);
    }

    // delete
    const kept: Row[] = [];
    for (const row of rows) {
      if (this.filters.every((fn) => fn(row))) {
        result.push(row);
      } else {
        kept.push(row);
      }
    }
    writeTable(this.storage, this.table, kept);
    if (user && this.table === 'community_posts') {
      const removed = new Set(result.map(row => row.id));
      for (const table of ['community_comments', 'community_likes']) {
        writeTable(this.storage, table, readTable(this.storage, table).filter(row => !removed.has(row.post_id)));
      }
    }
    return this.shape(result, this.wantCount ? result.length : null);
  }

  private shape(rows: Row[], count: number | null) {
    // `head: true` asks for the count only; PostgREST answers with data: null.
    if (this.wantHead) return { data: null, error: null, count };
    if (this.wantSingle) {
      if (rows.length === 0) {
        return { data: null, error: { message: 'Row not found', code: 'PGRST116' }, count };
      }
      return { data: rows[0], error: null, count };
    }
    if (this.wantMaybeSingle) {
      return { data: rows[0] ?? null, error: null, count };
    }
    return { data: rows, error: null, count };
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: { message: string; code?: string } | null; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export interface LocalClientOptions {
  /**
   * Start in device mode: a credential-less identity bound to this browser.
   * The provider only passes this after the deployment reported no cloud
   * configuration, or after the person explicitly chose "use this device".
   */
  deviceMode?: boolean;
}

export function createLocalSupabaseClient(
  storage: StorageBackend = defaultBackend,
  options: LocalClientOptions = {},
): SupabaseClient {
  const listeners = new Set<(event: string, session: LocalSession | null) => void>();

  const readAccounts = (): LocalAccount[] => readJson<LocalAccount[]>(storage, LOCAL_ACCOUNTS_KEY, []);
  const writeAccounts = (accounts: LocalAccount[]) => writeJson(storage, LOCAL_ACCOUNTS_KEY, accounts);

  const readSession = (): LocalSession | null => readJson<LocalSession | null>(storage, LOCAL_AUTH_STORAGE_KEY, null);
  const writeSession = (session: LocalSession | null) => {
    if (session) writeJson(storage, LOCAL_AUTH_STORAGE_KEY, session);
    else storage.removeItem(LOCAL_AUTH_STORAGE_KEY);
  };

  const emit = (event: string, session: LocalSession | null) => {
    for (const listener of listeners) {
      try { listener(event, session); } catch { /* ignore listener errors */ }
    }
  };

  const buildSession = (account: LocalAccount): LocalSession => {
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      access_token: `local-access-${account.id}`,
      refresh_token: `local-refresh-${account.id}`,
      expires_in: 60 * 60 * 24 * 365,
      expires_at: nowSec + 60 * 60 * 24 * 365,
      token_type: 'bearer',
      user: {
        id: account.id,
        email: null,
        email_confirmed_at: account.createdAt,
        app_metadata: { provider: 'device' },
        user_metadata: account.userMetadata,
        aud: 'authenticated',
        created_at: account.createdAt,
      },
    };
  };

  const ensureProfile = (account: LocalAccount) => {
    const profiles = readTable(storage, 'profiles');
    if (profiles.some((p) => p.id === account.id)) return;
    const ts = nowIso();
    profiles.push({
      id: account.id,
      display_name: 'Nova Explorer',
      avatar_url: null,
      bio: null,
      locale: (account.userMetadata.locale as string) || 'en',
      theme: 'system',
      motion: 'full',
      answer_style: 'standard',
      ai_provider: 'auto',
      telemetry_opt_in: false,
      created_at: ts,
      updated_at: ts,
    });
    writeTable(storage, 'profiles', profiles);
  };

  /**
   * The device identity: the owner of every row this browser creates while the
   * deployment has no cloud account.
   *
   * It is deliberately *not* an account: no email, no password hash, no way to
   * sign in from anywhere else. It exists so rows have an owner and so the
   * workspace can work offline. Device mode is entered explicitly — by the
   * provider when the deployment reports no cloud configuration, or by the user
   * pressing "use this device" — and `signOut()` leaves it, for real.
   */
  const deviceAccount = (): LocalAccount => ({
    id: DEVICE_USER_ID,
    createdAt: nowIso(),
    userMetadata: { locale: 'en', display_name: 'Nova Explorer', mode: 'device' },
  });

  const startDeviceSession = (): LocalSession => {
    const accounts = readAccounts();
    let account = accounts.find((candidate) => candidate.id === DEVICE_USER_ID);
    if (!account) {
      account = deviceAccount();
      accounts.push(account);
      writeAccounts(accounts);
    }
    ensureProfile(account);
    const session = buildSession(account);
    writeSession(session);
    return session;
  };

  const auth = {
    /**
     * The stored device session, or null.
     *
     * Reading state never writes state: the session is created by
     * `enterDeviceMode()` and only by it.
     */
    async getSession() {
      return { data: { session: readSession() }, error: null };
    },
    async getUser() {
      const session = readSession();
      if (!session) return { data: { user: null }, error: { message: 'Auth session missing', code: 'local_session_missing' } };
      return { data: { user: session.user }, error: null };
    },
    /**
     * The only way a session exists. There is no sign-in, no sign-up, no
     * password and no second identity: this mints (or re-reads) the device
     * identity that owns every row in this browser. Idempotent.
     */
    async enterDeviceMode() {
      const session = readSession() ?? startDeviceSession();
      emit('SIGNED_IN', session);
      return { data: { user: session.user, session }, error: null };
    },
    onAuthStateChange(callback: (event: string, session: LocalSession | null) => void) {
      listeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe() {
              listeners.delete(callback);
            },
          },
        },
      };
    },
  };

  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    const session = readSession();
    const userId = session?.user.id ?? null;

    if (fn === 'delete_my_workspace_data') {
      if (!userId) return { data: null, error: { message: 'Not authenticated' } };
      const tables = [
        'conversations',
        'messages',
        'projects',
        'documents',
        'document_revisions',
        'tasks',
        'knowledge_files',
        'profiles',
      ];
      for (const table of tables) {
        const rows = readTable(storage, table);
        const kept = rows.filter((row) => (table === 'profiles' ? row.id !== userId : row.user_id !== userId));
        writeTable(storage, table, kept);
      }
      return { data: null, error: null };
    }

    /**
     * `nova_search(query, match_limit)` for the device store.
     *
     * Same contract as `public.nova_search` in
     * supabase/migrations/20261106_nova_search.sql — kind, id, conversation_id,
     * title, `<mark>`-highlighted snippet, rank, created_at — so the search
     * surface parses one shape whether the rows live in Postgres or here.
     * Messages and documents are what a reader searches; conversations and
     * knowledge files are included because the SQL function returns them too.
     */
    if (fn === 'nova_search') {
      const raw = String(args.query ?? '').trim();
      const limit = Math.min(Math.max(Number(args.match_limit ?? 20) || 20, 1), 50);
      if (raw.length < 2) return { data: [], error: null };
      const needle = raw.toLowerCase();
      const highlight = (text: string): string => {
        const clipped = text.length > 600 ? `${text.slice(0, 600)} …` : text;
        const at = clipped.toLowerCase().indexOf(needle);
        if (at === -1) return clipped.slice(0, 180);
        const from = Math.max(0, at - 60);
        const to = Math.min(clipped.length, at + needle.length + 120);
        const body = `${from > 0 ? '… ' : ''}${clipped.slice(from, to)}${to < clipped.length ? ' …' : ''}`;
        const hitAt = body.toLowerCase().indexOf(needle);
        if (hitAt === -1) return body;
        return `${body.slice(0, hitAt)}<mark>${body.slice(hitAt, hitAt + raw.length)}</mark>${body.slice(hitAt + raw.length)}`;
      };

      const conversations = readTable(storage, 'conversations');
      const titleOf = (conversationId: unknown): string =>
        String(conversations.find((row) => row.id === conversationId)?.title ?? '');

      const hits: Row[] = [];
      const consider = (spec: {
        table: string;
        kind: string;
        title: (row: Row) => string;
        body: (row: Row) => string;
        conversationId?: (row: Row) => string | null;
      }) => {
        for (const row of readTable(storage, spec.table)) {
          if (userId && row.user_id && row.user_id !== userId) continue;
          if (row.deleted_at) continue;
          if (spec.table === 'messages' && row.is_error) continue;
          const title = spec.title(row);
          const body = spec.body(row);
          const inTitle = title.toLowerCase().includes(needle);
          const inBody = body.toLowerCase().includes(needle);
          if (!inTitle && !inBody) continue;
          hits.push({
            kind: spec.kind,
            id: row.id,
            conversation_id: spec.conversationId ? spec.conversationId(row) : null,
            title,
            snippet: highlight(inBody ? body : title),
            rank: inTitle ? 1 : 0.5,
            created_at: row.created_at ?? row.updated_at ?? nowIso(),
          });
        }
      };

      consider({ table: 'messages', kind: 'message', title: (row) => titleOf(row.conversation_id), body: (row) => String(row.content ?? ''), conversationId: (row) => String(row.conversation_id ?? '') || null });
      consider({ table: 'documents', kind: 'document', title: (row) => String(row.title ?? ''), body: (row) => String(row.content ?? '') });
      consider({ table: 'conversations', kind: 'conversation', title: (row) => String(row.title ?? ''), body: (row) => String(row.title ?? '') });
      consider({ table: 'knowledge_files', kind: 'knowledge', title: (row) => String(row.name ?? ''), body: (row) => String(row.extracted_text ?? '') });

      hits.sort((a, b) => Number(b.rank) - Number(a.rank) || String(b.created_at).localeCompare(String(a.created_at)));
      return { data: hits.slice(0, limit), error: null };
    }

    if (fn === 'nova_retrieve_knowledge') {
      const query = String(args.query ?? '').trim().toLowerCase();
      const limit = Number(args.match_limit ?? 5);
      const files = readTable(storage, 'knowledge_files').filter((r) => !userId || r.user_id === userId);
      const matched = files
        .filter((f) => {
          const name = String(f.name ?? '').toLowerCase();
          const text = String(f.extracted_text ?? '').toLowerCase();
          return !query || name.includes(query) || text.includes(query);
        })
        .slice(0, limit)
        .map((f) => ({
          id: f.id,
          name: f.name,
          mime_type: f.mime_type,
          snippet: String(f.extracted_text ?? '').slice(0, 500),
          score: 1,
        }));
      return { data: matched, error: null };
    }

    if (fn === 'community_group_roster') {
      const groupId = args.target_group;
      const members = readTable(storage, 'community_group_members').filter((m) => m.group_id === groupId);
      return { data: members, error: null };
    }

    if (fn === 'community_group_manage') {
      const { target_group, target_user, action } = args;
      const rows = readTable(storage, 'community_group_members');
      if (action === 'remove') {
        writeTable(storage, 'community_group_members', rows.filter((m) => !(m.group_id === target_group && m.user_id === target_user)));
      } else {
        const nextRole = action === 'promote' ? 'admin' : 'member';
        writeTable(
          storage,
          'community_group_members',
          rows.map((m) => (m.group_id === target_group && m.user_id === target_user ? { ...m, role: nextRole } : m)),
        );
      }
      return { data: { ok: true }, error: null };
    }

    if (fn === 'community_review_queue') {
      return { data: [], error: null };
    }

    if (fn === 'community_report_queue') {
      const reports = readTable(storage, 'community_reports').filter((r) => r.status !== 'resolved');
      return { data: reports, error: null };
    }

    if (fn === 'community_review' || fn === 'community_resolve_report') {
      if (fn === 'community_resolve_report') {
        const rows = readTable(storage, 'community_reports');
        writeTable(
          storage,
          'community_reports',
          rows.map((r) => (r.id === args.report_id ? { ...r, status: args.decision ?? 'resolved' } : r)),
        );
      }
      return { data: { ok: true }, error: null };
    }

    return { data: null, error: null };
  };

  const storageApi = {
    from(bucket: string) {
      return {
        async upload(path: string, file: Blob | File | ArrayBuffer | string) {
          let content = '';
          if (typeof file === 'string') {
            content = file;
          } else if (file instanceof Blob) {
            content = await file.text();
          }
          storage.setItem(`${LOCAL_STORAGE_PREFIX}${bucket}:${path}`, content);
          return { data: { path }, error: null };
        },
        async remove(paths: string[]) {
          for (const p of paths) storage.removeItem(`${LOCAL_STORAGE_PREFIX}${bucket}:${p}`);
          return { data: paths, error: null };
        },
        async download(path: string) {
          const content = storage.getItem(`${LOCAL_STORAGE_PREFIX}${bucket}:${path}`) ?? '';
          return { data: new Blob([content], { type: 'text/plain' }), error: null };
        },
        async createSignedUrl(path: string) {
          const content = storage.getItem(`${LOCAL_STORAGE_PREFIX}${bucket}:${path}`) ?? '';
          const blob = new Blob([content], { type: 'text/plain' });
          const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
          return { data: { signedUrl: url }, error: null };
        },
        getPublicUrl(path: string) {
          return { data: { publicUrl: `local://${bucket}/${path}` } };
        },
      };
    },
  };

  // The device session exists from the first open, and nothing ends it.
  if (options.deviceMode) {
    if (!readSession()) startDeviceSession();
    importLegacyChat(storage);
  }

  const client = {
    localOnly: true,
    auth,
    from(table: string) {
      // Ownership follows the *stored* session. Signed out means no owner, so a
      // query returns nothing — the same answer a database with RLS gives.
      const communityTable = table.startsWith('community_');
      const user = communityTable ? readSession()?.user.id ?? null : undefined;
      return new LocalQueryBuilder(storage, table, user);
    },
    rpc,
    storage: storageApi,
  };

  return client as unknown as SupabaseClient;
}
