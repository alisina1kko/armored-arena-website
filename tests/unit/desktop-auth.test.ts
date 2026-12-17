/**
 * ARMORED ARENA — browser-to-desktop authorization + DEMO download tests.
 *
 * These run the REAL router (supabase/functions/game-api/router.ts) against a
 * stateful in-memory backend, so the security properties of the desktop PKCE
 * flow and the DEMO download gating are asserted without Deno or a live
 * Supabase project. This is a MOCK-BACKEND contract test.
 */
import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";

import {
  handleRequest,
  type Backend,
  type DesktopCodeRow,
  type Profile,
} from "../../supabase/functions/game-api/router";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";
const BASE = "https://auth.example.com";
const REDIRECT = "http://127.0.0.1:53682/callback";
const STATE = "state_0123456789_abcdef";
const VERIFIER = "v".repeat(48);

function s256(verifier: string): string {
  return createHash("sha256")
    .update(verifier)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
const CHALLENGE = s256(VERIFIER);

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

interface FakeOptions {
  profile?: Profile | null;
  downloadUrl?: string | null;
}

function makeBackend(options: FakeOptions = {}) {
  const codes = new Map<string, DesktopCodeRow & { expiresAt: number }>();
  const tickets = new Map<string, { userId: string; expiresAt: number }>();
  let current = options.profile === undefined ? profile() : options.profile;

  const backend: Backend = {
    profileByUsername: async () => current,
    profileById: async (id) => (current && current.id === id ? current : null),
    passwordGrant: async () => ({ ok: false, reason: "invalid" }),
    refreshSession: async () => null,
    userIdForToken: async (token) => (token === "valid-token" ? UUID : null),
    revokeSession: async () => {},
    touchLastLogin: async () => {},
    usernameAvailable: async () => true,
    createDesktopCode: async (input) => {
      codes.set(input.codeHash, {
        userId: input.userId,
        state: input.state,
        codeChallenge: input.codeChallenge,
        redirectUri: input.redirectUri,
        expiresAt: Date.now() + input.ttlSeconds * 1000,
      });
    },
    consumeDesktopCode: async (codeHash) => {
      const row = codes.get(codeHash);
      if (!row) return null;
      codes.delete(codeHash); // single-use, consumed even if expired
      if (row.expiresAt < Date.now()) return null;
      return { userId: row.userId, state: row.state, codeChallenge: row.codeChallenge, redirectUri: row.redirectUri };
    },
    mintSession: async (userId) => ({
      access_token: "a".repeat(40),
      refresh_token: "r".repeat(20),
      token_type: "bearer",
      expires_in: 3600,
      expires_at: 9999999999,
      user_id: userId,
    }),
    createDownloadTicket: async (input) => {
      tickets.set(input.ticketHash, { userId: input.userId, expiresAt: Date.now() + input.ttlSeconds * 1000 });
    },
    consumeDownloadTicket: async (ticketHash) => {
      const t = tickets.get(ticketHash);
      if (!t) return null;
      tickets.delete(ticketHash);
      if (t.expiresAt < Date.now()) return null;
      return t.userId;
    },
    downloadUrl: () => (options.downloadUrl === undefined ? null : options.downloadUrl),
  };

  return {
    backend,
    codes,
    tickets,
    setProfile(next: Profile | null) {
      current = next;
    },
    expireAllCodes() {
      for (const row of codes.values()) row.expiresAt = Date.now() - 1;
    },
  };
}

function post(path: string, body?: unknown, token?: string) {
  return new Request(BASE + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? "{}" : JSON.stringify(body),
  });
}

function get(path: string) {
  return new Request(BASE + path, { method: "GET" });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, any>;
}

const authorizeBody = {
  state: STATE,
  code_challenge: CHALLENGE,
  code_challenge_method: "S256",
  redirect_uri: REDIRECT,
};

async function issueCode(fake: ReturnType<typeof makeBackend>): Promise<string> {
  const res = await handleRequest(post("/api/game/auth/desktop/authorize", authorizeBody, "valid-token"), fake.backend);
  expect(res.status).toBe(200);
  const body = await json(res);
  expect(body.success).toBe(true);
  return body.code as string;
}

describe("desktop authorization — issuance", () => {
  it("issues a short-lived opaque code bound to state/challenge/redirect", async () => {
    const fake = makeBackend();
    const res = await handleRequest(post("/api/game/auth/desktop/authorize", authorizeBody, "valid-token"), fake.backend);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(typeof body.code).toBe("string");
    expect(body.expiresIn).toBeGreaterThan(0);
    expect(body.expiresIn).toBeLessThanOrEqual(120);
    expect(fake.codes.size).toBe(1);
    const stored = [...fake.codes.values()][0]!;
    expect(stored.state).toBe(STATE);
    expect(stored.codeChallenge).toBe(CHALLENGE);
    expect(stored.redirectUri).toBe(REDIRECT);
    expect(stored.userId).toBe(UUID);
  });

  it("requires a bearer token", async () => {
    const fake = makeBackend();
    const res = await handleRequest(post("/api/game/auth/desktop/authorize", authorizeBody), fake.backend);
    expect(res.status).toBe(401);
    expect((await json(res)).error.code).toBe("AUTH_REQUIRED");
  });

  it("rejects an unverified email", async () => {
    const fake = makeBackend({ profile: profile({ email_verified: false }) });
    const res = await handleRequest(post("/api/game/auth/desktop/authorize", authorizeBody, "valid-token"), fake.backend);
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("rejects a suspended account", async () => {
    const fake = makeBackend({ profile: profile({ account_status: "suspended" }) });
    const res = await handleRequest(post("/api/game/auth/desktop/authorize", authorizeBody, "valid-token"), fake.backend);
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe("ACCOUNT_SUSPENDED");
  });

  it("rejects a non-loopback or malformed redirect URI", async () => {
    const fake = makeBackend();
    const res = await handleRequest(
      post("/api/game/auth/desktop/authorize", { ...authorizeBody, redirect_uri: "https://evil.example/callback" }, "valid-token"),
      fake.backend
    );
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe("VALIDATION_ERROR");
    expect(fake.codes.size).toBe(0);
  });

  it("rejects a non-S256 challenge method", async () => {
    const fake = makeBackend();
    const res = await handleRequest(
      post("/api/game/auth/desktop/authorize", { ...authorizeBody, code_challenge_method: "plain" }, "valid-token"),
      fake.backend
    );
    expect(res.status).toBe(400);
  });
});

describe("desktop authorization — exchange", () => {
  it("exchanges a valid code + verifier for a session on the SAME Supabase UUID", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    const res = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: VERIFIER, redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.user.id).toBe(UUID);
    expect(Object.keys(body.session).sort()).toEqual(
      ["access_token", "expires_at", "expires_in", "refresh_token", "token_type"].sort()
    );
    expect(body.session.access_token.length).toBeGreaterThan(0);
    // No email must leak to the game.
    expect(JSON.stringify(body)).not.toContain("shadow@example.com");
  });

  it("rejects a wrong PKCE verifier", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    const res = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: "x".repeat(48), redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(res.status).toBe(401);
    expect((await json(res)).error.code).toBe("AUTH_INVALID_TOKEN");
  });

  it("rejects a redirect URI that differs from the one bound at issuance", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    const res = await handleRequest(
      post("/api/game/auth/desktop/exchange", {
        code,
        code_verifier: VERIFIER,
        redirect_uri: "http://127.0.0.1:1/callback",
      }),
      fake.backend
    );
    expect(res.status).toBe(401);
  });

  it("rejects a replayed code (single-use)", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    const first = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: VERIFIER, redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(first.status).toBe(200);
    const replay = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: VERIFIER, redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(replay.status).toBe(401);
  });

  it("rejects an expired code", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    fake.expireAllCodes();
    const res = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: VERIFIER, redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(res.status).toBe(401);
  });

  it("re-checks eligibility: a ban landing between issue and exchange blocks the login", async () => {
    const fake = makeBackend();
    const code = await issueCode(fake);
    fake.setProfile(profile({ account_status: "banned" }));
    const res = await handleRequest(
      post("/api/game/auth/desktop/exchange", { code, code_verifier: VERIFIER, redirect_uri: REDIRECT }),
      fake.backend
    );
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe("ACCOUNT_BANNED");
  });

  it("rejects a malformed exchange request", async () => {
    const fake = makeBackend();
    const res = await handleRequest(post("/api/game/auth/desktop/exchange", { code: "", code_verifier: "" }), fake.backend);
    expect(res.status).toBe(400);
  });
});

describe("DEMO download gating", () => {
  it("issues a ticket for a verified, active account", async () => {
    const fake = makeBackend({ downloadUrl: "https://cdn.example.com/ArmoredArena-Setup.exe" });
    const res = await handleRequest(post("/api/game/download/ticket", {}, "valid-token"), fake.backend);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.available).toBe(true);
    expect(typeof body.ticket).toBe("string");
    expect(fake.tickets.size).toBe(1);
  });

  it("reports available:false (never a fake link) when no installer is configured", async () => {
    const fake = makeBackend({ downloadUrl: null });
    const res = await handleRequest(post("/api/game/download/ticket", {}, "valid-token"), fake.backend);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.success).toBe(true);
    expect(body.available).toBe(false);
    expect(body.ticket).toBeUndefined();
  });

  it("denies an unverified account", async () => {
    const fake = makeBackend({ profile: profile({ email_verified: false }), downloadUrl: "https://cdn.example.com/x.exe" });
    const res = await handleRequest(post("/api/game/download/ticket", {}, "valid-token"), fake.backend);
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe("EMAIL_NOT_VERIFIED");
  });

  it("denies an unauthenticated request", async () => {
    const fake = makeBackend({ downloadUrl: "https://cdn.example.com/x.exe" });
    const res = await handleRequest(post("/api/game/download/ticket", {}), fake.backend);
    expect(res.status).toBe(401);
  });

  it("redeems a ticket once (302 to the real object) then rejects the replay", async () => {
    const target = "https://cdn.example.com/ArmoredArena-Setup.exe";
    const fake = makeBackend({ downloadUrl: target });
    const issue = await handleRequest(post("/api/game/download/ticket", {}, "valid-token"), fake.backend);
    const ticket = (await json(issue)).ticket as string;

    const first = await handleRequest(get(`/api/game/download/file?ticket=${encodeURIComponent(ticket)}`), fake.backend);
    expect(first.status).toBe(302);
    expect(first.headers.get("location")).toBe(target);

    const replay = await handleRequest(get(`/api/game/download/file?ticket=${encodeURIComponent(ticket)}`), fake.backend);
    expect(replay.status).toBe(403);
  });

  it("rejects an unknown ticket", async () => {
    const fake = makeBackend({ downloadUrl: "https://cdn.example.com/x.exe" });
    const res = await handleRequest(get("/api/game/download/file?ticket=not-a-real-ticket-value"), fake.backend);
    expect(res.status).toBe(403);
  });
});
