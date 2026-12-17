#!/usr/bin/env bun
/**
 * ARMORED ARENA — cross-project contract test #2.
 *
 * The first harness (`game-contract-e2e.mjs`) drives the game's BUILT server
 * client (`dist-server/server/auth/CentralAuth.js`). This one drives the NEWER
 * client that is bundled into the packaged desktop renderer
 * (`src/auth/CentralAuthClient.ts`, API `login(portal, user, pass)`), so both
 * known generations are exercised against the real router.
 *
 *   GAME_DIR="/path/to/armored-arena-overhauled" bun scripts/game-renderer-contract-e2e.mjs
 *
 * The game repository is READ-ONLY here: bun imports the TypeScript file, no
 * file is written and no dependency is installed inside the game tree.
 *
 * Scope, stated honestly: this proves the request/response CONTRACT and the
 * client's parsing logic against a fake backend. It is NOT a live Supabase test
 * and NOT a test of the packaged `ArmoredArena.exe`.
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
const check = (name, condition, detail) => {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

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
    if (email !== EMAIL || password !== PASSWORD) return { ok: false, reason: "invalid" };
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
    return token.startsWith("access.") ? UUID : null;
  },
  async revokeSession() {},
  async touchLastLogin() {},
  async usernameAvailable(name) {
    return name.toLowerCase() !== USERNAME.toLowerCase();
  },
};

function toRequest(req) {
  const chunks = [];
  return new Promise((resolve) => {
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      resolve(
        new Request(`http://127.0.0.1${req.url}`, {
          method: req.method,
          headers: req.headers,
          body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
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

console.log(`\nARMORED ARENA — packaged renderer client ↔ Edge Function contract (${origin})\n`);

try {
  const gameDir = process.env.GAME_DIR;
  const sourceFile = gameDir ? join(gameDir, "src", "auth", "CentralAuthClient.ts") : "";
  if (!gameDir || !existsSync(sourceFile)) {
    console.log("  SKIP  renderer client — set GAME_DIR to the game repo (src/auth/CentralAuthClient.ts)");
  } else {
    const mod = await import(pathToFileURL(sourceFile).href);
    const client = new mod.CentralAuthClient();

    const login = await client.login(origin, USERNAME, PASSWORD);
    check("renderer client logs in", login.ok === true, JSON.stringify(login).slice(0, 160));
    if (login.ok) {
      check("identity is the Supabase UUID", login.value.identity.id === UUID, login.value.identity.id);
      check("display name parses", login.value.identity.display_name === DISPLAY, login.value.identity.display_name);
      check("callsign parses", login.value.identity.username === USERNAME, login.value.identity.username);
      check(
        "session carries both tokens",
        Boolean(login.value.session.accessToken && login.value.session.refreshToken)
      );
      check("email never reaches the client", !JSON.stringify(login).toLowerCase().includes(EMAIL));

      const me = await client.me(origin, login.value.session.accessToken);
      check("renderer validates its token via /me", me.ok && me.value.id === UUID);

      const refreshed = await client.refresh(origin, login.value.session.refreshToken);
      check("refresh rotates the access token", refreshed.ok && refreshed.value.session.accessToken !== login.value.session.accessToken);
      check("refresh keeps the same UUID", refreshed.ok && refreshed.value.identity.id === UUID);

      const wrong = await client.login(origin, USERNAME, "DefinitelyWrong1");
      check(
        "wrong password is rejected with AUTH_INVALID_CREDENTIALS",
        !wrong.ok && wrong.code === "AUTH_INVALID_CREDENTIALS",
        wrong.ok ? "unexpected success" : wrong.code
      );

      const bad = await client.me(origin, "not-a-token");
      check("invalid token is rejected with 401", !bad.ok && bad.status === 401, bad.ok ? "unexpected success" : String(bad.status));

      await client.logout(origin, refreshed.ok ? refreshed.value.session.accessToken : login.value.session.accessToken);
      check("renderer logout completes without throwing", true);
    }
  }
} finally {
  server.close();
}

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
