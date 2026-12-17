/**
 * Security guard test — privileged secrets must stay server-side.
 * Static scan of the source tree; fails the suite if a service-role key or
 * DB URL ever leaks into client-reachable code.
 * Run: bun test tests/unit
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "bun:test";

const ROOT = join(import.meta.dir, "..", "..");
const SRC = join(ROOT, "src");

/** Files allowed to reference the service-role key / DB connection string. */
const SERVER_ONLY_ALLOWLIST = [
  "src/lib/env.ts",
  "src/lib/supabase/admin.ts",
];

const SECRET_PATTERNS = [
  /SUPABASE_SERVICE_ROLE_KEY/,
  /SUPABASE_SECRET_KEY/,
  /SUPABASE_DB_URL/,
  /SERVICE_ROLE/,
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.tsx?$/i.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe("secret hygiene", () => {
  it("never references privileged secrets outside server-only modules", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const rel = relative(ROOT, file).replace(/\\/g, "/");
      const content = readFileSync(file, "utf8");
      const isClientBundled =
        rel.startsWith("src/app/") ||
        rel.startsWith("src/components/") ||
        rel.startsWith("src/hooks/");
      const guarded = content.includes('import "server-only"');
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.test(content)) {
          if (isClientBundled || (!guarded && !SERVER_ONLY_ALLOWLIST.includes(rel))) {
            offenders.push(`${rel} → ${pattern}`);
          }
          break;
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("client components never import the admin client or service role", () => {
    for (const file of walk(join(SRC, "components")).concat(walk(join(SRC, "hooks")))) {
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("@/lib/supabase/admin");
      expect(content).not.toContain("server-only");
    }
  });

  it("keeps Prisma/SQLite free of credentials (no competing identity store)", () => {
    const schema = readFileSync(join(ROOT, "prisma", "schema.prisma"), "utf8");
    // Strip comments — the guard applies to the MODEL DEFINITIONS, not docs.
    const code = schema
      .replace(/\/\/[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .trim();
    expect(code).not.toMatch(/password/i);
    expect(code).not.toMatch(/credential/i);
    expect(code).not.toMatch(/token/i);
  });

  it("ships only placeholder env values in .env.example", () => {
    const example = readFileSync(join(ROOT, ".env.example"), "utf8");
    // Real Supabase keys have distinctive prefixes; the template must not.
    expect(example).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // JWT-shaped secrets
    expect(example).not.toMatch(/supabase\.co\/$/m); // no real project URL
    expect(example).toContain("NEXT_PUBLIC_SUPABASE_URL=");
    expect(example).toContain("SUPABASE_SERVICE_ROLE_KEY=");
  });
});
