/**
 * The one workspace data client: this browser.
 *
 * Cosmora is a device-only workspace. Conversations, projects, documents, tasks,
 * knowledge files and community posts all live in this browser's storage,
 * reached through `localSupabaseClient.ts` — a small Supabase-compatible adapter
 * that keeps the same table/query vocabulary the surfaces already speak, so the
 * UI did not need to be rewritten when the cloud data plane was removed.
 *
 * There is no sign-in, no session token and no server-side copy of anything. The
 * identity behind every row is `DEVICE_USER_ID`, created here, labelled "this
 * device" in the UI, and deleted with the data it owns.
 *
 * History: this module used to choose between a real `@supabase/supabase-js`
 * client (`/api/workspace/config` → PostgREST + Supabase Auth) and the local
 * adapter. Cloud storage was removed on request; anyone who still has rows in a
 * Supabase project can copy them into this device with
 * `node scripts/export-cloud-workspace.mjs` followed by the import action in
 * Profile → Data.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createLocalSupabaseClient, LOCAL_AUTH_STORAGE_KEY } from './localSupabaseClient';

let devicePromise: Promise<SupabaseClient> | null = null;

/** localStorage-backed session key; namespaced so it is easy to audit/clear. */
export const AUTH_STORAGE_KEY = LOCAL_AUTH_STORAGE_KEY;

/**
 * The device client: one instance per page, an explicit device identity, data in
 * this browser only.
 */
export async function getDeviceClient(): Promise<SupabaseClient> {
  if (devicePromise) return devicePromise;
  devicePromise = Promise.resolve(createLocalSupabaseClient(undefined, { deviceMode: true }));
  return devicePromise;
}

/**
 * The client a workspace surface should use. It is the device client — kept as a
 * separate name because chat, community and documents all await it and label the
 * mode they got.
 */
export function getWorkspaceClient(): Promise<SupabaseClient> {
  return getDeviceClient();
}

/** True when this client is the local device adapter. Always true now. */
export function isDeviceClient(client: SupabaseClient | null): boolean {
  return Boolean((client as { localOnly?: boolean } | null)?.localOnly);
}

/** Test/DI seam. */
export function resetWorkspaceClient(): void {
  devicePromise = null;
}
