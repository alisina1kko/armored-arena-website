#!/usr/bin/env node
/**
 * ARMORED ARENA — verify the BUILT static output (not the source).
 *
 * Run after `bun run build`:
 *   BASE_PATH=/armored-arena SITE_ORIGIN=https://user.github.io node scripts/verify-static-output.mjs
 *   BASE_PATH=              SITE_ORIGIN=https://user.github.io node scripts/verify-static-output.mjs
 *
 * Checks the things a unit test cannot: what Next actually emitted.
 *   1. every route exists as <route>/index.html (plus 404.html)
 *   2. deep links resolve to a real file under the base path
 *   3. no internal asset URL is missing the base path
 *   4. og:image / twitter:image are absolute, single-prefix and point at a file
 *      that exists in the export
 *   5. no .env / archive / key material leaked into the artifact
 *
 * Exit code 1 on the first category of failure (all failures are printed).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(process.cwd(), "out");
const BASE_PATH = (process.env.BASE_PATH ?? "").replace(/\/+$/, "");
const SITE_ORIGIN = (process.env.SITE_ORIGIN ?? "https://example.com").replace(/\/+$/, "");

const failures = [];
const notes = [];
const fail = (message) => failures.push(message);

function readPage(rel) {
  const file = join(ROOT, rel);
  if (!existsSync(file)) {
    fail(`missing page: ${rel}`);
    return null;
  }
  return readFileSync(file, "utf8");
}

/* 1. Routes ---------------------------------------------------------------- */
const ROUTES = [
  "index.html",
  "404.html",
  "login/index.html",
  "account/index.html",
  "download/index.html",
  "reset-password/index.html",
  "auth/confirm/index.html",
  "auth/recovery/index.html",
  "auth/authorize/index.html",
];
for (const route of ROUTES) readPage(route);

/* 2 + 3. Links and assets -------------------------------------------------- */
const pages = ROUTES.map((route) => ({ route, html: readPage(route) })).filter((page) => page.html);
const internalPaths = new Set();

for (const { route, html } of pages) {
  for (const match of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    internalPaths.add(match[1]);
  }
  // A path that already contains the base path twice is always a bug.
  if (BASE_PATH && html.includes(`${BASE_PATH}${BASE_PATH}`)) {
    fail(`${route}: base path appears twice`);
  }
  if (!BASE_PATH && /\/_next\//.test(html) === false) {
    fail(`${route}: expected /_next/ assets in a root deployment`);
  }
  if (BASE_PATH) {
    for (const match of html.matchAll(/(?:href|src)="(\/_next\/[^"]*)"/g)) {
      fail(`${route}: unprefixed asset ${match[1]}`);
    }
  }
}

/** Map a public URL path to its file inside the export. */
function toFile(publicPath) {
  const rel = BASE_PATH && publicPath.startsWith(BASE_PATH) ? publicPath.slice(BASE_PATH.length) : publicPath;
  return join(ROOT, rel || "/");
}

for (const path of internalPaths) {
  if (path.startsWith("//")) continue;
  if (path.startsWith("/_next/")) continue; // checked below by directory walk
  if (!existsSync(toFile(path))) fail(`link target does not exist in the export: ${path}`);
}

// `basePath`/`assetPrefix` change the URLs, not the directory layout: the
// artifact root is the site root, so files live at out/_next/... and out/images/...
for (const prefix of ["/_next/static/chunks/", "/_next/static/media/"]) {
  const dir = toFile(prefix);
  if (!existsSync(dir)) fail(`missing asset directory: ${prefix}`);
}
if (!existsSync(toFile("/images/og-cover.jpg"))) {
  fail("missing social image in the export");
}

/* 4. Canonical links ------------------------------------------------------- */
const ROUTE_PATHS = {
  "index.html": "/",
  "login/index.html": "/login",
  "account/index.html": "/account",
  "download/index.html": "/download",
  "reset-password/index.html": "/reset-password",
  "auth/confirm/index.html": "/auth/confirm",
  "auth/recovery/index.html": "/auth/recovery",
  "auth/authorize/index.html": "/auth/authorize",
};
for (const { route, html } of pages) {
  const path = ROUTE_PATHS[route];
  if (!path) continue; // 404.html has no canonical
  // Next normalises a route canonical to its directory form (`/login/`), which
  // is exactly the URL GitHub Pages serves (and `/login` 301s to).
  const expected = `${SITE_ORIGIN}${BASE_PATH}${path}${path === "/" ? "" : "/"}`;
  const href = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
  if (!href) {
    fail(`${route}: no canonical link`);
    continue;
  }
  if (href !== expected) fail(`${route}: canonical is ${href}, expected ${expected}`);
  if (BASE_PATH && href.includes(`${BASE_PATH}${BASE_PATH}`)) fail(`${route}: doubled base path in canonical`);
  notes.push(`${route}: canonical OK`);
}

/* 5. Open Graph ------------------------------------------------------------ */
const expectedImage = `${SITE_ORIGIN}${BASE_PATH}/images/og-cover.jpg`;
for (const { route, html } of pages) {
  const og = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
  const tw = /<meta name="twitter:image" content="([^"]+)"/.exec(html)?.[1];
  if (!og) {
    fail(`${route}: no og:image`);
    continue;
  }
  if (og !== expectedImage) fail(`${route}: og:image is ${og}, expected ${expectedImage}`);
  if (tw && tw !== expectedImage) fail(`${route}: twitter:image is ${tw}`);
  if (BASE_PATH && og.includes(`${BASE_PATH}${BASE_PATH}`)) fail(`${route}: doubled base path in og:image`);
  if (!og.startsWith(SITE_ORIGIN)) fail(`${route}: og:image is not on the site origin`);
  // The referenced file must exist locally.
  const rel = og.slice(SITE_ORIGIN.length);
  if (!existsSync(toFile(rel))) fail(`${route}: og:image target missing from export (${rel})`);
  notes.push(`${route}: og:image OK`);
}

/* 6. Secret / artifact hygiene -------------------------------------------- */
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) walk(full);
    else {
      if (/^(\.env|\.env\..*|.*\.env|.*\.zip|.*\.tar|.*\.tgz|.*\.pem|.*\.key)$/.test(entry)) {
        fail(`forbidden file in artifact: ${full.slice(ROOT.length + 1)}`);
      }
    }
  }
}
walk(ROOT);

const privileged = /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_DB_URL|service_role/;
for (const { route, html } of pages) {
  if (privileged.test(html)) fail(`${route}: privileged secret name in HTML`);
}

/* Report ------------------------------------------------------------------ */
const htmlFiles = pages.length;
if (failures.length) {
  console.error(`\n✗ static output verification FAILED (${failures.length}):`);
  for (const message of failures) console.error(`  • ${message}`);
  process.exit(1);
}
console.log(
  `\n✓ static output OK — base="${BASE_PATH || "/"}" origin=${SITE_ORIGIN} pages=${htmlFiles} internal links=${internalPaths.size}`
);
