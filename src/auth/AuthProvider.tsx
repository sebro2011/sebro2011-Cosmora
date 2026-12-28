/**
 * The device workspace provider.
 *
 * Cosmora has no accounts and no server-side copy of anything. This provider
 * therefore does exactly four things:
 *
 *   1. opens the one device client (`localSupabaseClient.ts`) on mount;
 *   2. binds the credential-less device identity and reads its `profiles` row;
 *   3. mirrors the browser's preferences into that row when they differ;
 *   4. exposes the actions the workspace still needs — profile edits, local
 *      history import/removal, export, delete-everything, and importing a
 *      Supabase export file (`scripts/export-cloud-workspace.mjs`).
 *
 * It never renders UI and never pretends: there is nothing to sign into, so
 * there is no signed-out state and no network probe.
 *
 * History: this used to probe `/api/workspace/config`, build a Supabase client,
 * track a PKCE session, run a sync engine over an account-scoped outbox and
 * expose sign-in / sign-up / password recovery. All of it was removed when cloud
 * storage was removed; `scripts/migrate-cloud-to-device.mjs` documents how the
 * rows of an old project are copied across once.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { getDeviceClient } from '../data/supabaseClient';
import { defaultStorage, type StorageLike } from '../data/deviceStorage';
import {
  conversationRepo,
  deleteMyWorkspaceData,
  exportWorkspace,
  messageRepo,
  profileRepo,
  toRepositoryError,
  type WorkspaceExport,
} from '../data/repositories';
import { preferenceDiff, readDevicePreferences } from '../data/preferences';
import {
  createBrowserDeps,
  importLegacyThread,
  localThreadCount,
  LEGACY_THREAD_KEY,
  type LegacyImportResult,
  type MigrationMarker,
} from '../data/legacyImport';
import { applyCloudExport, type CloudImportSummary } from '../data/cloudExport';
import type { ProfileRow } from '../data/types';

export type AuthStatus = 'loading' | 'ready';

export type AuthErrorCode = 'session-missing' | 'invalid-export' | 'unknown';

export interface AuthUser {
  id: string;
  /** Device identities have no address; the field stays for surfaces that show one. */
  email: string | null;
  emailConfirmed: boolean;
}

export type ActionResult<T = undefined> = { ok: true; value?: T } | { ok: false; code: AuthErrorCode };

export interface AuthContextValue {
  /** Always true: every build is a device build now. Kept for existing surfaces. */
  deviceOnly: true;
  status: AuthStatus;
  /** The device client, or null for the first frame before it is opened. */
  client: SupabaseClient | null;
  user: AuthUser | null;
  profile: ProfileRow | null;
  localThreadMessages: number;
  migration: MigrationMarker | null;
  updateProfile(patch: Partial<ProfileRow>): Promise<ActionResult>;
  refreshProfile(): Promise<void>;
  importLocalThread(): Promise<LegacyImportResult | { status: 'unavailable' }>;
  removeLocalThread(): void;
  exportData(): Promise<ActionResult<WorkspaceExport>>;
  deleteAllData(): Promise<ActionResult>;
  /** Copy a `cosmora-cloud-export` file into this device's tables. */
  importCloudExport(payload: unknown): Promise<ActionResult<CloudImportSummary>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  /** Test seam: replace storage (migration marker, preferences, legacy thread). */
  storage?: StorageLike;
  /**
   * Test seam: the client to open instead of the module's device client.
   *
   * Tests pass a device adapter pointed at an in-memory store (or one whose
   * `rpc` throws) to exercise failure paths. There is no cloud client to inject:
   * the type is the Supabase-compatible surface the device adapter implements.
   */
  client?: SupabaseClient;
}

export function AuthProvider({ children, storage, client: injectedClient }: AuthProviderProps) {
  const store = useMemo(() => storage ?? defaultStorage(), [storage]);

  const [status, setStatus] = useState<AuthStatus>('loading');
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [localThreadMessages, setLocalThreadMessages] = useState(0);
  const [migration, setMigration] = useState<MigrationMarker | null>(null);

  const mountedRef = useRef(true);
  const profileRef = useRef<ProfileRow | null>(null);
  profileRef.current = profile;

  const readMarker = useCallback((): MigrationMarker | null => {
    try {
      const raw = store.getItem('nova_migration_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as MigrationMarker;
      return typeof parsed?.conversationId === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }, [store]);

  /* ------------------------------------------------------------- bootstrap */

  useEffect(() => {
    mountedRef.current = true;

    const start = async () => {
      const deviceClient = injectedClient ?? (await getDeviceClient());
      if (!mountedRef.current) return;
      setClient(deviceClient);

      const authAdapter = deviceClient.auth as typeof deviceClient.auth & {
        deviceModeState?: () => 'active' | 'signed-out' | 'unset';
        enterDeviceMode?: () => Promise<unknown>;
      };
      // There is nothing to choose between any more: the device identity is the
      // workspace. `enterDeviceMode` is idempotent.
      if (authAdapter.enterDeviceMode) await authAdapter.enterDeviceMode();

      let session: Session | null = null;
      try {
        const { data } = await deviceClient.auth.getSession();
        session = (data.session as Session | null) ?? null;
      } catch {
        session = null;
      }
      if (!mountedRef.current) return;

      const nextUser: AuthUser = {
        id: session?.user.id ?? '',
        email: null,
        emailConfirmed: false,
      };
      if (!nextUser.id) {
        // The adapter failed to mint an identity: surface it instead of showing
        // an empty workspace that silently drops every write.
        setStatus('loading');
        return;
      }
      setUser(nextUser);

      const repo = profileRepo(deviceClient, { ownerId: nextUser.id });
      try {
        let row = await repo.get(nextUser.id);
        if (!row) row = await repo.create(nextUser.id);
        if (!mountedRef.current) return;
        setProfile(row);

        // Browser preferences win over a stale row (they are the live state).
        const diff = preferenceDiff(readDevicePreferences(store), row);
        if (Object.keys(diff).length > 0) {
          const updated = await repo.update(nextUser.id, diff, row.updated_at);
          if (mountedRef.current) {
            setProfile(updated ?? { ...row, ...diff, updated_at: new Date().toISOString() });
          }
        }
      } catch {
        // A profile read failure must not lock the workspace; surfaces fall back.
        if (mountedRef.current) setProfile(null);
      }
      if (mountedRef.current) setStatus('ready');
    };

    void start();

    return () => {
      mountedRef.current = false;
    };
  }, [injectedClient, store]);

  // Local thread + migration marker are read after mount so first paint never
  // touches storage.
  useEffect(() => {
    setLocalThreadMessages(localThreadCount(store));
    setMigration(readMarker());
  }, [readMarker, store, status]);

  /* ------------------------------------------------------------- actions */

  const updateProfile = useCallback(
    async (patch: Partial<ProfileRow>): Promise<ActionResult> => {
      if (!client || !user) return { ok: false, code: 'session-missing' };
      try {
        const currentProfile = profileRef.current;
        const repo = profileRepo(client, { ownerId: user.id });
        const updated = await repo.update(user.id, patch, currentProfile?.updated_at);
        if (mountedRef.current) {
          setProfile(
            updated ??
              (currentProfile
                ? { ...currentProfile, ...patch, updated_at: new Date().toISOString() }
                : null),
          );
        }
        return { ok: true };
      } catch (error) {
        const mapped = toRepositoryError(error);
        return { ok: false, code: mapped.code === 'unauthorised' ? 'session-missing' : 'unknown' };
      }
    },
    [client, user],
  );

  const refreshProfile = useCallback(async () => {
    if (!client || !user) return;
    try {
      const row = await profileRepo(client).get(user.id);
      if (mountedRef.current) setProfile(row);
    } catch {
      /* keep the previous profile; the UI shows the last known values */
    }
  }, [client, user]);

  const importLocalThread = useCallback(async (): Promise<LegacyImportResult | { status: 'unavailable' }> => {
    if (!client || !user) return { status: 'unavailable' };

    const repositoryWrites = { ownerId: user.id };
    const conversations = conversationRepo(client, repositoryWrites);
    const messages = messageRepo(client, repositoryWrites);

    const deps = createBrowserDeps({
      storage: store,
      async ensureConversation({ id, title, lastMessageAt }) {
        const existing = await conversations.get(id);
        if (existing) {
          if (existing.title !== title) await conversations.update(id, { title }, existing.updated_at);
          return;
        }
        // Insert with the client-generated id so a repeated import is idempotent.
        await conversations.create(user.id, { id, title, lastMessageAt });
      },
      async insertMessages(conversationId, list) {
        // Skip messages that already exist (retry after a partial failure).
        const written = await messages.countForConversation(conversationId);
        if (written >= list.length) return;
        for (const message of list.slice(written)) {
          await messages.create(user.id, {
            conversationId,
            role: message.role,
            content: message.content,
            createdAt: message.createdAt,
          });
        }
      },
      countMessages: (conversationId) => messages.countForConversation(conversationId),
    });

    const result = await importLegacyThread(deps);
    setMigration(readMarker());
    setLocalThreadMessages(localThreadCount(store));
    return result;
  }, [client, readMarker, store, user]);

  const removeLocalThread = useCallback(() => {
    try {
      store.removeItem(LEGACY_THREAD_KEY);
    } catch {
      /* storage blocked: nothing to remove */
    }
    setLocalThreadMessages(localThreadCount(store));
  }, [store]);

  const exportData = useCallback(async (): Promise<ActionResult<WorkspaceExport>> => {
    if (!client || !user) return { ok: false, code: 'session-missing' };
    try {
      return { ok: true, value: await exportWorkspace(client, user.id) };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }, [client, user]);

  const deleteAllData = useCallback(async (): Promise<ActionResult> => {
    if (!client || !user) return { ok: false, code: 'session-missing' };
    try {
      await deleteMyWorkspaceData(client);
      return { ok: true };
    } catch {
      return { ok: false, code: 'unknown' };
    }
  }, [client, user]);

  const importCloudExport = useCallback(
    async (payload: unknown): Promise<ActionResult<CloudImportSummary>> => {
      if (!client || !user) return { ok: false, code: 'session-missing' };
      try {
        const summary = await applyCloudExport(client, user.id, payload);
        await refreshProfile();
        return { ok: true, value: summary };
      } catch (error) {
        const { code } = error as { code?: string };
        return { ok: false, code: code === 'invalid-export' ? 'invalid-export' : 'unknown' };
      }
    },
    [client, refreshProfile, user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      deviceOnly: true,
      status,
      client,
      user,
      profile,
      localThreadMessages,
      migration,
      updateProfile,
      refreshProfile,
      importLocalThread,
      removeLocalThread,
      exportData,
      deleteAllData,
      importCloudExport,
    }),
    [
      status,
      client,
      user,
      profile,
      localThreadMessages,
      migration,
      updateProfile,
      refreshProfile,
      importLocalThread,
      removeLocalThread,
      exportData,
      deleteAllData,
      importCloudExport,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}

/** Convenience for components that only care whether they may show data. */
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
