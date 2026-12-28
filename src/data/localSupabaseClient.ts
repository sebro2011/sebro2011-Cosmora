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
/** Marks that this browser chose device mode, so the UI can say so honestly. */
export const LOCAL_DEVICE_MODE_KEY = 'nova-device-mode';
/** Rows written before the device identity existed used this owner id. */
export const LEGACY_DEVICE_OWNER = 'local-workspace-user';
export const LOCAL_ACCOUNTS_KEY = 'nova-local-accounts';
export const LOCAL_DB_PREFIX = 'nova-local-db:';
export const LOCAL_STORAGE_PREFIX = 'nova-local-storage:';

type Row = Record<string, unknown>;

interface LocalAccount {
  id: string;
  /** null for the device identity, which has no email and no password. */
  email: string | null;
  /** Empty for the device identity: there is no password to verify. */
  passwordHash: string;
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

/**
 * Local account passwords — salted PBKDF2-SHA256 via WebCrypto.
 *
 * What this replaced: a *salted-less* 64-bit FNV digest written as
 * `lhash_<hex>` to `localStorage`. Two equal passwords hashed identically, the
 * whole space was small enough to tabulate, and a rainbow table recovered any
 * password that appeared in one. It was also pointless, because the default
 * account's password was the literal string `local-workspace`.
 *
 * Rules now:
 *  - a fresh 16-byte random salt per account, 120 000 iterations, SHA-256;
 *  - the encoded digest records its algorithm so a future change can upgrade
 *    entries instead of locking people out;
 *  - `verifyPassword` still understands the legacy `lhash_` format exactly once,
 *    and the caller rewrites it (see `signInWithPassword`), so an old device
 *    keeps working without keeping the weak format;
 *  - when WebCrypto is unavailable, local accounts are refused with a clear
 *    error rather than silently downgraded to a weak digest.
 */
const PBKDF2_ITERATIONS = 120_000;
const PASSWORD_HASH_PREFIX = 'pbkdf2-sha256';
const LEGACY_HASH_PREFIX = 'lhash_';

export type LocalPasswordCheck = 'match' | 'mismatch' | 'legacy-match' | 'unavailable';

function subtleCrypto(): SubtleCrypto | null {
  const candidate = (globalThis as { crypto?: Crypto }).crypto;
  return candidate && candidate.subtle ? candidate.subtle : null;
}

function randomSalt(): Uint8Array {
  const bytes = new Uint8Array(16);
  const cryptoApi = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(value: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(value, 'base64'));
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const subtle = subtleCrypto();
  if (!subtle) throw new Error('local-auth-unavailable');
  const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** Salted PBKDF2 digest, e.g. `pbkdf2-sha256$120000$<salt>$<hash>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomSalt();
  const derived = await derive(password, salt, PBKDF2_ITERATIONS);
  return `${PASSWORD_HASH_PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(derived)}`;
}

/** The old unsaturated digest, kept only to upgrade existing devices. */
function legacyDigest(password: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < password.length; i++) {
    const c = password.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${LEGACY_HASH_PREFIX}${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function timingSafeStringEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<LocalPasswordCheck> {
  if (!stored) return 'mismatch';
  if (stored.startsWith(LEGACY_HASH_PREFIX)) {
    return timingSafeStringEquals(legacyDigest(password), stored) ? 'legacy-match' : 'mismatch';
  }
  const [algorithm, iterationsRaw, saltRaw, digestRaw] = stored.split('$');
  if (algorithm !== PASSWORD_HASH_PREFIX || !iterationsRaw || !saltRaw || !digestRaw) return 'mismatch';
  if (!subtleCrypto()) return 'unavailable';
  try {
    const derived = await derive(password, fromBase64(saltRaw), Number(iterationsRaw));
    return timingSafeStringEquals(toBase64(derived), digestRaw) ? 'match' : 'mismatch';
  } catch {
    return 'unavailable';
  }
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
  writeJson(storage, `${LOCAL_DB_PREFIX}${table}`, rows);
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
      writeTable(this.storage, this.table, [...rows, ...inserted]);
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
      writeTable(this.storage, this.table, nextRows);
      return this.shape(touched, this.wantCount ? touched.length : null);
    }

    if (this.op === 'update') {
      const nextRows = rows.map((row) => {
        if (!this.filters.every((fn) => fn(row))) return row;
        const updated = { ...row, ...this.updatePatch, updated_at: this.updatePatch.updated_at ?? ts };
        result.push(updated);
        return updated;
      });
      writeTable(this.storage, this.table, nextRows);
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
        email: account.email,
        email_confirmed_at: account.createdAt,
        app_metadata: { provider: account.passwordHash ? 'local' : 'device' },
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
      display_name: account.email ? account.email.split('@')[0] : 'Nova Explorer',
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
    email: null,
    passwordHash: '',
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
     * The stored session, or null.
     *
     * This used to *create* a workspace account on first read, so `signOut()`
     * was undone by the next `getSession()` and the workspace could never be
     * signed out. Reading state must not write state.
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
     * Explicit device mode. Idempotent, and the only way a device session is
     * created — never as a side effect of reading auth state.
     */
    async enterDeviceMode() {
      const session = readSession() ?? startDeviceSession();
      storage.setItem(LOCAL_DEVICE_MODE_KEY, '1');
      emit('SIGNED_IN', session);
      return { data: { user: session.user, session }, error: null };
    },
    /** True while a device (not account) session is active. */
    isDeviceMode() {
      const session = readSession();
      return Boolean(session && session.user.app_metadata?.provider === 'device');
    },
    /**
     * Whether device mode has ever been used here: `unset` (first visit — the
     * provider may enter it), `active` (a device session exists) or
     * `signed-out` (someone signed out on purpose — do not re-enter silently).
     */
    deviceModeState(): 'active' | 'signed-out' | 'unset' {
      if (readSession()) return 'active';
      const marker = storage.getItem(LOCAL_DEVICE_MODE_KEY);
      if (marker === '0' || marker === '1') return 'signed-out';
      return 'unset';
    },
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const norm = email.trim().toLowerCase();
      const accounts = readAccounts();
      const account = accounts.find((a) => a.email === norm && a.passwordHash);
      if (!account) {
        return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      }
      const check = await verifyPassword(password, account.passwordHash);
      if (check === 'unavailable') {
        return {
          data: { user: null, session: null },
          error: { message: 'This browser cannot hash passwords (WebCrypto unavailable), so local sign-in is disabled.' },
        };
      }
      if (check === 'mismatch') {
        return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      }
      if (check === 'legacy-match') {
        // One successful legacy sign-in upgrades the stored digest; the weak
        // 64-bit format never survives a login.
        try {
          account.passwordHash = await hashPassword(password);
          writeAccounts(accounts);
        } catch { /* keep the legacy digest rather than lock the account out */ }
      }
      ensureProfile(account);
      const session = buildSession(account);
      writeSession(session);
      emit('SIGNED_IN', session);
      return { data: { user: session.user, session }, error: null };
    },
    async signUp({
      email,
      password,
      options,
    }: {
      email: string;
      password: string;
      options?: { emailRedirectTo?: string; data?: Record<string, unknown> };
    }) {
      const norm = email.trim().toLowerCase();
      const accounts = readAccounts();
      if (accounts.some((a) => a.email === norm)) {
        return { data: { user: null, session: null }, error: { message: 'User already registered' } };
      }
      let passwordHash: string;
      try {
        passwordHash = await hashPassword(password);
      } catch {
        return {
          data: { user: null, session: null },
          error: { message: 'This browser cannot hash passwords (WebCrypto unavailable), so local accounts cannot be created.' },
        };
      }
      const account: LocalAccount = {
        id: makeId(),
        email: norm,
        passwordHash,
        createdAt: nowIso(),
        userMetadata: options?.data ?? {},
      };
      accounts.push(account);
      writeAccounts(accounts);
      ensureProfile(account);
      const session = buildSession(account);
      writeSession(session);
      emit('SIGNED_IN', session);
      return { data: { user: session.user, session }, error: null };
    },
    /**
     * Ends the session. Nothing re-creates it: `getSession()` returns null until
     * the person signs in again or explicitly re-enters device mode.
     */
    async signOut() {
      const previous = readSession();
      const wasDevice = previous?.user.app_metadata?.provider === 'device';
      writeSession(null);
      // Remember the decision: a reload must not silently sign the device back in.
      if (wasDevice) storage.setItem(LOCAL_DEVICE_MODE_KEY, '0');
      else storage.removeItem(LOCAL_DEVICE_MODE_KEY);
      emit('SIGNED_OUT', null);
      return { error: null, data: { mode: wasDevice ? 'device' : 'account' } };
    },
    /**
     * There is no mail server behind this client. Saying "sent" would be a lie,
     * so this reports the limitation as an error the panel can translate.
     */
    async resetPasswordForEmail(_email: string) {
      return {
        data: null,
        error: {
          message: 'email delivery is not available: this deployment stores accounts on this device only',
          code: 'local_no_email_delivery',
        },
      };
    },
    async updateUser({ password }: { password?: string }) {
      const session = readSession();
      if (!session) return { data: { user: null }, error: { message: 'Auth session missing' } };
      if (password) {
        const accounts = readAccounts();
        const account = accounts.find((a) => a.id === session.user.id);
        if (!account || !account.passwordHash) {
          return {
            data: { user: null },
            error: { message: 'This device identity has no password. Connect a cloud account to use a password.' },
          };
        }
        try {
          account.passwordHash = await hashPassword(password);
        } catch {
          return { data: { user: null }, error: { message: 'This browser cannot hash passwords (WebCrypto unavailable).' } };
        }
        writeAccounts(accounts);
      }
      return { data: { user: session.user }, error: null };
    },
    async resend() {
      return { data: null, error: { message: 'email delivery is not available on this device' } };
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

  // Device mode starts a session on first use, but never over an explicit
  // sign-out (marker '0'), so a reload cannot undo the decision.
  if (options.deviceMode && !readSession() && storage.getItem(LOCAL_DEVICE_MODE_KEY) !== '0') {
    startDeviceSession();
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
