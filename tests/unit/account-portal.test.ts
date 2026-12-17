/**
 * Account portal — management actions.
 *
 * Covers the four things a signed-in player can do to their own account:
 * change the passcode, change the display name, change the callsign, and start
 * a recovery. Each is exercised through the real action module with a fake
 * Supabase client (no network, no project).
 *
 * CATEGORY: LOCAL TEST with a fake Supabase client. RLS, triggers and the
 * `change_username()` SQL body are verified by inspection + the migration test
 * plan; they need a live project to execute.
 */
import { describe, expect, it } from "bun:test";

import {
  changeUsername,
  forgotPassword,
  updatePassword,
  updateProfile,
} from "../../src/lib/auth/static-actions";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";
const EMAIL = "shadow@example.com";

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  account_status: "active" | "suspended" | "banned";
  email_verified: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

function row(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: UUID,
    username: "ShadowTank",
    display_name: "THE PHANTOM",
    avatar_url: null,
    account_status: "active",
    email_verified: true,
    created_at: "2026-12-07T10:15:00.000Z",
    updated_at: "2026-12-07T11:02:14.331Z",
    last_login_at: null,
    ...overrides,
  };
}

/**
 * Minimal Supabase stand-in. Records every mutation so a test can prove what
 * the action did — and, more importantly, what it refused to do.
 */
function fakeClient(options: {
  user?: { id: string; email?: string | null } | null;
  profile?: ProfileRow | null;
  updatePasswordError?: { code?: string; message?: string; status?: number } | null;
  signOutError?: { message: string } | null;
  rpc?: { data?: unknown; error?: { message: string } | null };
  updateError?: { message: string } | null;
  recoveryError?: { status?: number; code?: string; message?: string } | null;
} = {}) {
  const calls = {
    updateUser: [] as unknown[],
    signOut: [] as unknown[],
    updates: [] as { table: string; patch: Record<string, unknown>; id: string }[],
    rpc: [] as { name: string; args: unknown }[],
    recovery: [] as unknown[],
  };

  const profile = options.profile === undefined ? row() : options.profile;

  const client = {
    auth: {
      async getUser() {
        return options.user === null || options.user === undefined
          ? { data: { user: null }, error: { message: "no session" } }
          : { data: { user: { id: options.user.id, email: options.user.email ?? EMAIL, email_confirmed_at: "2026-12-07T10:16:00.000Z" } }, error: null };
      },
      async updateUser(payload: unknown) {
        calls.updateUser.push(payload);
        return { data: { user: null }, error: options.updatePasswordError ?? null };
      },
      async signOut(args: unknown) {
        calls.signOut.push(args);
        return { error: options.signOutError ?? null };
      },
      async resetPasswordForEmail(email: string, init: unknown) {
        calls.recovery.push({ email, init });
        return { data: {}, error: options.recoveryError ?? null };
      },
    },
    async rpc(name: string, args: unknown) {
      calls.rpc.push({ name, args });
      if (options.rpc) return options.rpc;
      return { data: "irontank", error: null };
    },
    from(table: string) {
      return {
        select() {
          return {
            eq(_column: string, id: string) {
              return {
                async maybeSingle() {
                  return { data: profile && profile.id === id ? profile : null, error: null };
                },
              };
            },
          };
        },
        update(patch: Record<string, unknown>) {
          return {
            async eq(_column: string, id: string) {
              calls.updates.push({ table, patch, id });
              return { error: options.updateError ?? null };
            },
          };
        },
      };
    },
  };

  return { client, calls };
}

const USER = { id: UUID, email: EMAIL };

describe("passcode change", () => {
  it("updates the passcode and revokes every OTHER session", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await updatePassword(
      { password: "Rusted4Armor", confirmPassword: "Rusted4Armor" },
      { supabase: client as never }
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.updated).toBe(true);
    expect(res.data.otherSessionsRevoked).toBe(true);
    expect(calls.updateUser).toEqual([{ password: "Rusted4Armor" }]);
    // `others` keeps the current tab signed in and kills the rest (old game
    // sessions included); `global` would sign the player out of the tab.
    expect(calls.signOut).toEqual([{ scope: "others" }]);
  });

  it("still reports success when revocation fails (password is already changed)", async () => {
    const { client } = fakeClient({ user: USER, signOutError: { message: "network" } });
    const res = await updatePassword({ password: "Rusted4Armor" }, { supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.updated).toBe(true);
    expect(res.data.otherSessionsRevoked).toBe(false);
  });

  it("refuses a passcode that embeds the email before touching the account", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await updatePassword({ password: "shadow123" }, { supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(400);
    expect(res.error.code).toBe("WEAK_PASSWORD");
    expect(calls.updateUser).toHaveLength(0);
  });

  it("refuses weak input and therefore makes no network call", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const short = await updatePassword({ password: "abc1" }, { supabase: client as never });
    expect(short.ok).toBe(false);
    const mismatch = await updatePassword(
      { password: "Rusted4Armor", confirmPassword: "Different1" },
      { supabase: client as never }
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.error.code).toBe("VALIDATION_ERROR");
    expect(calls.updateUser).toHaveLength(0);
  });

  it("requires a session", async () => {
    const { client } = fakeClient({ user: null });
    const res = await updatePassword({ password: "Rusted4Armor" }, { supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(401);
    expect(res.error.code).toBe("AUTH_REQUIRED");
  });
});

describe("display name", () => {
  it("writes only the allowed column", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await updateProfile({ displayName: "IRON WRAITH" }, { supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.profile.display_name).toBe("THE PHANTOM"); // fake row is unchanged
    expect(calls.updates).toHaveLength(1);
    expect(calls.updates[0].table).toBe("profiles");
    expect(calls.updates[0].patch).toEqual({ display_name: "IRON WRAITH" });
    expect(calls.updates[0].id).toBe(UUID);
  });

  it("refuses to write for a suspended account (before the RLS backstop)", async () => {
    const { client, calls } = fakeClient({ user: USER, profile: row({ account_status: "suspended" }) });
    const res = await updateProfile({ displayName: "IRON WRAITH" }, { supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(403);
    expect(res.error.code).toBe("ACCOUNT_SUSPENDED");
    expect(calls.updates).toHaveLength(0);
  });

  it("rejects a malformed display name without writing", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await updateProfile({ displayName: "x" }, { supabase: client as never });
    expect(res.ok).toBe(false);
    expect(calls.updates).toHaveLength(0);
  });
});

describe("callsign change", () => {
  it("goes through the atomic RPC and returns the stored callsign", async () => {
    const { client, calls } = fakeClient({ user: USER, rpc: { data: "irontank", error: null } });
    const res = await changeUsername("IronTank", { supabase: client as never });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.username).toBe("irontank");
    expect(calls.rpc).toEqual([{ name: "change_username", args: { p_username: "IronTank" } }]);
  });

  it("maps a collision to 409 USERNAME_TAKEN", async () => {
    const { client } = fakeClient({ user: USER, rpc: { data: null, error: { message: "USERNAME_TAKEN" } } });
    const res = await changeUsername("IronTank", { supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(res.error.code).toBe("USERNAME_TAKEN");
  });

  it("refuses a reserved name before the RPC (client mirrors the database list)", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await changeUsername("Admin", { supabase: client as never });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(400);
      expect(res.error.code).toBe("VALIDATION_ERROR");
    }
    expect(calls.rpc).toHaveLength(0);
  });

  it("maps a database-side reserved name and a blocked account to their own errors", async () => {
    // Defence in depth: the RPC refuses too, e.g. for a name that passed the
    // client rules after a future list change.
    const reserved = await changeUsername("IronTank", {
      supabase: fakeClient({ user: USER, rpc: { data: null, error: { message: "USERNAME_RESERVED" } } }).client as never,
    });
    expect(reserved.ok).toBe(false);
    if (!reserved.ok) {
      expect(reserved.status).toBe(409);
      expect(reserved.error.code).toBe("USERNAME_RESERVED");
    }

    const suspended = await changeUsername("IronTank", {
      supabase: fakeClient({ user: USER, rpc: { data: null, error: { message: "ACCOUNT_SUSPENDED" } } }).client as never,
    });
    expect(suspended.ok).toBe(false);
    if (!suspended.ok) {
      expect(suspended.status).toBe(403);
      expect(suspended.error.code).toBe("ACCOUNT_SUSPENDED");
    }
  });

  it("refuses a malformed callsign without calling the RPC", async () => {
    const { client, calls } = fakeClient({ user: USER });
    const res = await changeUsername("ab", { supabase: client as never });
    expect(res.ok).toBe(false);
    expect(calls.rpc).toHaveLength(0);
  });
});

describe("recovery", () => {
  it("answers identically for a known and an unknown address", async () => {
    const known = fakeClient();
    const unknown = fakeClient({ recoveryError: null });
    const a = await forgotPassword(EMAIL, { supabase: known.client as never });
    const b = await forgotPassword("nobody@example.com", { supabase: unknown.client as never });

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b).replace("nobody@example.com", EMAIL));
    expect(known.calls.recovery).toHaveLength(1);
  });

  it("surfaces GoTrue's own email throttle as 429 instead of pretending success", async () => {
    const { client } = fakeClient({ recoveryError: { status: 429, message: "rate limited" } });
    const res = await forgotPassword(EMAIL, { supabase: client as never });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(429);
    expect(res.error.code).toBe("EMAIL_SEND_LIMITED");
  });

  it("rejects a malformed address before any call", async () => {
    const { client, calls } = fakeClient();
    const res = await forgotPassword("not-an-email", { supabase: client as never });
    expect(res.ok).toBe(false);
    expect(calls.recovery).toHaveLength(0);
  });
});
