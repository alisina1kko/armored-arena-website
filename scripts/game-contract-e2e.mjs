#!/usr/bin/env bun
/**
 * ARMORED ARENA — cross-project contract test.
 *
 * Runs the REAL game authentication client (`CentralAuthClient` from the game's
 * built `dist-server`) against the REAL new Edge Function router, served over
 * HTTP locally with a fake backend.
 *
 *   GAME_DIR="/path/to/armored-arena-overhauled" bun scripts/game-contract-e2e.mjs
 *
 * Scope, stated honestly: this proves the request/response CONTRACT and the
 * game client's parsing logic. It is NOT a live Supabase test and NOT a test of
 * the packaged desktop executable.
 *
 * The game repository is read-only here: this script imports its build output
 * and never writes to it.
 */
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { handleRequest } from "../supabase/functions/game-api/router.ts";

const UUID = "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4";
const USERNAME = "ShadowTank";
const DISPLAY = "THE PHANTOM";
const EMAIL = "shadow@example.com";
const PASSWORD = "Rusted4Armor";

let passed = 0;
let failed = 0;
const failures = [];

const ok = (name) => {
  passed += 1;
  console.log(`  PASS  ${name}`);
};
const fail = (name, detail) => {
  failed += 1;
  failures.push(name);
  console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
};
const skip = (name, reason) => console.log(`  SKIP  ${name} — ${reason}`);

const profile = {
  id: UUID,
  username: USERNAME,
  display_name: DISPLAY,
  avatar_url: null,
  email_verified: true,
  account_status: "active",
  created_at: "2026-12-07T10:15:00.000Z",
  updated_at: "2026-12-07T11:02:14.331Z",
  last_login_at: null,
  email: EMAIL,
};

let refreshCount = 0;

const backend = {
  async profileByUsername(name) {
    return name.toLowerCase() === USERNAME.toLowerCase() ? profile : null;
  },
  async profileById(id) {
    return id === UUID ? profile : null;
  },
  async passwordGrant(email, password) {
    if (email !== EMAIL) return { ok: false, reason: "invalid" };
    if (password !== PASSWORD) return { ok: false, reason: "invalid" };
    return {
      ok: true,
      session: {
        access_token: "access." + "a".repeat(40),
        refresh_token: "refresh." + "r".repeat(20),
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user_id: UUID,
      },
    };
  },
  async refreshSession(token) {
    if (!token.startsWith("refresh.")) return null;
    refreshCount += 1;
    return {
      access_token: `access.rotated${refreshCount}.` + "b".repeat(30),
      refresh_token: `refresh.rotated${refreshCount}.` + "s".repeat(20),
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user_id: UUID,
    };
  },
  async userIdForToken(token) {
    return token.includes("access.") ? UUID : null;
  },
  async revokeSession() {},
  async touchLastLogin() {},
  async usernameAvailable(name) {
    return name.toLowerCase() !== USERNAME.toLowerCase();
  },
};

/** Minimal node → fetch Request adapter. */
function toRequest(req) {
  const chunks = [];
  return new Promise((resolve) => {
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      resolve(
        new Request(`http://127.0.0.1${req.url}`, {
          method: req.method,
          headers: req.headers,
          body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
        })
      );
    });
  });
}

const server = createServer(async (req, res) => {
  const response = await handleRequest(await toRequest(req), backend);
  res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
  res.end(Buffer.from(await response.arrayBuffer()));
});

const origin = await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
});

console.log(`\nARMORED ARENA — game client ↔ Edge Function contract (${origin})\n`);

try {
  const gameDir = process.env.GAME_DIR;
  const distFile = gameDir ? join(gameDir, "dist-server", "server", "auth", "CentralAuth.js") : "";
  if (!gameDir || !existsSync(distFile)) {
    skip("real game CentralAuthClient", "set GAME_DIR to a built game repo (dist-server/server/auth/CentralAuth.js)");
  } else {
    const { CentralAuthClient, CentralAuthError } = await import(pathToFileURL(distFile).href);
    const log = { debug() {}, info() {}, warn() {}, error() {}, child() { return log; } };
    const client = new CentralAuthClient(origin, 10_000, log);

    const login = await client.login(USERNAME, PASSWORD);
    if (login?.user?.id === UUID) ok("game client receives the Supabase UUID");
    else fail("game client receives the Supabase UUID", String(login?.user?.id));
    if (login?.user?.display_name === DISPLAY) ok("game client parses the Display Name");
    else fail("game client parses the Display Name", login?.user?.display_name);
    if (login?.session?.access_token && login?.session?.refresh_token) ok("game client parses the session");
    else fail("game client parses the session");
    if (!JSON.stringify(login).includes(EMAIL)) ok("email never reaches the game client");
    else fail("email never reaches the game client");

    const me = await client.me(login.session.access_token);
    if (me?.id === UUID) ok("game client validates its token via /me");
    else fail("game client validates its token via /me");

    try {
      await client.login(USERNAME, "DefinitelyWrong1");
      fail("wrong password is rejected");
    } catch (err) {
      if (err instanceof CentralAuthError && err.code === "AUTH_INVALID_CREDENTIALS") ok("wrong password is rejected with AUTH_INVALID_CREDENTIALS");
      else fail("wrong password error code", String(err?.code));
    }

    const refreshed = await client.refresh(login.session.refresh_token);
    if (refreshed?.session?.access_token !== login.session.access_token) ok("refresh rotates the access token");
    else fail("refresh rotates the access token");
    if (refreshed?.user?.id === UUID) ok("refresh keeps the same UUID");
    else fail("refresh keeps the same UUID");

    const publicProfile = await client.profile(refreshed.session.access_token);
    if (publicProfile?.id === UUID && publicProfile.account_status === "active") ok("game client reads the public profile");
    else fail("game client reads the public profile");
    if (!JSON.stringify(publicProfile).toLowerCase().includes(EMAIL)) ok("profile payload keeps the email private");
    else fail("profile payload keeps the email private");

    await client.logout(refreshed.session.access_token);
    ok("game client logout completes");

    try {
      await client.me("not-a-token");
      fail("invalid token is rejected");
    } catch (err) {
      if (err instanceof CentralAuthError && err.status === 401) ok("invalid token is rejected with 401");
      else fail("invalid token rejection", String(err?.status));
    }
  }
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
