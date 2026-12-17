/**
 * ARMORED ARENA — production wiring for the game account API.
 *
 * This module is deliberately free of Deno and vendor imports, so tests can
 * execute the REAL production path:
 *
 *   index.ts (Deno)  →  buildProductionHandler({ env, backend, store })
 *                    →  handleRequest(request, backend, { allowedOrigins, rateLimiter })
 *
 * The tests exercise `buildProductionHandler` rather than a hand-rolled copy,
 * which is what makes the rate-limit regression test meaningful.
 */

import {
  RATE_LIMITS,
  createLayeredRateLimiter,
  createMemoryRateLimiter,
  createStoreRateLimiter,
  type RateLimiter,
  type RateLimitStore,
} from "./limiter.ts";
import { handleRequest, type Backend } from "./router.ts";

export interface EnvReader {
  get(name: string): string | undefined;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Normalise one configured origin.
 *
 * - Only absolute http(s) origins are accepted.
 * - Paths, queries and fragments are dropped: the browser `Origin` header never
 *   contains a path, so `https://user.github.io/repo` and
 *   `https://user.github.io` are the SAME origin and must be configured as the
 *   bare origin. Accepting the longer form silently would break the site.
 * - Wildcards are rejected outright (never reflect an arbitrary Origin).
 */
export function normalizeOrigin(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.includes("*")) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

/** Parse `GAME_API_ALLOWED_ORIGINS` (comma separated, exact origins). */
export function parseAllowedOrigins(raw: string | undefined): string[] {
  const seen = new Set<string>();
  for (const entry of (raw ?? "").split(",")) {
    const origin = normalizeOrigin(entry);
    if (origin) seen.add(origin);
  }
  return [...seen];
}

/** True when a configured origin is a loopback development origin. */
export function isLoopbackOrigin(origin: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(origin).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface ProductionOptions {
  env: EnvReader;
  backend: Backend;
  /** Atomic storage (Postgres RPC in production). Omitted = memory only. */
  store?: RateLimitStore | null;
  now?: () => number;
  /** Called once if the shared store fails and the memory fallback takes over. */
  onLimiterError?: (error: unknown) => void;
}

export interface ProductionHandler {
  (request: Request): Promise<Response>;
  allowedOrigins: string[];
  rateLimiter: RateLimiter;
}

/**
 * Build the exact handler `index.ts` serves.
 *
 * The limiter is created ONCE here and closed over by every request. Creating it
 * per request was the production defect: each request started with an empty
 * bucket, so no limit was ever reached.
 */
export function buildProductionHandler(options: ProductionOptions): ProductionHandler {
  const allowedOrigins = parseAllowedOrigins(options.env.get("GAME_API_ALLOWED_ORIGINS"));
  const memory = createMemoryRateLimiter();
  const limiter = options.store
    ? createLayeredRateLimiter(createStoreRateLimiter(options.store), memory, options.onLimiterError)
    : memory;

  const handler = ((request: Request) =>
    handleRequest(request, options.backend, {
      allowedOrigins,
      rateLimiter: limiter,
      now: options.now,
    })) as ProductionHandler;

  handler.allowedOrigins = allowedOrigins;
  handler.rateLimiter = limiter;
  return handler;
}

/** Budgets re-exported for operator documentation and tests. */
export { RATE_LIMITS };
