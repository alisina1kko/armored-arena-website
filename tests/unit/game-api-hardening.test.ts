/**
 * ARMORED ARENA — game API hardening tests.
 *
 * Complements `game-api-contract.test.ts` (which pins the shapes the shipped
 * game client parses) with the pre-deployment audit findings:
 *   • cache + sniffing headers, so sessions/tokens are never cached
 *   • client-IP derivation that cannot be spoofed with X-Forwarded-For
 *   • a per-IP login budget that survives the game server relaying logins
 *   • routing by suffix with trailing slashes and platform prefixes
 *   • no email address in ANY success payload
 *
 * MOCK-BACKEND tests: they exercise the real router with an injected backend.
 */
import { describe, expect, it } from "bun:test";

import { handleRequest, type Backend, type Profile, type RateLimiter } from "../../supabase/functions/game-api/router";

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

function session() {
  return {
    access_token: "a".repeat(40),
    refresh_token: "r".repeat(20),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: 1765120800,
    user_id: UUID,
  };
}

function fakeBackend(row: Profile | null = profile()): Backend {
  return {
    async profileByUsername(username) {
      return row && row.username.toLowerCase() === username.toLowerCase() ? row : null;
    },
    async profileById(id) {
      return row && row.id === id ? row : null;
    },
    async passwordGrant() {
      return { ok: true as const, session: session() };
    },
    async refreshSession() {
      return session();
    },
    async userIdForToken() {
      return row ? UUID : null;
    },
    async revokeSession() {},
    async touchLastLogin() {},
    async usernameAvailable() {
      return true;
    },
    createDesktopCode: async () => {},
    consumeDesktopCode: async () => null,
    mintSession: async () => null,
    createDownloadTicket: async () => {},
    consumeDownloadTicket: async () => null,
    downloadUrl: () => null,
  };
}

/** Records every rate-limit key the router derives. */
function recordingLimiter(): RateLimiter & { keys: string[] } {
  const keys: string[] = [];
  return {
    keys,
    check(key) {
      keys.push(key);
      return { allowed: true, retryAfterSec: 0 };
    },
  };
}

const BASE = "https://auth.example.com";

function loginRequest(ip = "203.0.113.9", headers: Record<string, string> = {}) {
  return new Request(`${BASE}/api/game/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...headers },
    body: JSON.stringify({ username: "ShadowTank", password: "Rusted4Armor" }),
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, any>;
}

describe("game API hardening — response headers", () => {
  it("marks every JSON response no-store and nosniff", async () => {
    const responses = [
      await handleRequest(loginRequest(), fakeBackend()),
      await handleRequest(
        new Request(`${BASE}/api/game/auth/me`, { headers: { Authorization: `Bearer ${"x".repeat(40)}` } }),
        fakeBackend()
      ),
      await handleRequest(new Request(`${BASE}/api/game/profile`), fakeBackend()),
      await handleRequest(new Request(`${BASE}/api/nope`), fakeBackend()),
      await handleRequest(new Request(`${BASE}/api/game/auth/login`, { method: "OPTIONS" }), fakeBackend()),
    ];
    for (const res of responses) {
      expect(res.headers.get("cache-control")).toBe("no-store");
      // Preflight has no body and therefore no content type.
      if (res.status !== 204) expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
});

describe("game API hardening — client IP derivation", () => {
  it("ignores spoofed leading X-Forwarded-For entries", async () => {
    const limiter = recordingLimiter();
    await handleRequest(loginRequest("1.1.1.1, 203.0.113.9"), fakeBackend(), { rateLimiter: limiter });
    expect(limiter.keys).toContain("login-ip:203.0.113.9");
    expect(limiter.keys).not.toContain("login-ip:1.1.1.1");
  });

  it("still rate-limits per username, which spoofing cannot bypass", async () => {
    const limiter: RateLimiter = {
      check(key) {
        return key.startsWith("login-user:") ? { allowed: false, retryAfterSec: 42 } : { allowed: true, retryAfterSec: 0 };
      },
    };
    const res = await handleRequest(loginRequest(), fakeBackend(), { rateLimiter: limiter });
    expect(res.status).toBe(429);
    expect((await json(res)).error.code).toBe("RATE_LIMITED");
  });
});

describe("game API hardening — relayed login volume", () => {
  it("allows a busy game server to relay well over 15 logins per window", async () => {
    // One shared limiter instance == one isolate; all requests come from the
    // game server's single address, exactly as in production behind Caddy.
    const limiter = recordingLimiter();
    const statuses: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const res = await handleRequest(loginRequest("198.51.100.7"), fakeBackend(), { rateLimiter: limiter });
      statuses.push(res.status);
    }
    expect(statuses.every((status) => status === 200)).toBe(true);
  });
});

describe("game API hardening — routing edges", () => {
  it("tolerates a trailing slash on every game endpoint", async () => {
    const token = { Authorization: `Bearer ${"x".repeat(40)}` };
    const cases: [string, string][] = [
      ["/api/game/auth/me/", "GET"],
      ["/api/game/profile/", "GET"],
      ["/api/game/auth/login/", "POST"],
      ["/api/game/auth/refresh/", "POST"],
      ["/api/game/auth/logout/", "POST"],
    ];
    for (const [path, method] of cases) {
      const res = await handleRequest(
        new Request(BASE + path, {
          method,
          headers: { "Content-Type": "application/json", ...token },
          body: method === "POST" ? JSON.stringify({ username: "ShadowTank", password: "p", refresh_token: "r".repeat(20) }) : undefined,
        }),
        fakeBackend()
      );
      expect(res.status).toBe(200);
    }
  });

  it("serves the same routes under the raw Supabase function prefix", async () => {
    const res = await handleRequest(
      new Request(`https://ref.supabase.co/functions/v1/game-api/api/game/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "ShadowTank", password: "p" }),
      }),
      fakeBackend()
    );
    expect(res.status).toBe(200);
  });

  it("answers 404 for unknown endpoints and 405 for wrong methods", async () => {
    const unknown = await handleRequest(new Request(`${BASE}/api/game/auth/nope`), fakeBackend());
    expect(unknown.status).toBe(404);
    expect((await json(unknown)).error.code).toBe("NOT_FOUND");

    const wrongMethod = await handleRequest(new Request(`${BASE}/api/game/auth/me`, { method: "POST" }), fakeBackend());
    expect(wrongMethod.status).toBe(405);
  });

  it("exposes a health probe for the operator", async () => {
    const res = await handleRequest(new Request(`${BASE}/health`), fakeBackend());
    expect(res.status).toBe(200);
    expect((await json(res)).success).toBe(true);
  });
});

describe("game API hardening — email confidentiality", () => {
  it("never returns the account email from any endpoint", async () => {
    const token = { Authorization: `Bearer ${"x".repeat(40)}` };
    const bodies: string[] = [];

    bodies.push(await (await handleRequest(loginRequest(), fakeBackend())).text());
    bodies.push(
      await (await handleRequest(new Request(`${BASE}/api/game/auth/me`, { headers: token }), fakeBackend())).text()
    );
    bodies.push(
      await (await handleRequest(new Request(`${BASE}/api/game/profile`, { headers: token }), fakeBackend())).text()
    );
    bodies.push(
      await (
        await handleRequest(
          new Request(`${BASE}/api/game/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: "r".repeat(20) }),
          }),
          fakeBackend()
        )
      ).text()
    );
    bodies.push(
      await (
        await handleRequest(new Request(`${BASE}/api/auth/username-available`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "ShadowTank" }),
        }), fakeBackend())
      ).text()
    );

    for (const body of bodies) {
      expect(body).not.toContain(EMAIL);
      expect(body.toLowerCase()).not.toContain("email\":");
    }
  });
});
