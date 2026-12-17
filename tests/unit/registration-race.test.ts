/**
 * Registration race.
 *
 * Regression: when two signups raced for the same callsign, the database
 * trigger caught the unique violation and silently inserted `player_<hex>`.
 * The player believed they owned the callsign they typed; the row said
 * otherwise. Migration 0002 makes the collision abort the signup instead, and
 * the client now re-checks availability so the player sees USERNAME_TAKEN.
 *
 * CATEGORY: LOCAL TEST with a fake Supabase client. The database half of the
 * fix is SQL and is verified by inspection + the migration test plan; it needs
 * a live project to execute.
 */
import { describe, expect, it } from "bun:test";

import { register } from "../../src/lib/auth/static-actions";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";

const INPUT = {
  username: "GhostTank",
  email: "ghost@example.com",
  password: "Rusted4Armor",
  confirmPassword: "Rusted4Armor",
  termsAccepted: true,
};

function ok<T>(data: T) {
  return { ok: true as const, data };
}

function failure(status: number, code: string, message = "nope") {
  return { ok: false as const, status, error: { code, message } };
}

/** Records every call so the tests can prove what did (and did not) happen. */
function fakeSupabase(result: { data?: unknown; error?: unknown }) {
  const calls: string[] = [];
  const client = {
    auth: {
      async signUp(payload: unknown) {
        calls.push("signUp");
        return result as never;
      },
    },
  };
  return { client, calls };
}

describe("registration — callsign race", () => {
  it("rejects a taken callsign before creating an auth user", async () => {
    const { client, calls } = fakeSupabase({ data: { user: null }, error: null });
    const res = await register(INPUT, {
      supabase: client as never,
      availability: async () => ok({ available: false }),
      site: "https://user.github.io/repo",
    });

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(res.error.code).toBe("USERNAME_TAKEN");
    expect(calls).not.toContain("signUp");
  });

  it("turns a lost race into USERNAME_TAKEN, never a fallback name", async () => {
    let checks = 0;
    const { client, calls } = fakeSupabase({
      data: { user: null },
      error: { code: "unexpected_failure", message: "Database error saving new user", status: 500 },
    });

    const res = await register(INPUT, {
      supabase: client as never,
      // Free at pre-check time, taken by the time the database answers.
      availability: async () => {
        checks += 1;
        return ok({ available: checks === 1 });
      },
      site: "https://user.github.io/repo",
    });

    expect(calls).toEqual(["signUp"]);
    expect(checks).toBe(2); // pre-check + post-failure re-check
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(res.error.code).toBe("USERNAME_TAKEN");
    expect(JSON.stringify(res)).not.toContain("player_");
  });

  it("does not pretend a backend failure succeeded", async () => {
    const { client } = fakeSupabase({
      data: { user: null },
      error: { code: "unexpected_failure", message: "Database error saving new user", status: 500 },
    });
    const res = await register(INPUT, {
      supabase: client as never,
      availability: async () => ok({ available: true }),
      site: "https://user.github.io/repo",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBeGreaterThanOrEqual(500);
  });

  it("keeps the typed callsign on success and returns the immutable UUID", async () => {
    const { client } = fakeSupabase({
      data: {
        user: { id: UUID, email: INPUT.email, identities: [{ id: "i1" }], email_confirmed_at: null },
        session: null,
      },
      error: null,
    });
    const res = await register(INPUT, {
      supabase: client as never,
      availability: async () => ok({ available: true }),
      site: "https://user.github.io/repo",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.user.id).toBe(UUID);
    expect(res.data.profile.username).toBe("GhostTank");
    expect(res.data.profile.display_name).toBe("GhostTank");
    expect(res.data.verification.sentTo).toBe(INPUT.email);
  });

  it("reports a duplicate email as EMAIL_TAKEN (GoTrue obfuscation)", async () => {
    const { client } = fakeSupabase({
      data: { user: { id: UUID, email: INPUT.email, identities: [] }, session: null },
      error: null,
    });
    const res = await register(INPUT, {
      supabase: client as never,
      availability: async () => ok({ available: true }),
      site: "https://user.github.io/repo",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(res.error.code).toBe("EMAIL_TAKEN");
  });

  it("still refuses reserved and malformed callsigns before any network call", async () => {
    let checked = 0;
    const { client } = fakeSupabase({ data: { user: null }, error: null });
    const reserved = await register(
      { ...INPUT, username: "Admin" },
      {
        supabase: client as never,
        availability: async () => {
          checked += 1;
          return ok({ available: true });
        },
      }
    );
    expect(reserved.ok).toBe(false);
    if (!reserved.ok) expect(reserved.error.code).toBe("VALIDATION_ERROR");

    const short = await register(
      { ...INPUT, username: "ab" },
      {
        supabase: client as never,
        availability: async () => {
          checked += 1;
          return ok({ available: true });
        },
      }
    );
    expect(short.ok).toBe(false);
    expect(checked).toBe(0);
  });
});
