/**
 * ARMORED ARENA — game account API — Deno entrypoint.
 *
 * Deploy (from the website directory, with the Supabase CLI logged in):
 *   supabase functions deploy game-api --no-verify-jwt
 *
 * `--no-verify-jwt` is REQUIRED: the game server calls these endpoints with no
 * Supabase `apikey` header on login/refresh, and the endpoints authenticate
 * themselves (GoTrue password grant, or `admin.auth.getUser` for bearer calls).
 * A JWT check at the platform edge would reject every login with 401 before
 * this code runs. See docs/STATIC_MIGRATION.md.
 *
 * Rate limiting: ONE limiter is built here for the lifetime of the isolate and
 * is backed by the `rate_limit_hit` SQL function, so the budget is shared by
 * every isolate rather than resetting on each request. This file used to pass
 * only `{ allowedOrigins }`, which let the router create a fresh empty bucket
 * per request — the production defect fixed in this revision.
 */
import { createBackend, createRateLimitStoreFromEnv } from "./backend.ts";
import { buildProductionHandler } from "./production.ts";

// One backend per isolate (connection reuse); the clients never persist state.
const backend = createBackend();

// Atomic, cross-isolate counter storage. If it is unavailable the handler falls
// back to a per-isolate limiter and reports the failure once.
const store = createRateLimitStoreFromEnv();

const handler = buildProductionHandler({
  env: { get: (name) => Deno.env.get(name) },
  backend,
  store,
  onLimiterError: (error) =>
    console.error("[game-api] shared rate-limit store unavailable, using isolate fallback:", String(error)),
});

Deno.serve(handler);
