/**
 * ARMORED ARENA — game API contract tests.
 *
 * These run the REAL router (supabase/functions/game-api/router.ts) through
 * plain `Request`/`Response` objects with an injected backend, so the exact
 * status codes, error codes and JSON field names the shipped game client
 * depends on are verified without Deno, Docker or a live Supabase project.
 *
 * This is a MOCK-BACKEND contract test, not a live integration test.
 */
import { describe, expect, it } from "bun:test";

import { handleRequest, type Backend, type Profile } from "../../supabase/functions/game-api/router";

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
    last_login_at: "2026-12-07T12:00:02.100Z",
    email: "shadow@example.com",
    ...overrides,
  };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    access_token: "a".repeat(40),
    refresh_token: "r".repeat(20),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 1765120800,
    user_id: UUID,
    ...overrides,
  };
}

interface FakeOptions {
  row?: Profile | null;
  password?: "ok" | "invalid" | "unverified" | "rate_limited";
  refresh?: boolean;
  tokenValid?: boolean;
}

function fakeBackend(options: FakeOptions = {}): Backend & { logins: number; logouts: number } {
  const row = options.row === undefined ? profile() : options.row;
  const state = { logins: 0, logouts: 0 };
  return {
    get logins() {
      return state.logins;
    },
    get logouts() {
      return state.logouts;
    },
    async profileByUsername(username) {
      return row && row.username.toLowerCase() === username.toLowerCase() ? row : null;
    },
    async profileById(id) {
      return row && row.id === id ? row : null;
    },
    async passwordGrant() {
      const result = options.password ?? "ok";
      if (result === "ok") {
        state.logins += 1;
        return { ok: true as const, session: session() };
      }
      return { ok: false as const, reason: result };
    },
    async refreshSession() {
      return options.refresh === false ? null : session({ access_token: "b".repeat(40), refresh_token: "s".repeat(20) });
    },
    async userIdForToken() {
      return options.tokenValid === false ? null : UUID;
    },
    async revokeSession() {
      state.logouts += 1;
    },
    async touchLastLogin() {},
    async usernameAvailable(username) {
      return !row || row.username.toLowerCase() !== username.toLowerCase();
    },
    createDesktopCode: async () => {},
    consumeDesktopCode: async () => null,
    mintSession: async () => null,
    createDownloadTicket: async () => {},
    consumeDownloadTicket: async () => null,
    downloadUrl: () => null,
  };
}

const BASE = "https://auth.example.com";

function post(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? "{}" : JSON.stringify(body),
  });
}

function get(path: string, token?: string) {
  return new Request(BASE + path, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function body(res: Response) {
  return (await res.json()) as Record<string, any>;
}

describe("game API — login contract", () => {
  it("returns the exact identity + session shape the game client parses", async () => {
    const res = await handleRequest(post("/api/game/auth/login", { username: "ShadowTank", password: "Rusted4Armor" }), fakeBackend());
    expect(res.status).toBe(200);
    const json = await body(res);
    expect(json.success).toBe(true);
    expect(json.user).toEqual({
      id: UUID,
      username: "ShadowTank",
      display_name: "THE PHANTOM",
      avatar_url: null,
      email_verified: true,
    });
    expect(Object.keys(json.session).sort()).toEqual(
      ["access_token", "expires_at", "expires_in", "refresh_token", "token_type"].sort()
    );
    expect(json.session.token_type).toBe("bearer");
    // The email must never travel to the game.
    expect(JSON.stringify(json)).not.toContain("shadow@example.com");
  });

  it("answers unknown callsign and wrong password identically (no enumeration)", async () => {
    const unknown = await handleRequest(post("/api/game/auth/login", { username: "Ghost", password: "whatever1" }), fakeBackend());
    const wrong = await handleRequest(
      post("/api/game/auth/login", { username: "ShadowTank", password: "whatever1" }),
      fakeBackend({ password: "invalid" })
    );
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    const a = await body(unknown);
    const b = await body(wrong);
    expect(a.error).toEqual(b.error);
    expect(a.error.code).toBe("AUTH_INVALID_CREDENTIALS");
  });

  it("gates unverified, suspended and banned accounts AFTER the password check", async () => {
    const unverified = await handleRequest(
      post("/api/game/auth/login", { username: "ShadowTank", password: "x" }),
      fakeBackend({ password: "unverified" })
    );
    expect(unverified.status).toBe(403);
    expect((await body(unverified)).error.code).toBe("EMAIL_NOT_VERIFIED");

    const suspended = await handleRequest(
      post("/api/game/auth/login", { username: "ShadowTank", password: "x" }),
      fakeBackend({ row: profile({ account_status: "suspended" }) })
    );
    expect(suspended.status).toBe(403);
    expect((await body(suspended)).error.code).toBe("ACCOUNT_SUSPENDED");

    const banned = await handleRequest(
      post("/api/game/auth/login", { username: "ShadowTank", password: "x" }),
      fakeBackend({ row: profile({ account_status: "banned" }) })
    );
    expect(banned.status).toBe(403);
    expect((await body(banned)).error.code).toBe("ACCOUNT_BANNED");
  });

  it("rejects a malformed body with 400 VALIDATION_ERROR", async () => {
    const res = await handleRequest(post("/api/game/auth/login", { username: "", password: "" }), fakeBackend());
    expect(res.status).toBe(400);
    expect((await body(res)).error.code).toBe("VALIDATION_ERROR");
  });
});

describe("game API — session endpoints", () => {
  it("me requires a bearer token", async () => {
    const res = await handleRequest(get("/api/game/auth/me"), fakeBackend());
    expect(res.status).toBe(401);
    expect((await body(res)).error.code).toBe("AUTH_REQUIRED");
  });

  it("me rejects an invalid token", async () => {
    const res = await handleRequest(get("/api/game/auth/me", "x".repeat(40)), fakeBackend({ tokenValid: false }));
    expect(res.status).toBe(401);
    expect((await body(res)).error.code).toBe("AUTH_INVALID_TOKEN");
  });

  it("me resolves the server-side identity", async () => {
    const res = await handleRequest(get("/api/game/auth/me", "x".repeat(40)), fakeBackend());
    expect(res.status).toBe(200);
    expect((await body(res)).user.id).toBe(UUID);
  });

  it("profile returns public fields only", async () => {
    const res = await handleRequest(get("/api/game/profile", "x".repeat(40)), fakeBackend());
    expect(res.status).toBe(200);
    const json = await body(res);
    expect(json.profile.email).toBeUndefined();
    expect(json.profile.suspension_reason).toBeUndefined();
    expect(json.profile.account_status).toBe("active");
    expect(json.profile.email_verified).toBe(true);
  });

  it("refresh rotates the session and re-checks account state", async () => {
    const res = await handleRequest(post("/api/game/auth/refresh", { refresh_token: "r".repeat(20) }), fakeBackend());
    expect(res.status).toBe(200);
    const json = await body(res);
    expect(json.session.access_token).toBe("b".repeat(40));
    expect(json.user.id).toBe(UUID);

    const dead = await handleRequest(post("/api/game/auth/refresh", { refresh_token: "r".repeat(20) }), fakeBackend({ refresh: false }));
    expect(dead.status).toBe(401);
    expect((await body(dead)).error.code).toBe("AUTH_INVALID_TOKEN");

    const banned = await handleRequest(
      post("/api/game/auth/refresh", { refresh_token: "r".repeat(20) }),
      fakeBackend({ row: profile({ account_status: "banned" }) })
    );
    expect(banned.status).toBe(403);
  });

  it("logout revokes the session and is idempotent for the client", async () => {
    const backend = fakeBackend();
    const res = await handleRequest(post("/api/game/auth/logout", {}, { Authorization: `Bearer ${"x".repeat(40)}` }), backend);
    expect(res.status).toBe(200);
    expect((await body(res)).loggedOut).toBe(true);
    expect(backend.logouts).toBe(1);

    const missing = await handleRequest(post("/api/game/auth/logout", {}), backend);
    expect(missing.status).toBe(401);
    expect((await body(missing)).error.code).toBe("AUTH_REQUIRED");
  });
});

describe("game API — routing + CORS", () => {
  it("routes by suffix (works behind a Caddy rewrite and a raw function URL)", async () => {
    const raw = new Request(`https://ref.supabase.co/functions/v1/game-api/api/game/auth/me`, {
      headers: { Authorization: `Bearer ${"x".repeat(40)}` },
    });
    const res = await handleRequest(raw, fakeBackend());
    expect(res.status).toBe(200);
  });

  it("answers preflight without granting unknown origins", async () => {
    const preflight = new Request(BASE + "/api/game/auth/login", {
      method: "OPTIONS",
      headers: { Origin: "https://tauri.localhost" },
    });
    const res = await handleRequest(preflight, fakeBackend(), { allowedOrigins: ["https://tauri.localhost"] });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://tauri.localhost");

    const denied = await handleRequest(
      new Request(BASE + "/api/game/auth/login", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }),
      fakeBackend(),
      { allowedOrigins: ["https://tauri.localhost"] }
    );
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("exposes the website-only username check", async () => {
    const taken = await handleRequest(post("/api/auth/username-available", { username: "shadowtank" }), fakeBackend());
    expect((await body(taken)).available).toBe(false);
    const free = await handleRequest(post("/api/auth/username-available", { username: "NewPilot" }), fakeBackend());
    expect((await body(free)).available).toBe(true);
  });
});
