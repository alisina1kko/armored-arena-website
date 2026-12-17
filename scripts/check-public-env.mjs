#!/usr/bin/env node
/**
 * ARMORED ARENA — release-build guard for the PUBLIC build variables.
 *
 * A static export inlines every NEXT_PUBLIC_* value at build time. If one is
 * missing the build still succeeds and silently ships a broken site (auth
 * offline, canonical/og URLs on a placeholder origin, callsign checks 404).
 * This guard fails the release build instead.
 *
 * It checks PRESENCE and SHAPE only:
 *   • NEXT_PUBLIC_SUPABASE_URL          absolute http(s) URL
 *   • NEXT_PUBLIC_SUPABASE_ANON_KEY     non-empty, and NOT a privileged key
 *     (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY — either name is accepted)
 *   • NEXT_PUBLIC_GAME_API_URL          absolute http(s) URL
 *   • NEXT_PUBLIC_SITE_URL              absolute http(s) URL, no trailing slash
 *   • NEXT_PUBLIC_BASE_PATH (optional)  "" or "/segment" (no trailing slash)
 *
 * It never prints a value, never contacts the network, and never needs real
 * credentials — placeholder values pass. Only the variable NAME appears in
 * any message, so this is safe to run in CI logs.
 *
 * Usage:
 *   node scripts/check-public-env.mjs            # strict (release build)
 *   node scripts/check-public-env.mjs --no-dotenv  # ignore local .env files
 *   node scripts/check-public-env.mjs --release    # reject loopback + placeholder origins
 *
 * Local convenience: unless --no-dotenv is given, `.env.local` then `.env` are
 * read (only filling variables that are not already set), matching Next's
 * precedence closely enough for validation. `next dev` is never guarded.
 *
 * `--release` additionally refuses a local-development origin (localhost /
 * 127.0.0.1 / ::1) and known placeholder domains, and requires https. Use it
 * for anything that will be published; plain mode is for local builds.
 *
 * Emergency escape hatch (NOT for CI): AA_ALLOW_INCOMPLETE_PUBLIC_ENV=1 turns
 * failures into loud warnings and exits 0.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = new Set(process.argv.slice(2));
const useDotenv = !args.has("--no-dotenv");
const quiet = args.has("--quiet");
const releaseMode = args.has("--release") || process.env.AA_ENV_GUARD_RELEASE === "1";
const allowIncomplete = process.env.AA_ALLOW_INCOMPLETE_PUBLIC_ENV === "1";

/* Minimal .env loader (no dependency). Only fills unset variables. ---------- */
function loadEnvFile(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Z0-9_]+$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

if (useDotenv) {
  const root = resolve(process.cwd());
  loadEnvFile(resolve(root, ".env.local"));
  loadEnvFile(resolve(root, ".env"));
}

/* Helpers ------------------------------------------------------------------ */
const failures = [];
const passes = [];
const notes = [];

function value(name) {
  return (process.env[name] ?? "").trim();
}

function isAbsoluteHttpUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/** True for a loopback / local-development hostname. */
function isLoopbackHost(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "0.0.0.0" ||
      host === "[::1]" ||
      host === "::1" ||
      host.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}

/** True for a documented placeholder / example domain that must never ship. */
function isPlaceholderHost(raw) {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return (
      /(^|\.)example\.(com|org|net|test)$/.test(host) ||
      /(^|\.)invalid$/.test(host) ||
      /(^|\.)placeholder\./.test(host) ||
      host.includes("your-domain") ||
      host.includes("armored-arena.example")
    );
  } catch {
    return false;
  }
}

/** True when the key looks like a Supabase service-role / secret key. */
function looksPrivileged(raw) {
  if (/^sb_secret_/i.test(raw)) return true;
  if (/service[_-]?role/i.test(raw)) return true;
  const match = /^ey[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/.exec(raw);
  if (match) {
    try {
      const payload = JSON.parse(
        Buffer.from(match[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
      );
      if (payload && typeof payload === "object" && payload.role === "service_role") return true;
    } catch {
      /* not decodable — fall through to the shape checks */
    }
  }
  return false;
}

function requireUrl(name) {
  const raw = value(name);
  if (!raw) {
    failures.push(`${name} is missing — set it as a GitHub Actions Variable for the release build`);
    return;
  }
  if (!isAbsoluteHttpUrl(raw)) {
    failures.push(`${name} is not an absolute http(s) URL`);
    return;
  }
  if (releaseMode) {
    if (isLoopbackHost(raw)) {
      failures.push(`${name} points at a local-development host — a release build needs the public HTTPS origin`);
      return;
    }
    if (isPlaceholderHost(raw)) {
      failures.push(`${name} points at a placeholder domain — set the real public origin before releasing`);
      return;
    }
    if (!raw.startsWith("https://")) {
      failures.push(`${name} must use https in a release build`);
      return;
    }
  }
  passes.push(name);
}

/* Checks ------------------------------------------------------------------- */
requireUrl("NEXT_PUBLIC_SUPABASE_URL");
requireUrl("NEXT_PUBLIC_GAME_API_URL");
requireUrl("NEXT_PUBLIC_SITE_URL");

const siteUrl = value("NEXT_PUBLIC_SITE_URL");
if (siteUrl && /\/$/.test(siteUrl)) {
  failures.push("NEXT_PUBLIC_SITE_URL must not end with a trailing slash");
}
if (siteUrl && /\/\//.test(siteUrl.replace(/^https?:\/\//, ""))) {
  failures.push("NEXT_PUBLIC_SITE_URL must not contain a doubled slash in its path");
}

const anonKey = value("NEXT_PUBLIC_SUPABASE_ANON_KEY") || value("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
if (!anonKey) {
  failures.push(
    "NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) is missing — the browser client needs the public key"
  );
} else if (looksPrivileged(anonKey)) {
  failures.push(
    "NEXT_PUBLIC_SUPABASE_ANON_KEY looks like a privileged (service-role/secret) key — use the publishable/anon key only"
  );
} else {
  passes.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
}

const basePath = value("NEXT_PUBLIC_BASE_PATH");
if (basePath) {
  if (!basePath.startsWith("/")) {
    failures.push("NEXT_PUBLIC_BASE_PATH must be empty or start with '/'");
  } else if (/\/$/.test(basePath) || basePath.includes("//")) {
    failures.push("NEXT_PUBLIC_BASE_PATH must not end with '/' or contain '//'");
  } else {
    passes.push("NEXT_PUBLIC_BASE_PATH");
  }
}

/* Report ------------------------------------------------------------------- */
if (!quiet && passes.length) {
  console.log(`✓ public build configuration OK (${passes.join(", ")})`);
}
if (notes.length) for (const note of notes) console.log(`• ${note}`);

if (failures.length) {
  const header = allowIncomplete
    ? `⚠ public build configuration INCOMPLETE (${failures.length}) — continuing because AA_ALLOW_INCOMPLETE_PUBLIC_ENV=1`
    : `✗ public build configuration INVALID (${failures.length}):`;
  console.error(header);
  for (const message of failures) console.error(`  • ${message}`);
  if (!allowIncomplete) {
    console.error(
      "\nThis is a release build. Fix the variables above (names only shown) and rebuild."
    );
    process.exit(1);
  }
}

process.exit(0);
