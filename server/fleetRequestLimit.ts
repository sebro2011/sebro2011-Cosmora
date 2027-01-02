/**
 * Fleet-aware per-client limits for the routes that cost real money.
 *
 * `server/requestRateLimit.ts` keeps its counters in a process-local `Map`. On a
 * single container that is a per-IP limit; on Vercel every function instance —
 * and every cold start — gets its own empty map, so "15 NOVA chat requests per
 * IP per minute" was really "15 per warm instance per minute", which a client
 * can refresh by waiting for a cold start or by landing on another instance.
 *
 * This middleware puts the same limit in the store that already exists for
 * fleet-wide budgets (`server/guardian/rateLimit.ts` + `store.ts`): an atomic
 * `increment` on a fixed window, shared by every instance that is configured
 * with the Guardian's service-role credentials.
 *
 * Honesty rules, because a limiter that silently does nothing is worse than no
 * limiter:
 *  - every response carries `RateLimit-Scope: fleet` or `instance`, so an
 *    operator can see which one is in force;
 *  - `describe()` reports the same thing at boot;
 *  - when the store is unreachable the request is allowed (fail open) and the
 *    response says `RateLimit-Scope: degraded` — it never claims to have
 *    enforced something it did not.
 *
 * The in-process limiter stays in front of this one: it is free, it protects a
 * single instance even when the store is down, and it gives the fast 429.
 */
import type { GuardianStore } from './guardian/types.ts';
import { createGuardianStore } from './guardian/store.ts';
import { createFleetRateLimiter, type RateLimitRule } from './guardian/rateLimit.ts';
import { clientKey, type RateLimitedRequest, type RateLimitedResponse } from './requestRateLimit.ts';

export type RateLimitScope = 'fleet' | 'instance' | 'degraded';

export interface FleetRequestLimitOptions {
  /** Namespace for the bucket, e.g. `nova-chat`. */
  keyPrefix: string;
  rule: RateLimitRule;
  code?: string;
  message?: string;
  /** Test seam: a store instead of the environment-selected one. */
  store?: GuardianStore;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export interface FleetRequestLimiterDescription {
  keyPrefix: string;
  durable: boolean;
  reason: string;
  limit: number;
  windowMs: number;
  missing: string[];
}

export interface FleetRequestLimiter {
  (req: RateLimitedRequest, res: RateLimitedResponse, next: () => void): Promise<unknown>;
  describe(): FleetRequestLimiterDescription;
}

/** A store that persists across instances describes itself as `postgres`. */
export function isDurableStore(store: GuardianStore): boolean {
  const describe = (store as { describe?: () => Record<string, unknown> }).describe;
  if (typeof describe !== 'function') return false;
  try {
    return describe.call(store).kind === 'postgres';
  } catch {
    return false;
  }
}

export function createFleetRequestLimiter(options: FleetRequestLimitOptions): FleetRequestLimiter {
  const now = options.now ?? Date.now;
  const selection = options.store
    ? { store: options.store, reason: 'Injected store (test or custom wiring).', missing: [] as string[] }
    : createGuardianStore(options.env ?? process.env, { now });
  const durable = isDurableStore(selection.store);
  const fleet = createFleetRateLimiter(selection.store, { now, prefix: 'request' });

  const limiter = (async (
    req: RateLimitedRequest,
    res: RateLimitedResponse,
    next: () => void,
  ): Promise<unknown> => {
    let scope: RateLimitScope = durable ? 'fleet' : 'instance';
    try {
      const decision = await fleet.check(`${options.keyPrefix}:ip:${clientKey(req)}`, options.rule);
      if (decision.degraded) scope = 'degraded';
      const resetSeconds = Math.max(1, Math.ceil((decision.resetAt - now()) / 1000));
      res.setHeader('RateLimit-Limit', String(decision.limit));
      res.setHeader('RateLimit-Remaining', String(decision.remaining));
      res.setHeader('RateLimit-Reset', String(resetSeconds));
      res.setHeader('RateLimit-Scope', scope);
      if (!decision.allowed) {
        res.setHeader('Retry-After', String(resetSeconds));
        res.status(429).json({
          error: options.message || 'Too many requests. Please wait a moment and try again.',
          code: options.code || 'RATE_LIMITED',
        });
        return undefined;
      }
    } catch {
      // Defensive only: `check` already fails open and marks itself degraded.
      res.setHeader('RateLimit-Scope', 'degraded');
    }
    return next();
  }) as FleetRequestLimiter;

  limiter.describe = () => ({
    keyPrefix: options.keyPrefix,
    durable,
    reason: selection.reason,
    limit: options.rule.limit,
    windowMs: options.rule.windowMs,
    missing: selection.missing,
  });

  return limiter;
}

/** One boot-time line per limited family, so the real scope is never a guess. */
export function describeFleetLimiters(limiters: FleetRequestLimiter[]): string {
  return limiters
    .map((limiter) => {
      const info = limiter.describe();
      const scope = info.durable
        ? 'fleet-wide (Guardian store)'
        : `instance-local (${info.reason})`;
      return `[RateLimit] ${info.keyPrefix}: ${info.limit}/${Math.round(info.windowMs / 1000)}s per IP — ${scope}`;
    })
    .join('\n');
}
