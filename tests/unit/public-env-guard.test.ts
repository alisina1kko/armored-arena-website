/**
 * Release-build guard (`scripts/check-public-env.mjs`).
 *
 * Proves the guard fails a release build when a required PUBLIC variable is
 * missing or malformed, passes with placeholder values, refuses a privileged
 * key in a NEXT_PUBLIC_ slot, and never echoes a value into its output.
 *
 * Run: bun test tests/unit
 */
import { describe, expect, it } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPT = join(ROOT, "scripts", "check-public-env.mjs");

/** A clean env: inherited NEXT_PUBLIC_* and the escape hatch are removed. */
function baseEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, val] of Object.entries(process.env)) {
    if (val === undefined) continue;
    if (key.startsWith("NEXT_PUBLIC_")) continue;
    if (key === "AA_ALLOW_INCOMPLETE_PUBLIC_ENV") continue;
    env[key] = val;
  }
  return env;
}

function run(extra: Record<string, string>) {
  return runWith(["--no-dotenv"], extra);
}

function runWith(flags: string[], extra: Record<string, string>) {
  const result = Bun.spawnSync({
    cmd: [process.execPath, SCRIPT, ...flags],
    cwd: ROOT,
    env: { ...baseEnv(), ...extra },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: result.exitCode,
    out: result.stdout.toString(),
    err: result.stderr.toString(),
  };
}

function runRelease(extra: Record<string, string>) {
  return runWith(["--no-dotenv", "--release"], extra);
}

const VALID = {
  NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key-not-a-real-secret",
  NEXT_PUBLIC_GAME_API_URL: "https://auth.placeholder.test",
  NEXT_PUBLIC_SITE_URL: "https://placeholder.test",
};

/** Build a JWT-shaped token whose payload carries the given role. */
function jwtWithRole(role: string): string {
  const enc = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj))
      .toString("base64")
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  return `${enc({ alg: "HS256", typ: "JWT" })}.${enc({ role })}.signature`;
}

describe("public env release guard", () => {
  it("fails when a required public variable is missing", () => {
    const { code, err } = run({});
    expect(code).toBe(1);
    expect(err).toContain("NEXT_PUBLIC_SUPABASE_URL is missing");
    expect(err).toContain("NEXT_PUBLIC_GAME_API_URL is missing");
    expect(err).toContain("NEXT_PUBLIC_SITE_URL is missing");
    expect(err).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  });

  it("passes with valid non-secret placeholder values", () => {
    const { code, out } = run(VALID);
    expect(code).toBe(0);
    expect(out).toContain("public build configuration OK");
  });

  it("rejects a malformed URL", () => {
    const { code, err } = run({ ...VALID, NEXT_PUBLIC_SITE_URL: "not-a-url" });
    expect(code).toBe(1);
    expect(err).toContain("NEXT_PUBLIC_SITE_URL is not an absolute http(s) URL");
  });

  it("rejects a trailing slash on the site URL", () => {
    const { code, err } = run({ ...VALID, NEXT_PUBLIC_SITE_URL: "https://placeholder.test/" });
    expect(code).toBe(1);
    expect(err).toContain("trailing slash");
  });

  it("rejects a privileged key placed in the public anon slot", () => {
    const { code, err } = run({ ...VALID, NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_secret_placeholder" });
    expect(code).toBe(1);
    expect(err).toContain("looks like a privileged");
  });

  it("rejects a service_role JWT placed in the public anon slot", () => {
    const { code, err } = run({ ...VALID, NEXT_PUBLIC_SUPABASE_ANON_KEY: jwtWithRole("service_role") });
    expect(code).toBe(1);
    expect(err).toContain("looks like a privileged");
  });

  it("accepts a publishable key under the alternate variable name", () => {
    const env: Record<string, string> = { ...VALID };
    delete env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_placeholder";
    const { code } = run(env);
    expect(code).toBe(0);
  });

  it("rejects a malformed base path", () => {
    const { code, err } = run({ ...VALID, NEXT_PUBLIC_BASE_PATH: "repo/" });
    expect(code).toBe(1);
    expect(err).toContain("NEXT_PUBLIC_BASE_PATH");
  });

  it("never echoes a value into its output", () => {
    const marker = "SUPER-DISTINCTIVE-VALUE-9f3a";
    const { out, err } = run({ ...VALID, NEXT_PUBLIC_SUPABASE_ANON_KEY: marker });
    expect(out).not.toContain(marker);
    expect(err).not.toContain(marker);
  });

  it("release mode rejects a localhost origin", () => {
    const { code, err } = runRelease({ ...VALID, NEXT_PUBLIC_SITE_URL: "http://localhost:3000" });
    expect(code).toBe(1);
    expect(err).toContain("NEXT_PUBLIC_SITE_URL points at a local-development host");
  });

  it("release mode rejects a placeholder domain", () => {
    const { code, err } = runRelease({ ...VALID, NEXT_PUBLIC_SITE_URL: "https://armored-arena.example.com" });
    expect(code).toBe(1);
    expect(err).toContain("placeholder domain");
  });

  it("release mode requires https", () => {
    const { code, err } = runRelease({
      NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmno.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_placeholder",
      NEXT_PUBLIC_GAME_API_URL: "https://auth.armoredarena.gg",
      NEXT_PUBLIC_SITE_URL: "http://armoredarena.gg",
    });
    expect(code).toBe(1);
    expect(err).toContain("must use https");
  });

  it("release mode accepts real https origins", () => {
    const { code, out } = runRelease({
      NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmno.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "sb_publishable_placeholder",
      NEXT_PUBLIC_GAME_API_URL: "https://auth.armoredarena.gg",
      NEXT_PUBLIC_SITE_URL: "https://armoredarena.gg",
    });
    expect(code).toBe(0);
    expect(out).toContain("public build configuration OK");
  });
});
