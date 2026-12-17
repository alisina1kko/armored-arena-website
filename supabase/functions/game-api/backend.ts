/**
 * ARMORED ARENA — game account API — Supabase backend (Deno / Edge Runtime).
 *
 * The SERVICE ROLE key lives only in this module's environment. It is set as an
 * Edge Function secret and never reaches a browser, the game client, or the
 * static bundle.
 *
 * Privileged operations are deliberately minimal:
 *   • username → profile row (so an email never has to leave the server)
 *   • token validation via the Auth admin API
 *   • profile reads for the public identity card
 * Password grants and refresh go through GoTrue itself, so password hashes and
 * refresh-token rotation stay owned by Supabase Auth.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import type { RateLimitStore } from "./limiter.ts";
import type { Backend, PasswordGrant, Profile, Session } from "./router.ts";

const PROFILE_COLUMNS =
  "id, username, display_name, avatar_url, email_verified, account_status, created_at, updated_at, last_login_at, email";

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required Edge Function secret: ${name}`);
  return value;
}

export function createBackend(): Backend {
  const url = env("SUPABASE_URL").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? env("SUPABASE_SECRET_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? serviceKey;

  // Admin client: bypasses RLS. Server-side only, never persisted.
  const admin: SupabaseClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  // Anonymous client: enforces email confirmation on password grants and never
  // keeps a session (the game owns the tokens).
  const anon: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  async function profile(query: (client: SupabaseClient) => PromiseLike<{ data: unknown; error: unknown }>): Promise<Profile | null> {
    const { data, error } = await query(admin);
    if (error) throw new Error("profile lookup failed");
    return (data as Profile | null) ?? null;
  }

  return {
    profileByUsername(username) {
      return profile((client) =>
        client.from("profiles").select(PROFILE_COLUMNS).eq("username_normalized", username.trim().toLowerCase()).maybeSingle()
      );
    },

    profileById(id) {
      return profile((client) => client.from("profiles").select(PROFILE_COLUMNS).eq("id", id).maybeSingle());
    },

    async usernameAvailable(username) {
      const { count, error } = await admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("username_normalized", username.trim().toLowerCase());
      // Fail closed: if the check cannot be answered, callers must not assume
      // the name is free (the DB would silently rename a collision).
      if (error) throw new Error("username availability check failed");
      return (count ?? 0) === 0;
    },

    async passwordGrant(email, password): Promise<PasswordGrant> {
      const { data, error } = await anon.auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        const code = error?.code ?? "";
        if (code === "email_not_confirmed") return { ok: false, reason: "unverified" };
        if (code === "over_request_rate_limit" || error?.status === 429) return { ok: false, reason: "rate_limited" };
        return { ok: false, reason: "invalid" };
      }
      const s = data.session;
      return {
        ok: true,
        session: {
          access_token: s.access_token,
          refresh_token: s.refresh_token,
          token_type: s.token_type ?? "bearer",
          expires_in: s.expires_in ?? 3600,
          expires_at: s.expires_at ?? Math.floor(Date.now() / 1000) + (s.expires_in ?? 3600),
          user_id: s.user.id,
        },
      };
    },

    async refreshSession(refreshToken): Promise<Session | null> {
      const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: anonKey },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });
      if (!res.ok) return null;
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") return null;
      const user = (body.user ?? {}) as { id?: string };
      if (!user.id) return null;
      return {
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        token_type: typeof body.token_type === "string" ? body.token_type : "bearer",
        expires_in: Number(body.expires_in) || 3600,
        expires_at: Number(body.expires_at) || Math.floor(Date.now() / 1000) + 3600,
        user_id: user.id,
      };
    },

    async userIdForToken(accessToken) {
      const { data, error } = await admin.auth.getUser(accessToken);
      if (error || !data.user) return null;
      return data.user.id;
    },

    async revokeSession(accessToken) {
      const res = await fetch(`${url}/auth/v1/logout?scope=local`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, apikey: anonKey },
        cache: "no-store",
      });
      // 401/404 means the session is already gone — that is a successful logout.
      if (!res.ok && res.status !== 401 && res.status !== 404) {
        throw new Error(`logout failed (${res.status})`);
      }
    },

    async touchLastLogin(id) {
      // Non-fatal by design: never fail a login because the timestamp failed.
      await admin.from("profiles").update({ last_login_at: new Date().toISOString() }).eq("id", id);
    },

    /* ------------------ browser-to-desktop authorization ------------------ */

    async createDesktopCode(input) {
      const { error } = await admin.rpc("desktop_auth_create", {
        p_code_hash: input.codeHash,
        p_user_id: input.userId,
        p_state: input.state,
        p_code_challenge: input.codeChallenge,
        p_redirect_uri: input.redirectUri,
        p_ttl_seconds: input.ttlSeconds,
      });
      if (error) throw new Error("desktop code create failed");
    },

    async consumeDesktopCode(codeHash) {
      const { data, error } = await admin.rpc("desktop_auth_consume", { p_code_hash: codeHash });
      if (error) throw new Error("desktop code consume failed");
      const row = (Array.isArray(data) ? data[0] : data) as
        | { user_id?: string; state?: string; code_challenge?: string; redirect_uri?: string }
        | null
        | undefined;
      if (!row?.user_id) return null;
      return {
        userId: String(row.user_id),
        state: String(row.state ?? ""),
        codeChallenge: String(row.code_challenge ?? ""),
        redirectUri: String(row.redirect_uri ?? ""),
      };
    },

    /**
     * Mint a fresh Supabase session for a known user WITHOUT their password.
     *
     * GoTrue admin `generate_link` (magiclink) returns a one-time hashed token;
     * `verify` exchanges it for a real session (access + rotating refresh
     * token) for the same Supabase UUID. This is the same identity the website
     * and the game already share — no second account is created.
     */
    async mintSession(userId) {
      const { data: profileRow, error: profileError } = await admin
        .from("profiles")
        .select("email")
        .eq("id", userId)
        .maybeSingle();
      if (profileError || !profileRow?.email) return null;
      const email = String(profileRow.email);

      const linkRes = await fetch(`${url}/auth/v1/admin/generate_link`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ type: "magiclink", email }),
        cache: "no-store",
      });
      if (!linkRes.ok) return null;
      const link = (await linkRes.json().catch(() => null)) as { hashed_token?: string } | null;
      if (!link?.hashed_token) return null;

      const verifyRes = await fetch(`${url}/auth/v1/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: anonKey },
        body: JSON.stringify({ type: "magiclink", token_hash: link.hashed_token }),
        cache: "no-store",
      });
      if (!verifyRes.ok) return null;
      const body = (await verifyRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body.access_token !== "string" || typeof body.refresh_token !== "string") return null;
      const user = (body.user ?? {}) as { id?: string };
      // Defence in depth: the minted session MUST belong to the exact UUID the
      // authorization code was bound to. GoTrue `magiclink` can create a user
      // when the email is unknown, so a mismatch here would mint a session for
      // a DIFFERENT account. Fail closed rather than trust the response.
      if (user.id !== userId) return null;
      return {
        access_token: body.access_token,
        refresh_token: body.refresh_token,
        token_type: typeof body.token_type === "string" ? body.token_type : "bearer",
        expires_in: Number(body.expires_in) || 3600,
        expires_at: Number(body.expires_at) || Math.floor(Date.now() / 1000) + 3600,
        user_id: userId,
      };
    },

    /* ------------------------- DEMO download tickets ---------------------- */

    async createDownloadTicket(input) {
      const { error } = await admin.rpc("download_ticket_create", {
        p_ticket_hash: input.ticketHash,
        p_user_id: input.userId,
        p_ttl_seconds: input.ttlSeconds,
      });
      if (error) throw new Error("download ticket create failed");
    },

    async consumeDownloadTicket(ticketHash) {
      const { data, error } = await admin.rpc("download_ticket_consume", { p_ticket_hash: ticketHash });
      if (error) throw new Error("download ticket consume failed");
      const row = (Array.isArray(data) ? data[0] : data) as { user_id?: string } | null | undefined;
      return row?.user_id ? String(row.user_id) : null;
    },

    downloadUrl() {
      const value = (Deno.env.get("AA_DOWNLOAD_URL") ?? "").trim();
      return /^https?:\/\//i.test(value) ? value : null;
    },
  };
}

/**
 * Atomic rate-limit storage backed by the `rate_limit_hit` SQL function
 * (supabase/migrations/0002_*.sql).
 *
 * One statement increments and reads the counter, so two concurrent requests
 * cannot both observe "limit - 1" and both be allowed. If the function or the
 * table is missing (migration not applied yet) the call rejects and the caller
 * (production.ts) falls back to the per-isolate limiter instead of failing the
 * login outright.
 */
export function createRateLimitStore(url: string, serviceKey: string): RateLimitStore {
  const client = createClient(url.replace(/\/+$/, ""), serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    async hit(key, limit, windowSeconds) {
      const { data, error } = await client.rpc("rate_limit_hit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw new Error(`rate limit store failed (${error.code ?? "unknown"})`);
      const row = Array.isArray(data) ? data[0] : data;
      const allowed = Boolean(row?.allowed);
      const retryAfterSec = Number(row?.retry_after ?? 0);
      return { allowed, retryAfterSec: allowed ? 0 : Math.max(1, retryAfterSec || 1) };
    },

    async reset(key) {
      const { error } = await client.from("rate_limits").delete().eq("key", key);
      if (error) throw new Error(`rate limit reset failed (${error.code ?? "unknown"})`);
    },
  };
}

/** Build the shared store from the function's own secrets. */
export function createRateLimitStoreFromEnv(): RateLimitStore {
  const url = env("SUPABASE_URL").replace(/\/+$/, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? env("SUPABASE_SECRET_KEY");
  return createRateLimitStore(url, serviceKey);
}

