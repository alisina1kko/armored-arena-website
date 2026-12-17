/**
 * Account-state enforcement.
 *
 * Regression: `getMe()` restored a session without looking at
 * `profiles.account_status`, so a suspended player kept a working website
 * session (and could still edit their profile) even though the game API
 * refused them. The gate now lives in the trusted read path, and migration
 * 0002 repeats it in RLS so a bypassed UI cannot write either.
 *
 * CATEGORY: LOCAL TEST with a fake Supabase client (no live project).
 */
import { describe, expect, it } from "bun:test";

import { getMe } from "../../src/lib/auth/static-actions";
import { handleRequest, type Backend, type Profile } from "../../supabase/functions/game-api/router";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";
const EMAIL = "shadow@example.com";

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: UUID,
    username: "ShadowTank",
    display_name: "THE PHANTOM",
    avatar_url: null,
    email_verified: true,
    account_status: "active",
    created_at: "2026-12-07T10:15:00.000Z",
    updated_at: "2026-12-07T11:02:14.331Z",
    last_login_at: null,
    email: EMAIL,
    ...overrides,
  };
}

/**
 * Minimal stand-in for the browser Supabase client: only the calls the code
 * under test makes, with a record of sign-outs.
 */
function fakeClient(options: { user?: unknown; profile?: unknown; profileError?: unknown }) {
  const signOuts: unknown[] = [];
  const client = {
    auth: {
      async getUser() {
        return options.user
          ? { data: { user: options.user }, error: null }
          : { data: { user: null }, error: { message: "no session" } };
      },
      async signOut(args: unknown) {
        signOuts.push(args);
        return { error: null };
      },
    },
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: options.profile ?? null, error: options.profileError ?? null };
                },
              };
            },
          };
        },
      };
    },
  };
  return { client, signOuts };
}

const ACTIVE_USER = { id: UUID, email: EMAIL, email_confirmed_at: "2026-12-07T10:16:00.000Z" };

describe("website session — account status", () => {
  it("restores an active player's session", async () => {
    const { client } = fakeClient({ user: ACTIVE_USER, profile: profile() });
    const res = await getMe({ supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.authenticated).toBe(true);
    expect(res.data.profile?.username).toBe("ShadowTank");
    expect(res.data.user?.emailVerified).toBe(true);
  });

  it("ends a suspended player's website session", async () => {
    const { client, signOuts } = fakeClient({ user: ACTIVE_USER, profile: profile({ account_status: "suspended" }) });
    const res = await getMe({ supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(403);
    expect(res.error.code).toBe("ACCOUNT_SUSPENDED");
    // The wording must not disclose a moderation reason.
    expect(res.error.message).toBe("ACCOUNT SUSPENDED — CONTACT COMMAND.");
    expect(signOuts).toEqual([{ scope: "local" }]);
  });

  it("ends a banned player's website session", async () => {
    const { client, signOuts } = fakeClient({ user: ACTIVE_USER, profile: profile({ account_status: "banned" }) });
    const res = await getMe({ supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("ACCOUNT_BANNED");
    expect(signOuts).toEqual([{ scope: "local" }]);
  });

  it("treats a missing session as signed out (no profile read, no sign-out call)", async () => {
    const { client, signOuts } = fakeClient({});
    const res = await getMe({ supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.authenticated).toBe(false);
    expect(signOuts).toEqual([]);
  });

  it("keeps the session when the profile row is missing (does not invent a status)", async () => {
    const { client } = fakeClient({ user: ACTIVE_USER, profile: null });
    const res = await getMe({ supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.authenticated).toBe(true);
    expect(res.data.profile).toBeUndefined();
  });
});

/* -------------------------------------------------------------------------- */
/* Game API — the same state machine, server side                             */
/* -------------------------------------------------------------------------- */

function backend(row: Profile | null): Backend {
  return {
    profileByUsername: async (username) => (row && row.username.toLowerCase() === username.toLowerCase() ? row : null),
    profileById: async (id) => (row && row.id === id ? row : null),
    passwordGrant: async () =>
      row
        ? {
            ok: true,
            session: {
              access_token: "a".repeat(40),
              refresh_token: "r".repeat(20),
              token_type: "bearer",
              expires_in: 3600,
              expires_at: 9999999999,
              user_id: row.id,
            },
          }
        : { ok: false, reason: "invalid" },
    refreshSession: async () => null,
    userIdForToken: async (token) => (token === "valid-token" ? UUID : null),
    revokeSession: async () => {},
    touchLastLogin: async () => {},
    usernameAvailable: async () => true,
    createDesktopCode: async () => {},
    consumeDesktopCode: async () => null,
    mintSession: async () => null,
    createDownloadTicket: async () => {},
    consumeDownloadTicket: async () => null,
    downloadUrl: () => null,
  };
}

const BASE = "https://auth.example.com";
const auth = { Authorization: "Bearer valid-token" };
const loginBody = JSON.stringify({ username: "ShadowTank", password: "Rusted4Armor" });

async function call(path: string, init: RequestInit, row: Profile | null) {
  return handleRequest(new Request(BASE + path, init), backend(row), { allowedOrigins: [] });
}

describe("game API — session state", () => {
  it("accepts an active account", async () => {
    expect((await call("/api/game/auth/me", { headers: auth }, profile())).status).toBe(200);
    expect((await call("/api/game/profile", { headers: auth }, profile())).status).toBe(200);
    expect((await call("/api/game/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: loginBody }, profile())).status).toBe(200);
  });

  it("refuses a suspended account on every authenticated route", async () => {
    const row = profile({ account_status: "suspended" });
    for (const [path, init] of [
      ["/api/game/auth/me", { headers: auth }],
      ["/api/game/profile", { headers: auth }],
      ["/api/game/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: loginBody }],
    ] as [string, RequestInit][]) {
      const res = await call(path, init, row);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("ACCOUNT_SUSPENDED");
    }
  });

  it("refuses a banned account on every authenticated route", async () => {
    const row = profile({ account_status: "banned" });
    for (const [path, init] of [
      ["/api/game/auth/me", { headers: auth }],
      ["/api/game/profile", { headers: auth }],
      ["/api/game/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: loginBody }],
    ] as [string, RequestInit][]) {
      const res = await call(path, init, row);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("ACCOUNT_BANNED");
    }
  });

  it("refuses an expired or revoked token with 401", async () => {
    const expired = await call("/api/game/auth/me", { headers: { Authorization: "Bearer revoked-token" } }, profile());
    expect(expired.status).toBe(401);
    expect((await expired.json()).error.code).toBe("AUTH_INVALID_TOKEN");

    const missing = await call("/api/game/auth/me", {}, profile());
    expect(missing.status).toBe(401);
    expect((await missing.json()).error.code).toBe("AUTH_REQUIRED");
  });
});
