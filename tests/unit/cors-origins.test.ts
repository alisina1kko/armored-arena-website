/**
 * CORS tests for the published site, the packaged game and local development.
 *
 * Regression: the audit found that every document told the operator to allow
 * only the Tauri origins. Registration (callsign pre-check) and callsign login
 * are browser fetches from the GitHub Pages origin, so following the runbook
 * made both fail. The Pages origin is now part of the documented configuration
 * and this suite pins the behaviour.
 *
 * CATEGORY: LOCAL TEST (real router/handler, fake backend).
 */
import { describe, expect, it } from "bun:test";

import { buildProductionHandler, normalizeOrigin, parseAllowedOrigins } from "../../supabase/functions/game-api/production";
import type { Backend, Profile } from "../../supabase/functions/game-api/router";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";

const PROFILE: Profile = {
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
};

const BACKEND: Backend = {
  profileByUsername: async (username) => (username.toLowerCase() === "shadowtank" ? PROFILE : null),
  profileById: async (id) => (id === UUID ? PROFILE : null),
  passwordGrant: async () => ({
    ok: true,
    session: {
      access_token: "a".repeat(40),
      refresh_token: "r".repeat(20),
      token_type: "bearer",
      expires_in: 3600,
      expires_at: 9999999999,
      user_id: UUID,
    },
  }),
  refreshSession: async () => null,
  userIdForToken: async () => UUID,
  revokeSession: async () => {},
  touchLastLogin: async () => {},
  usernameAvailable: async (username) => username.toLowerCase() !== "shadowtank",
    createDesktopCode: async () => {},
    consumeDesktopCode: async () => null,
    mintSession: async () => null,
    createDownloadTicket: async () => {},
    consumeDownloadTicket: async () => null,
    downloadUrl: () => null,
};

const PAGES = "https://user.github.io";
const TAURI_HTTP = "http://tauri.localhost";
const TAURI_HTTPS = "https://tauri.localhost";
const DEV = "http://localhost:4173";

// The exact shape an operator should set, including the trailing slash and
// spaces people actually paste, plus a hostile wildcard that must be dropped.
const CONFIGURED = ` ${PAGES}/, ${TAURI_HTTP},${TAURI_HTTPS} , ${DEV},* `;

function handler() {
  return buildProductionHandler({
    env: { get: (name) => (name === "GAME_API_ALLOWED_ORIGINS" ? CONFIGURED : undefined) },
    backend: BACKEND,
  });
}

const preflight = (origin: string, path = "/api/game/auth/login") =>
  new Request(`https://auth.example.com${path}`, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
  });

describe("CORS — origin parsing", () => {
  it("normalises a configured path to a bare origin", () => {
    expect(normalizeOrigin("https://user.github.io/repo/")).toBe("https://user.github.io");
    expect(normalizeOrigin("HTTPS://User.GitHub.IO")).toBe("https://user.github.io");
    expect(normalizeOrigin(" http://localhost:4173 ")).toBe("http://localhost:4173");
  });

  it("rejects wildcards, schemes it cannot vouch for and junk", () => {
    expect(normalizeOrigin("*")).toBeNull();
    expect(normalizeOrigin("https://*.example.com")).toBeNull();
    expect(normalizeOrigin("file:///etc/passwd")).toBeNull();
    expect(normalizeOrigin("not an origin")).toBeNull();
    expect(normalizeOrigin("")).toBeNull();
  });

  it("dedupes and keeps the four legitimate origins", () => {
    const parsed = parseAllowedOrigins(CONFIGURED);
    expect(parsed.sort()).toEqual([PAGES, TAURI_HTTP, TAURI_HTTPS, DEV].sort());
  });

  it("is empty (deny-all for browsers) when unset", () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins("")).toEqual([]);
  });
});

describe("CORS — runtime behaviour", () => {
  it("answers preflight for every allowed origin with that exact origin echoed", async () => {
    const handle = handler();
    for (const origin of [PAGES, TAURI_HTTP, TAURI_HTTPS, DEV]) {
      const res = await handle(preflight(origin));
      expect(res.status).toBe(204);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
      expect(res.headers.get("access-control-allow-methods")).toContain("POST");
      expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("authorization");
      expect(res.headers.get("access-control-allow-credentials")).toBeNull(); // bearer auth, not cookies
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("does not reflect an unrecognised origin", async () => {
    const handle = handler();
    const res = await handle(preflight("https://evil.example"));
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("rejects a browser request from an unrecognised origin instead of serving it silently", async () => {
    const handle = handler();
    const res = await handle(
      new Request("https://auth.example.com/api/auth/username-available", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
        body: JSON.stringify({ username: "NewGuy" }),
      })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("CORS_ORIGIN_REJECTED");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("serves the registration pre-check to the GitHub Pages origin (regression)", async () => {
    const handle = handler();
    const res = await handle(
      new Request("https://auth.example.com/api/auth/username-available", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: PAGES },
        body: JSON.stringify({ username: "NewGuy" }),
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(PAGES);
    expect((await res.json()).available).toBe(true);
  });

  it("serves callsign login to the GitHub Pages origin (regression)", async () => {
    const handle = handler();
    const res = await handle(
      new Request("https://auth.example.com/api/game/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: PAGES },
        body: JSON.stringify({ username: "ShadowTank", password: "Rusted4Armor" }),
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(PAGES);
    const body = await res.json();
    expect(body.session.access_token).toBeTruthy();
    expect(body.user.email).toBeUndefined();
  });

  it("keeps the packaged game's Tauri origin working", async () => {
    const handle = handler();
    for (const origin of [TAURI_HTTP, TAURI_HTTPS]) {
      const res = await handle(
        new Request("https://auth.example.com/api/game/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({ username: "ShadowTank", password: "Rusted4Armor" }),
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe(origin);
    }
  });

  it("never blocks the game server (it sends no Origin)", async () => {
    const handle = handler();
    const res = await handle(
      new Request("https://auth.example.com/api/game/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: "ShadowTank", password: "Rusted4Armor" }),
      })
    );
    expect(res.status).toBe(200);
  });
});
