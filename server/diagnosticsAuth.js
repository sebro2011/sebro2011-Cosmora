/**
 * Who may make `/api/nova/diagnostics` spend money.
 *
 * The key-presence report (`GET /api/nova/diagnostics`) is public and free: it
 * only says whether an environment variable is set. The *probes* are not:
 *
 *   - `?probe=1` performs a real metadata call per provider;
 *   - `?chat=1` runs an actual completion through the chat handler, which spends
 *     provider tokens.
 *
 * Those used to be anonymous. The only brake was a 30 s in-process cooldown, so
 * any stranger could force one real completion per instance per 30 s — a cold
 * start reset it, and a fleet multiplied it. Diagnosing a deployment is an
 * operator action, so it now uses the same credentials as the Guardian routes:
 * `GUARDIAN_ADMIN_TOKEN` (admin) or `CRON_SECRET` (scheduled checks).
 *
 * Plain JS on purpose: `api/nova/diagnostics.js` is deployed as an unbundled
 * Vercel function, so every module it imports must be loadable as JS.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * @typedef {object} DiagnosticsAuthResult
 * @property {boolean} ok
 * @property {200 | 401 | 403 | 503} status
 * @property {string} code
 * @property {string} message
 */

/** Constant-time compare that does not leak the expected length. */
function constantTimeEquals(a, b) {
  if (!a || !b) return false;
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return timingSafeEqual(left, right) && a.length === b.length;
}

/** @param {Record<string, unknown>} headers */
function presentedToken(headers) {
  const authorization = headers.authorization ?? headers.Authorization;
  if (typeof authorization === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match) return match[1].trim();
  }
  for (const name of ['x-guardian-token', 'x-cron-secret']) {
    const value = headers[name];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

const LOCKED =
  /** @type {DiagnosticsAuthResult} */ ({
    ok: false,
    status: 403,
    code: 'DIAGNOSTICS_PROBE_LOCKED',
    message:
      'Provider probing is disabled: neither GUARDIAN_ADMIN_TOKEN nor CRON_SECRET is configured. ' +
      'The key-presence report is still available without ?probe=1&chat=1.',
  });

/**
 * @param {Record<string, unknown>} headers
 * @param {Record<string, string | undefined>} [env]
 * @returns {DiagnosticsAuthResult}
 */
export function authorizeDiagnosticsProbe(headers, env = process.env) {
  const adminToken = String(env?.GUARDIAN_ADMIN_TOKEN ?? '').trim();
  const cronSecret = String(env?.CRON_SECRET ?? '').trim();
  if (!adminToken && !cronSecret) return LOCKED;

  const presented = presentedToken(headers ?? {});
  if (!presented) {
    return {
      ok: false,
      status: 401,
      code: 'DIAGNOSTICS_UNAUTHORIZED',
      message: 'Probing requires the GUARDIAN_ADMIN_TOKEN bearer token (or the CRON_SECRET).',
    };
  }

  if (adminToken && constantTimeEquals(presented, adminToken)) {
    return { ok: true, status: 200, code: 'OK', message: 'Administrator token accepted.' };
  }
  if (cronSecret && constantTimeEquals(presented, cronSecret)) {
    return { ok: true, status: 200, code: 'OK', message: 'Schedule secret accepted.' };
  }
  return {
    ok: false,
    status: 401,
    code: 'DIAGNOSTICS_UNAUTHORIZED',
    message: 'Probing requires the GUARDIAN_ADMIN_TOKEN bearer token (or the CRON_SECRET).',
  };
}

/**
 * True when a request asked for work that costs provider tokens.
 * @param {Record<string, unknown> | undefined} query
 */
export function wantsPaidProbe(query) {
  const flag = (value) => value === '1' || value === 'true';
  return flag(query?.probe) || flag(query?.chat);
}
