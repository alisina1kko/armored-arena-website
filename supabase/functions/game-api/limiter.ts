/**
 * ARMORED ARENA — rate limiting primitives.
 *
 * WHY THIS FILE EXISTS (audit defect D-1 / blocker B1)
 *   The router used to fall back to `createMemoryRateLimiter()` *inside* the
 *   request handler. Because that expression ran per request, every request
 *   received a brand-new empty bucket and no limit was ever enforced in
 *   production (12 sequential wrong-password logins returned 401 twelve times).
 *
 *   Two things changed:
 *     1. The router's default limiter is now a module-level singleton.
 *     2. Production builds a Postgres-backed limiter so the budget is shared by
 *        every Edge isolate, not just the one that happens to serve the request.
 *
 * The storage contract is deliberately tiny (`RateLimitStore`) so the router can
 * be tested without Deno, a database or a network.
 */

export interface RateDecision {
  allowed: boolean;
  retryAfterSec: number;
}

export interface RateLimiter {
  /**
   * Record one hit for `key` and decide whether it is allowed.
   * Implementations may be asynchronous (database-backed); callers must await.
   */
  check(key: string, limit: number, windowMs: number): RateDecision | Promise<RateDecision>;
  /** Forget a key (used when a legitimate login succeeds). */
  reset?(key: string): void | Promise<void>;
}

/**
 * Atomic counter storage. `hit` must increment and read in ONE operation,
 * otherwise two concurrent requests can both read "7" and both be allowed.
 */
export interface RateLimitStore {
  hit(key: string, limit: number, windowSeconds: number): Promise<RateDecision>;
  reset(key: string): Promise<void>;
}

/**
 * In-memory fixed window.
 *
 * Scope: ONE isolate. It is a fallback (and the test double), never the
 * production budget — Edge isolates are created and destroyed independently,
 * so a memory counter cannot be the only control.
 */
export function createMemoryRateLimiter(): RateLimiter & { size(): number } {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function sweep(now: number) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return {
    check(key, limit, windowMs) {
      const now = Date.now();
      // Bound memory: drop expired buckets before inserting a new one.
      if (buckets.size > 4096) sweep(now);
      const bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        return { allowed: true, retryAfterSec: 0 };
      }
      bucket.count += 1;
      if (bucket.count > limit) {
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
      }
      return { allowed: true, retryAfterSec: 0 };
    },
    reset(key) {
      buckets.delete(key);
    },
    size() {
      return buckets.size;
    },
  };
}

/** A limiter backed by an atomic store (production: Postgres RPC). */
export function createStoreRateLimiter(store: RateLimitStore): RateLimiter {
  return {
    check(key, limit, windowMs) {
      return store.hit(key, limit, Math.max(1, Math.ceil(windowMs / 1000)));
    },
    reset(key) {
      return store.reset(key);
    },
  };
}

/**
 * Primary store with an in-memory fallback.
 *
 * Failure policy: if the store errors (timeout, cold database, deploy race
 * before the migration is applied) we log once and fall back to the isolate
 * limiter. Limiting is a defence-in-depth control, not the authentication
 * decision: the password/token is still verified on every request, so a
 * degraded limiter must not turn into a total login outage.
 */
export function createLayeredRateLimiter(
  primary: RateLimiter | null,
  fallback: RateLimiter,
  onError?: (error: unknown) => void
): RateLimiter {
  let reported = false;
  return {
    async check(key, limit, windowMs) {
      if (primary) {
        try {
          return await primary.check(key, limit, windowMs);
        } catch (error) {
          if (!reported) {
            reported = true;
            onError?.(error);
          }
        }
      }
      return fallback.check(key, limit, windowMs);
    },
    async reset(key) {
      if (primary) {
        try {
          await primary.reset?.(key);
        } catch {
          /* reset is best-effort: a stale counter expires with its window */
        }
      }
      await fallback.reset?.(key);
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Budgets                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Window shared by every budget (5 minutes).
 *
 * The budgets below are deliberately split by *event type* rather than one
 * global "requests per IP" number, because the multiplayer server relays every
 * player's login and handshake through ONE source address. A single low IP
 * ceiling would throttle the whole player base (audit D-9).
 *
 * `LOGIN_FAILURES_PER_IP`: only failed password attempts are counted here (a
 * success resets the key), so legitimate traffic never consumes it.
 * `SESSION_PER_USER`: the real control for authenticated routes; one player
 * cannot hammer `/me` while 63 others sit behind the same IP.
 */
export const RATE_WINDOW_MS = 5 * 60 * 1000;

export const RATE_LIMITS = {
  /** Coarse ceiling on login attempts from one address (relayed server). */
  LOGIN_PER_IP: 300,
  /** Wrong-password attempts from one address; reset by a successful login. */
  LOGIN_FAILURES_PER_IP: 60,
  /** Wrong-password attempts against one callsign (case-insensitive). */
  LOGIN_PER_USERNAME: 8,
  /** Callsign availability checks (website registration form). */
  USERNAME_CHECK_PER_IP: 30,
  /** Token validation / handshake volume (relayed server fan-out). */
  ME_PER_IP: 1200,
  /** Per-account ceiling on token validation. */
  ME_PER_USER: 120,
  /** Public profile reads (relayed server fan-out). */
  PROFILE_PER_IP: 1200,
  PROFILE_PER_USER: 120,
  /** Refresh-token exchanges (rotation happens roughly hourly per player). */
  REFRESH_PER_IP: 600,
  REFRESH_PER_USER: 60,
  LOGOUT_PER_IP: 300,
  /** Desktop authorization-code issuance (one per sign-in attempt). */
  DESKTOP_AUTHORIZE_PER_IP: 60,
  DESKTOP_AUTHORIZE_PER_USER: 20,
  /** Desktop authorization-code exchange (one per attempt, single use). */
  DESKTOP_EXCHANGE_PER_IP: 120,
  /** DEMO download ticket issuance / redemption. */
  DOWNLOAD_TICKET_PER_IP: 60,
  DOWNLOAD_FILE_PER_IP: 120,
} as const satisfies Record<string, number>;
