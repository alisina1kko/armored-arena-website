/**
 * Production-shaped rate-limit tests.
 *
 * These call `buildProductionHandler` — the exact wiring `index.ts` serves —
 * with the exact option object production passes. They do NOT inject a test
 * limiter, because injecting one is precisely what hid the original defect:
 * before this fix, 12 sequential wrong-password logins all returned 401 and no
 * request ever reached 429 (each request built a fresh empty bucket).
 *
 * CATEGORY: LOCAL TEST against the real router/handler with a fake backend
 * (no Supabase, no network). The Postgres store is exercised through its
 * interface; its SQL semantics are verified by inspection + the migration test
 * plan, not by a live database.
 */
import { afterEach, describe, expect, it, setSystemTime } from "bun:test";

import { RATE_LIMITS, createMemoryRateLimiter } from "../../supabase/functions/game-api/limiter";
import { buildProductionHandler } from "../../supabase/functions/game-api/production";
import type { Backend, Profile } from "../../supabase/functions/game-api/router";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";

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
    email: "shadow@example.com",
    ...overrides,
  };
}

const VALID = "Rusted4Armor";

/** Directory of players, keyed by callsign (lowercase). */
function fleet(count = 64): Map<string, Profile> {
  const map = new Map<string, Profile>();
  for (let i = 0; i < count; i += 1) {
    const id = `0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9${String(i).padStart(2, "0")}`;
    map.set(`player${i}`, profile({ id, username: `Player${i}`, email: `p${i}@example.com` }));
  }
  return map;
}

function backendOver(players: Map<string, Profile>): Backend {
  const byToken = new Map<string, Profile>();
  for (const [, row] of players) byToken.set(`Bearer token-${row.id}`, row);
  return {
    async profileByUsername(username) {
      return players.get(username.toLowerCase()) ?? null;
    },
    async profileById(id) {
      return [...players.values()].find((row) => row.id === id) ?? null;
    },
    async passwordGrant(email, password) {
      const row = [...players.values()].find((p) => p.email === email);
      if (!row || password !== VALID) return { ok: false, reason: "invalid" };
      return {
        ok: true,
        session: {
          access_token: "a".repeat(40),
          refresh_token: "r".repeat(20),
          token_type: "bearer",
          expires_in: 3600,
          expires_at: 9999999999,
          user_id: row.id,
        },
      };
    },
    async refreshSession(token) {
      if (!token.startsWith("refresh-")) return null;
      const row = players.get("player0")!;
      return {
        access_token: "b".repeat(40),
        refresh_token: "s".repeat(20),
        token_type: "bearer",
        expires_in: 3600,
        expires_at: 9999999999,
        user_id: row.id,
      };
    },
    async userIdForToken(token) {
      return byToken.get(`Bearer ${token}`)?.id ?? null;
    },
    async revokeSession() {},
    async touchLastLogin() {},
    async usernameAvailable(username) {
      return !players.has(username.toLowerCase());
    },
    createDesktopCode: async () => {},
    consumeDesktopCode: async () => null,
    mintSession: async () => null,
    createDownloadTicket: async () => {},
    consumeDownloadTicket: async () => null,
    downloadUrl: () => null,
  };
}

const ORIGINS = "https://user.github.io,http://tauri.localhost,https://tauri.localhost";

function handler(players = fleet(1)) {
  return buildProductionHandler({
    env: { get: (name) => (name === "GAME_API_ALLOWED_ORIGINS" ? ORIGINS : undefined) },
    backend: backendOver(players),
  });
}

const LOGIN = "https://auth.example.com/api/game/auth/login";
const ME = "https://auth.example.com/api/game/auth/me";
const RELAYED_IP = "198.51.100.7"; // the game server's single egress address

function login(ip = RELAYED_IP, username = "player0", password = "wrong-password") {
  return new Request(LOGIN, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip },
    body: JSON.stringify({ username, password }),
  });
}

afterEach(() => setSystemTime());

describe("rate limiting — the production handler enforces it", () => {
  it("returns 429 after the per-callsign budget is exhausted (regression: was 12×401)", async () => {
    const handle = handler();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await handle(login())).status);
    }
    expect(statuses.slice(0, RATE_LIMITS.LOGIN_PER_USERNAME)).toEqual(
      Array.from({ length: RATE_LIMITS.LOGIN_PER_USERNAME }, () => 401)
    );
    expect(statuses[RATE_LIMITS.LOGIN_PER_USERNAME]).toBe(429);
    expect(statuses.at(-1)).toBe(429);

    const body = await (await handle(login())).json();
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(body.error.retryAfter).toBeGreaterThan(0);
  });

  it("does not give a later request a fresh bucket", async () => {
    const handle = handler();
    for (let i = 0; i < RATE_LIMITS.LOGIN_PER_USERNAME; i += 1) await handle(login());
    // Same handler instance, brand-new Request object: still limited.
    expect((await handle(login())).status).toBe(429);
    // A different callsign from the same address is unaffected.
    expect((await handle(login(RELAYED_IP, "player1"))).status).toBe(401);
  });

  it("cannot be bypassed by firing attempts concurrently", async () => {
    const handle = handler();
    const responses = await Promise.all(Array.from({ length: 40 }, () => handle(login())));
    const allowed = responses.filter((res) => res.status !== 429).length;
    expect(allowed).toBeLessThanOrEqual(RATE_LIMITS.LOGIN_PER_USERNAME);
    expect(responses.filter((res) => res.status === 429).length).toBeGreaterThan(0);
  });

  it("lets 64 different players authenticate through one relayed address", async () => {
    const players = fleet(64);
    const handle = handler(players);
    const statuses: number[] = [];
    for (const name of players.keys()) {
      statuses.push((await handle(login(RELAYED_IP, name, VALID))).status);
    }
    expect(statuses.every((status) => status === 200)).toBe(true);
  });

  it("keeps me/profile/refresh/logout usable under relayed traffic", async () => {
    const players = fleet(64);
    const handle = handler(players);
    for (const row of players.values()) {
      const auth = { Authorization: `Bearer token-${row.id}` };
      // Two handshakes + one profile read per player, all from the server IP.
      expect((await handle(new Request(ME, { headers: { ...auth, "X-Forwarded-For": RELAYED_IP } }))).status).toBe(200);
      expect((await handle(new Request(ME, { headers: { ...auth, "X-Forwarded-For": RELAYED_IP } }))).status).toBe(200);
      expect(
        (await handle(new Request("https://auth.example.com/api/game/profile", { headers: { ...auth, "X-Forwarded-For": RELAYED_IP } }))).status
      ).toBe(200);
      expect(
        (await handle(new Request("https://auth.example.com/api/game/auth/logout", { method: "POST", headers: { ...auth, "X-Forwarded-For": RELAYED_IP }, body: "{}" }))).status
      ).toBe(200);
    }
  });

  it("bounds a single account separately from the shared address", async () => {
    const players = fleet(2);
    const handle = handler(players);
    const row = players.get("player0")!;
    const auth = { Authorization: `Bearer token-${row.id}`, "X-Forwarded-For": RELAYED_IP };
    let limited = 0;
    for (let i = 0; i < RATE_LIMITS.ME_PER_USER + 5; i += 1) {
      if ((await handle(new Request(ME, { headers: auth }))).status === 429) limited += 1;
    }
    expect(limited).toBe(5);

    // Another player behind the same IP is still fine.
    const other = players.get("player1")!;
    expect(
      (await handle(new Request(ME, { headers: { Authorization: `Bearer token-${other.id}`, "X-Forwarded-For": RELAYED_IP } }))).status
    ).toBe(200);
  });
});

describe("rate limiting — storage failure and expiry", () => {
  it("falls back to the isolate limiter when the shared store fails, and reports once", async () => {
    let errors = 0;
    let calls = 0;
    const handle = buildProductionHandler({
      env: { get: (name) => (name === "GAME_API_ALLOWED_ORIGINS" ? ORIGINS : undefined) },
      backend: backendOver(fleet(1)),
      store: {
        async hit() {
          calls += 1;
          throw new Error("store unavailable");
        },
        async reset() {},
      },
      onLimiterError: () => {
        errors += 1;
      },
    });

    const statuses: number[] = [];
    for (let i = 0; i < 10; i += 1) statuses.push((await handle(login())).status);

    expect(calls).toBeGreaterThan(0);
    expect(errors).toBe(1); // logged once, not per request
    expect(statuses[0]).toBe(401);
    expect(statuses.at(-1)).toBe(429); // fallback still limits
  });

  it("uses the shared store when it is healthy", async () => {
    const hits: string[] = [];
    const handle = buildProductionHandler({
      env: { get: (name) => (name === "GAME_API_ALLOWED_ORIGINS" ? ORIGINS : undefined) },
      backend: backendOver(fleet(1)),
      store: {
        async hit(key) {
          hits.push(key);
          return { allowed: true, retryAfterSec: 0 };
        },
        async reset() {},
      },
    });
    expect((await handle(login())).status).toBe(401);
    expect(hits.some((key) => key.startsWith("login-user:"))).toBe(true);
    expect(hits.some((key) => key.startsWith("login-ip:"))).toBe(true);
  });

  it("drops expired buckets instead of growing without bound", () => {
    setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const limiter = createMemoryRateLimiter();
    for (let i = 0; i < 4097; i += 1) limiter.check(`k${i}`, 1, 60_000);
    expect(limiter.size()).toBeGreaterThanOrEqual(4096);

    setSystemTime(new Date("2026-01-01T00:05:00.000Z"));
    limiter.check("fresh", 1, 60_000);
    expect(limiter.size()).toBeLessThan(10); // the sweep removed the expired buckets
  });
});
