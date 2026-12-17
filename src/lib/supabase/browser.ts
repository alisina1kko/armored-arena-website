"use client";

/**
 * ARMORED ARENA — browser Supabase client (static build).
 *
 * Only the PUBLISHABLE (anon) key is used here. It is designed to be public and
 * is enforced by Row Level Security + column-level grants on `public.profiles`.
 * The service-role key never reaches the browser — it exists only as an Edge
 * Function secret for the game API.
 *
 * Session security, stated honestly: a static site cannot use httpOnly cookies.
 * `@supabase/ssr`'s browser client stores the session in first-party cookies
 * that JavaScript CAN read (SameSite=Lax, Secure on HTTPS). That is weaker than
 * an httpOnly cookie against XSS, and it is the price of static hosting. See
 * docs/STATIC_MIGRATION.md §Security.
 */

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

const projectUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
const publishableKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  ""
).trim();

/** Origin (no trailing slash) of the game/account API. Empty = not configured. */
export const GAME_API_BASE = (process.env.NEXT_PUBLIC_GAME_API_URL ?? "").trim().replace(/\/+$/, "");

/** True when the Supabase project URL + publishable key were baked in at build. */
export const isSupabaseConfigured = Boolean(projectUrl && publishableKey);

/** True when the account service (Edge Function via its public origin) is set. */
export const isAccountServiceConfigured = Boolean(GAME_API_BASE);

let client: SupabaseClient | null = null;

/** Lazily create the single browser client used by the whole site. */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    client = createBrowserClient(projectUrl, publishableKey, {
      cookieOptions: {
        // `@supabase/ssr` defaults to path=/ sameSite=lax httpOnly=false and
        // omits Secure. httpOnly is impossible on a static site; Secure is not,
        // so it is set whenever the page is actually served over HTTPS
        // (localhost dev over http keeps working).
        path: "/",
        sameSite: "lax",
        secure: typeof window !== "undefined" && window.location.protocol === "https:",
        // Shorten the library default (400 days = 34,560,000 s). The refresh
        // token rotates, but an exfiltrated cookie should not stay usable for
        // a year: 30 days of inactivity forces a fresh sign-in.
        //
        // This does NOT make the cookie httpOnly — nothing a static site sets
        // can be httpOnly. Only a server that issues Set-Cookie can do that;
        // see docs/STATIC_MIGRATION.md §Session security for the trade-off.
        maxAge: 30 * 24 * 60 * 60,
      },
      auth: {
        // PKCE keeps the code verifier in a first-party cookie; the email
        // confirmation page also accepts token_hash links (cross-device safe).
        flowType: "pkce",
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return client;
}

/** Public project URL, exposed for diagnostics only (never a secret). */
export const SUPABASE_PROJECT_URL = projectUrl;
