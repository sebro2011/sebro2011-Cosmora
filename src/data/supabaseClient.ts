/**
 * The one workspace data client.
 *
 * Two implementations, chosen by the deployment, never by guesswork:
 *
 *  - **Cloud**: when `GET /api/workspace/config` reports a Supabase URL and
 *    publishable key, this is the real `@supabase/supabase-js` client. Auth is
 *    Supabase Auth (PKCE, persisted session, magic links, password recovery),
 *    data is PostgREST with the SQL migrations in `supabase/` applied, and the
 *    bearer tokens it issues are the ones `server/workspaceChatAuth.ts` verifies
 *    — which is what makes the provider-backed NOVA chat path reachable.
 *
 *  - **Device**: when the deployment has no Supabase configuration, the
 *    localStorage adapter in `localSupabaseClient.ts` keeps everything on this
 *    browser. It is labelled device mode in the UI, it has no cloud account, and
 *    it cannot send email.
 *
 * History: this module used to return the localStorage adapter unconditionally,
 * so a correctly configured deployment still kept every message, project and
 * community post in one browser — and the server's Supabase Auth requirement
 * could never be satisfied, making the whole provider route dead code.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadCloudConfig } from './config';
import { createLocalSupabaseClient, LOCAL_AUTH_STORAGE_KEY } from './localSupabaseClient';

let clientPromise: Promise<SupabaseClient | null> | null = null;
let devicePromise: Promise<SupabaseClient> | null = null;

/** localStorage-backed session key for device mode; namespaced so it is easy to audit/clear. */
export const AUTH_STORAGE_KEY = LOCAL_AUTH_STORAGE_KEY;

/** Real Supabase client for a configured deployment, or null when unconfigured. */
export async function getCloudClient(): Promise<SupabaseClient | null> {
  if (clientPromise) return clientPromise;

  clientPromise = (async () => {
    const config = await loadCloudConfig();
    if (!config.enabled) return null;
    return createClient(config.url, config.publishableKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  })();

  return clientPromise;
}

/**
 * The device-mode client: one instance per page, an explicit device identity,
 * data in this browser only. Created on demand, never as a fallback for a
 * failed cloud call.
 */
export async function getDeviceClient(): Promise<SupabaseClient> {
  if (devicePromise) return devicePromise;
  devicePromise = Promise.resolve(createLocalSupabaseClient(undefined, { deviceMode: true }));
  return devicePromise;
}

/**
 * The client a workspace surface should use: cloud when the deployment is
 * configured, device otherwise. Surfaces that can work either way (community,
 * chat history) call this and label the mode they got.
 */
export async function getWorkspaceClient(): Promise<SupabaseClient> {
  const cloud = await getCloudClient();
  return cloud ?? getDeviceClient();
}

/** True when this client is the local device adapter (not Supabase). */
export function isDeviceClient(client: SupabaseClient | null): boolean {
  return Boolean((client as { localOnly?: boolean } | null)?.localOnly);
}

/** Test/DI seam. */
export function resetCloudClient(): void {
  clientPromise = null;
  devicePromise = null;
}
