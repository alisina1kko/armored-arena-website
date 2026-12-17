/**
 * ARMORED ARENA — static asset helper.
 *
 * GitHub Pages project sites serve the build from `/<repo>/`, so any public
 * file referenced with an absolute `/images/...` path must be prefixed with the
 * build's base path. `next/link` handles routes by itself; public files do not.
 */

export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

/** Prefix an absolute public path with the deployment base path (idempotent). */
export function asset(path: string): string {
  if (!path.startsWith("/") || BASE_PATH === "") return path;
  if (path.startsWith(BASE_PATH + "/")) return path;
  return BASE_PATH + path;
}

/**
 * Absolute origin of this deployment (no trailing slash), used for auth email
 * redirects. Prefers the configured site URL; falls back to the browser origin
 * plus the base path.
 */
export function siteUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (typeof window === "undefined") return BASE_PATH;
  return window.location.origin + BASE_PATH;
}
