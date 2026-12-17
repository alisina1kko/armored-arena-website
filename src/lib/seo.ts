/**
 * ARMORED ARENA — one place that answers "what is the public URL of this
 * deployment?" for Open Graph, canonical links and structured data.
 *
 * Two different values are needed, and conflating them was the cause of the
 * doubled-path Open Graph bug on GitHub Pages project sites:
 *
 *   SITE_URL    — the full deployment URL, INCLUDING the repository sub-path
 *                 (`https://user.github.io/armored-arena`). Used as `og:url`.
 *   SITE_ORIGIN — the bare origin (`https://user.github.io`). Used as
 *                 `metadataBase`, because the base path is added by `asset()`.
 *
 * Both are derived from `NEXT_PUBLIC_SITE_URL`, which the operator sets at
 * build time and which must also be listed in Supabase → Authentication →
 * URL Configuration for the confirmation/recovery redirects.
 */

import { asset } from "./asset";

/**
 * Full deployment URL without a trailing slash (origin + base path).
 * The example.com fallback only applies to un-configured local builds; a
 * release build is rejected by `scripts/check-public-env.mjs` when
 * NEXT_PUBLIC_SITE_URL is missing, so a placeholder origin cannot ship.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://armored-arena.example.com")
  .trim()
  .replace(/\/+$/, "");

/** Bare origin of the deployment (no sub-path). */
export const SITE_ORIGIN = (() => {
  try {
    return new URL(SITE_URL).origin;
  } catch {
    return SITE_URL;
  }
})();

/** Absolute URL for a public FILE (origin + base path + path, exactly once). */
export function absoluteAsset(path: string): string {
  return `${SITE_ORIGIN}${asset(path)}`;
}

/**
 * Absolute canonical URL for a ROUTE.
 *
 * `path` is a route (`/`, `/login`, …) without the deployment base path, which
 * this function adds exactly once from `NEXT_PUBLIC_BASE_PATH`. Route paths must
 * never be pre-prefixed: `next/link` and the App Router apply the base path
 * themselves.
 */
export function canonical(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${SITE_ORIGIN}${asset(clean === "/" ? "/" : clean)}`;
}
