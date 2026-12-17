import type { NextConfig } from "next";

/**
 * ARMORED ARENA — STATIC (GitHub Pages) BUILD
 *
 * The website is a pure static export: no Node server, no route handlers, no
 * middleware. Everything dynamic (auth, profile writes) runs in the browser
 * against Supabase; the game's `/api/game/*` contract is served by the
 * Supabase Edge Function in `supabase/functions/game-api` (see docs/STATIC_MIGRATION.md).
 *
 * GitHub Pages project sites live under `/<repo>/`, so the base path is
 * injected at build time:
 *   NEXT_PUBLIC_BASE_PATH=""            → user/org site (https://user.github.io)
 *   NEXT_PUBLIC_BASE_PATH="/armored-arena" → project site
 */
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: "export",
  // Emit `route/index.html` so GitHub Pages resolves deep links without a
  // server-side rewrite.
  trailingSlash: true,
  reactStrictMode: false,
  poweredByHeader: false,
  // `/_next/*` assets must be requested through the repo sub-path.
  assetPrefix: basePath || undefined,
  basePath: basePath || undefined,
  images: {
    // Next's image optimizer needs a server; static export requires the
    // original files to be served as-is.
    unoptimized: true,
  },
  // NOTE: headers() is intentionally absent — GitHub Pages cannot set response
  // headers. Security posture is documented in docs/STATIC_MIGRATION.md.
  // typescript.ignoreBuildErrors stays REMOVED: type errors fail the build.
};

export default nextConfig;
