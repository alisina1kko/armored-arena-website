#!/usr/bin/env node
/**
 * ARMORED ARENA — apply Supabase PostgreSQL migrations.
 *
 * Runs every .sql file in supabase/migrations/ (sorted) against the Supabase
 * database using the SUPABASE_DB_URL connection string. All migrations are
 * written to be idempotent, so re-running is safe.
 *
 * Usage:
 *   SUPABASE_DB_URL="postgresql://postgres:...@db.xxx.supabase.co:5432/postgres" \
 *     npm run supabase:migrate
 *
 * Where to find SUPABASE_DB_URL:
 *   Supabase Dashboard → Project Settings → Database → Connection string → URI
 *   (use the direct connection or the session pooler URL; the migration needs
 *   the `postgres` role, which the API service-role key cannot provide).
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = join(__dirname, "..", "supabase", "migrations");

function fail(msg) {
  console.error(`\n[x] ${msg}`);
  process.exit(1);
}

const rawUrl = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || "";
if (!rawUrl || rawUrl.startsWith("file:")) {
  fail(
    "SUPABASE_DB_URL is not set.\n" +
      "  Get it from Supabase Dashboard → Project Settings → Database →\n" +
      "  Connection string → URI, then run:\n" +
      '  SUPABASE_DB_URL="postgresql://..." npm run supabase:migrate'
  );
}

// Supabase direct connections require TLS.
const usesSsl = !/sslmode=disable/i.test(rawUrl);

const client = new pg.Client({
  connectionString: rawUrl,
  ssl: usesSsl ? { rejectUnauthorized: false } : undefined,
});

if (!existsSync(MIGRATIONS_DIR)) fail(`Migrations directory not found: ${MIGRATIONS_DIR}`);

const files = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (files.length === 0) fail(`No .sql migrations found in ${MIGRATIONS_DIR}`);

console.log(`[>] Connecting to Supabase PostgreSQL…`);
await client.connect();
console.log(`[i] Connected. Found ${files.length} migration(s): ${files.join(", ")}`);

let applied = 0;
for (const file of files) {
  const sqlText = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
  process.stdout.write(`[>] Applying ${file} … `);
  try {
    await client.query("BEGIN");
    await client.query(sqlText); // simple query protocol: multi-statement safe
    await client.query("COMMIT");
    console.log("OK");
    applied++;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* connection-level failure */
    }
    console.log("FAILED");
    fail(`Migration ${file} failed: ${err.message}`);
  }
}

console.log(`\n[✓] ${applied}/${files.length} migration(s) applied successfully.`);
console.log("[i] Verify in Supabase Studio → Table Editor → public.profiles");

await client.end();
