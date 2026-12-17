# ARMORED ARENA — Static website (GitHub Pages) + unified account setup

The website is now a **fully static Next.js export**. There is no Node server,
no route handler, no middleware and no server-side session. Authentication runs
in the browser against Supabase, and the desktop game's `/api/game/*` contract
is served by one **Supabase Edge Function**.

```
GitHub Pages (static)                    Windows game (unchanged)
  marketing / login / account              DPAPI token store
  @supabase/supabase-js (publishable)            │ Bearer token
        │                                         ▼
        │                                  Node multiplayer server (unchanged)
        │                                    AA_AUTH_API_URL
        ▼                                         │
  Supabase Auth + public.profiles  ◄──  game-api Edge Function
        ▲                              (service role = function secret only)
        │                                    ▲
        └──── Caddy: /api/* → /functions/v1/game-api/* ────┘
```

Nothing about the game, the desktop client, the multiplayer server or the Turso
database was modified. The game keeps working because `/api/game/*` keeps its
exact URL, status codes and JSON shapes.

---

## 1. What changed

| Area | Before | Now |
| --- | --- | --- |
| Build | `output: "standalone"` (Node server) | `output: "export"` → `out/` |
| Auth transport | 17 Next.js route handlers, httpOnly cookies via `@supabase/ssr` | Browser Supabase client + 1 Edge Function |
| Session storage | httpOnly cookie (server-set) | First-party cookie readable by JS (see §7) |
| Session refresh | `src/proxy.ts` middleware | Supabase client (`autoRefreshToken`) |
| CSRF | Origin check in middleware | No ambient cookie auth: tokens travel in `Authorization` |
| Rate limiting | In-memory per server instance | Shared Postgres fixed window (all isolates) + isolate fallback + GoTrue limits |
| Email links | `/auth/callback` (PKCE code exchange) | `/auth/confirm` (signup) and `/auth/recovery` (reset), token_hash first |
| Game API | Next.js routes | Supabase Edge Function `game-api` |
| Username check | Service-role query inside `/api/auth/register` | `POST /api/auth/username-available` on the Edge Function |

The **screens, components, CSS, animations and assets are untouched**. The only
UI-level edits are asset paths (`asset()` prefixes the Pages base path) and two
new, on-brand link-landing pages.

---

## 2. Repository layout (new/changed files)

```
next.config.ts                          static export + basePath/assetPrefix
.github/workflows/pages.yml             build + deploy + secret guard
deploy/auth-proxy.Caddyfile             PROPOSED origin router (not deployed)
supabase/config.toml                    [functions.game-api] verify_jwt = false
supabase/functions/game-api/index.ts    Deno entrypoint
supabase/functions/game-api/router.ts   runtime-agnostic contract router
supabase/functions/game-api/backend.ts  Supabase implementation (service role)
scripts/serve-static.mjs                dependency-free preview of out/
scripts/game-contract-e2e.mjs           real game client ↔ real router (bun)
src/lib/asset.ts                        base-path aware asset()/siteUrl()
src/lib/api-types.ts                    shared result envelope
src/lib/supabase/browser.ts             publishable-key browser client
src/lib/auth/static-actions.ts          register/login/verify/recovery/profile
src/lib/api-client.ts                   path dispatcher (UI call sites unchanged)
src/hooks/use-account.ts                session hook over Supabase
src/app/auth/confirm|recovery/page.tsx  email-link landings
src/components/arena/AuthLinkLanding.tsx
tests/unit/game-api-contract.test.ts     contract tests (fake backend)
tests/unit/game-api-hardening.test.ts    cache headers, IP derivation, relay volume, routing edges
docs/STATIC_MIGRATION.md                this file
docs/OPERATOR_GUIDE.md                  step-by-step deployment runbook
```

Removed (they were the server this migration replaces): `src/app/api/**`,
`src/app/auth/callback/**`, `src/proxy.ts`, `src/lib/supabase/{server,admin,gotrue}.ts`,
`src/lib/auth/{http,profile,cors,rate-limit}.ts`, `src/lib/env.ts`, `src/lib/db.ts`,
`tests/unit/rate-limit.test.ts`, `tests/integration/run.mjs`,
`scripts/central-auth-e2e.mjs` (replaced by `scripts/game-contract-e2e.mjs`).

Untouched: every other component, `globals.css`, `tailwind.config.ts`, all
`public/` assets, the existing `supabase/migrations/*.sql` files (0001-0003 are
applied by the operator, not by this repository), `docs/GAME_API.md` (the
contract is unchanged).

---

## 3. Environment variables

Copy `.env.example` → `.env.local` for local builds. Only public values exist at
build time:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable/anon key (RLS-enforced) |
| `NEXT_PUBLIC_SITE_URL` | Public origin used for email redirects (no trailing slash) |
| `NEXT_PUBLIC_BASE_PATH` | `""` for `<user>.github.io`, `/<repo>` for a project site |
| `NEXT_PUBLIC_GAME_API_URL` | Origin of `/api/game/*` (Caddy host in front of the function) |
| `NEXT_PUBLIC_DOWNLOAD_FILE_URL` | **DEPRECATED — do not set.** Unused by the code; a static bundle must never carry a permanent installer URL. The DEMO download is gated server-side (see the `AA_DOWNLOAD_URL` Edge Function secret below). |

Edge Function secrets (Supabase dashboard → Edge Functions → Secrets):

| Secret | Purpose |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged profile/token lookups (never in the browser) |
| `SUPABASE_ANON_KEY` | Password grant + refresh calls to GoTrue |
| `GAME_API_ALLOWED_ORIGINS` | **Required for the site**: exact browser origins (Pages + Tauri + local preview). Wildcards rejected |
| `AA_DOWNLOAD_URL` | Real installer URL (object storage / CDN). Server-only; never inlined. When unset, `/api/game/download/ticket` answers `available:false` |

---

## 4. Supabase dashboard configuration

1. **URL Configuration**
   - Site URL: `https://<user>.github.io/<repo>`
   - Redirect URLs (all of them):
     - `https://<user>.github.io/<repo>/auth/confirm`
     - `https://<user>.github.io/<repo>/auth/recovery`
     - `http://localhost:4173/auth/confirm`
     - `http://localhost:4173/auth/recovery`
   - Wildcards are acceptable (`https://<user>.github.io/<repo>/**`) if the
     project allows them.
2. **Email confirmation**: keep “Confirm email” ON — it is what makes
   `email_verified` a hard gate for game access.
3. **Email templates** — replace the confirmation and recovery links so a link
   works on any device (token_hash, no PKCE verifier needed):

   ```html
   <!-- Confirm signup -->
   <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">
     Confirm your enlistment
   </a>

   <!-- Reset password -->
   <a href="{{ .SiteURL }}/auth/recovery?token_hash={{ .TokenHash }}&type=recovery">
     Set a new passcode
   </a>
   ```

   `.SiteURL` must be the Pages origin **including** the repo sub-path. The
   default templates (`{{ .ConfirmationURL }}`) still work in the same browser
   via the PKCE/implicit fallback, but not across devices.
4. **SMTP — required for real players.** The built-in sender is limited to
   **2 emails/hour per project** and refuses recipients that are not on the
   project team. Registration and recovery for real users will NOT deliver until
   a custom SMTP (Resend/Brevo/Mailgun free tiers) or the **Send Email hook** is
   configured. Both work on the free plan.
5. **The six-digit code path**: the account screen’s “6-digit code” field calls
   `verifyOtp({ type: "signup", email, token })`, which requires the OTP template
   to include `{{ .Token }}`.

---

## 5. Deploying the Edge Function

```bash
cd website
supabase login
supabase link --project-ref <PROJECT_REF>

# verify_jwt MUST be off for this function (see supabase/config.toml)
supabase functions deploy game-api --no-verify-jwt

# The WEBSITE origin is required (registration pre-check + callsign sign-in are
# browser fetches from it). Tauri origins cover the packaged game.
supabase secrets set GAME_API_ALLOWED_ORIGINS="https://<user>.github.io,http://tauri.localhost,https://tauri.localhost"
```

**The website origin is mandatory, not optional.** `Origin` is an *origin*: it
has no path, so a project site at `https://<user>.github.io/<repo>` sends
`https://<user>.github.io`. If that origin is missing, the browser blocks the
response to the callsign pre-check and to callsign sign-in, and registration
fails with `ACCOUNT SERVICE UNREACHABLE` even though the game server (no
`Origin` header) keeps working.

**Why the Tauri origins too:** the packaged Windows game is a Tauri v2 webview.
Tauri v2 serves the app from `http://tauri.localhost` on Windows unless
`useHttpsScheme` is enabled in `tauri.conf.json` (the game does not enable it), so
the browser `Origin` header on its `fetch` calls is `http://tauri.localhost`. JSON
POSTs trigger a CORS preflight; if that origin is absent, the **packaged game
cannot sign in**. Including both schemes is harmless and survives a future Tauri
change.

Configuration rules enforced by the function (`production.ts`):

* entries are comma separated and normalised to a bare origin (`https://x/repo`
  becomes `https://x`, which is the same origin to a browser);
* wildcards are rejected outright — an Origin is only ever echoed when it is an
  exact match;
* a browser request from an unlisted origin now receives `403
  CORS_ORIGIN_REJECTED` instead of doing the work invisibly;
* `OPTIONS` is answered for every path with `204`, `Cache-Control: no-store`,
  `Allow-Methods: GET, POST, OPTIONS`, `Allow-Headers: Authorization,
  Content-Type` and `Vary: Origin`. No `Allow-Credentials`: these endpoints use
  bearer tokens, never ambient cookies.

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided
to functions automatically; set them explicitly only if your project does not.

Then stand up the origin router (`deploy/auth-proxy.Caddyfile`) for the host in
`NEXT_PUBLIC_GAME_API_URL` **and** in the game server's `AA_AUTH_API_URL`.
Both must be the same origin. This is an operator step and is not performed by
this repository.

Sanity check once routed:

```bash
curl -s https://auth.example.com/health
curl -s -X POST https://auth.example.com/api/game/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"ShadowTank","password":"<password>"}'
```

---

## 6. Building and deploying the website

```bash
# local
cp .env.example .env.local     # fill in the public values
bun install
bun run build                  # → out/  (local build; no env guard)
bun run build:release          # release build: public-env guard, then build
bun run preview                # http://127.0.0.1:4173

# GitHub Pages
#   Settings → Pages → Source: GitHub Actions
#   Settings → Secrets and variables → Actions → Variables:
#     NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
#     NEXT_PUBLIC_GAME_API_URL, NEXT_PUBLIC_SITE_URL
#   push to main → .github/workflows/pages.yml builds and publishes out/
```

For a **user/org site** (`<user>.github.io`) set `NEXT_PUBLIC_BASE_PATH=""` in the
workflow; project sites use `/<repo>` (already automated from the repository
name).

**Release-build guard.** `scripts/check-public-env.mjs` (also `bun run
check:env`) validates that `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `…_PUBLISHABLE_KEY`),
`NEXT_PUBLIC_GAME_API_URL` and `NEXT_PUBLIC_SITE_URL` are present and
well-formed before a release build. It prints variable **names only**, never
values, makes no network calls, and refuses a privileged (`sb_secret_` /
`service_role`) key placed in a `NEXT_PUBLIC_*` slot. CI runs it before
`bun run build:release`, so a missing or malformed variable fails the build
instead of silently publishing a broken site.

`bun run check:env` is the development mode (a localhost `NEXT_PUBLIC_SITE_URL`
is fine). `bun run check:env:release` (also implied by `build:release`) adds the
release rules: no loopback hosts, no `example.*`/placeholder domains, and HTTPS
only — so a development origin or a placeholder can never be published.

---

## 7. Security posture (static hosting)

Honest comparison with the previous server-rendered design:

| Control | Before | Now | Notes |
| --- | --- | --- | --- |
| Credential handling | Server-side only | Browser → Supabase over TLS | Same GoTrue authority; no password is stored by the site |
| Session storage | httpOnly cookie | First-party cookie, **readable by JS**, `maxAge` 30 days | Static hosting cannot set httpOnly (only a server can issue `Set-Cookie`). XSS could exfiltrate a session; see §7 for the trade-off and the server-side alternative |
| Service-role key | Server env | Edge Function secret | Never in `NEXT_PUBLIC_*`, never in `out/` (CI guard fails the build) |
| Profile writes | Service role + RLS | RLS + column grants only | Unchanged DB rules: players can write only `display_name` / `avatar_url`; username only through `change_username()` |
| Account status | Enforced server-side on login | Enforced on login **and** on every session restore (`getMe`), in the game API, and by RLS (migration 0002) | A suspended player loses the website session on the next restore and cannot write to the profile row |
| Passcode change | — | GoTrue `updateUser`, then `signOut({ scope: "others" })` | Other browsers and old game sessions lose their refresh tokens; the tab that changed the passcode stays signed in. Best effort — if revocation fails the passcode is still changed, and the result says so |
| Canonical URLs | n/a | Absolute per-route `<link rel="canonical">` from `NEXT_PUBLIC_SITE_URL` + base path (`src/lib/seo.ts`) | Verified in the emitted HTML for both root and project-site builds, alongside `og:image` |
| Username uniqueness | Unique index + pre-check | Unique index + Edge Function pre-check; a lost race fails the signup | Migration 0002 replaces the silent `player_<hex>` fallback with an explicit `USERNAME_TAKEN` |
| Email privacy | Never returned by game routes | Never returned by game routes; `profiles.email` is readable only on your own row | Unchanged |
| Rate limiting | Per-instance memory | **Postgres-backed fixed window shared by every isolate** (migration 0002) with an isolate fallback | The earlier "per-request limiter" defect is fixed and pinned by tests |
| CSRF | Origin check | Not applicable to bearer-token calls | Supabase sends `Authorization`, not ambient cookies |
| Security headers | `next.config.ts` headers | **None** | GitHub Pages serves static files and cannot set response headers; `next.config.ts` has no `headers()` block (verified in source). Add a CDN/proxy later if required |
| Content Security Policy | n/a | **None** | No CSP `<meta>` tag exists in `src/` or in the exported `out/` HTML. A CSP cannot be set via response headers on GitHub Pages; add one via a CDN/proxy if required |

### Security headers on GitHub Pages (actual state)

GitHub Pages cannot set HTTP response headers, and this project does not add
them anywhere else:

* `next.config.ts` intentionally has no `headers()` block (a static export
  cannot apply it).
* There is **no** `<meta http-equiv="Content-Security-Policy">` tag in `src/`
  or in the exported `out/` HTML, and no `_headers` file in `public/`.
* Consequently the published site has **no** CSP, `X-Frame-Options`,
  `X-Content-Type-Options`, `Referrer-Policy` or HSTS response headers. Earlier
  wording in this document that described a "meta CSP" was inaccurate and has
  been corrected.
* If these headers are required, front the site with a CDN/proxy that can set
  response headers (for example Cloudflare) - that is an operator decision and
  is not configured in this repository.

Two additive migrations are required beyond the initial schema, and neither is
applied by this repository (see the operator guide, step 5):

* `supabase/migrations/0002_hardening.sql` - rate-limit table + RPC, atomic
  callsign reservation, suspended-account write guard.
* `supabase/migrations/0003_desktop_auth.sql` - `desktop_auth_codes` +
  `desktop_auth_create()` / `desktop_auth_consume()` and `download_tickets` +
  `download_ticket_create()` / `download_ticket_consume()`. These RPCs back the
  browser-to-desktop authorization flow and the DEMO download ticket flow; the
  Edge Function returns `500 INTERNAL_ERROR` on those routes until `0003` is
  applied.

### Rate limiting and client addresses (remediation 2026-12-10)

* The counter is **shared by every isolate**: `rate_limit_hit()` performs the
  increment and the read in one statement, so concurrent requests cannot both
  see "limit − 1". If the store is unavailable the function logs once and falls
  back to a per-isolate limiter rather than failing every login.
* Budgets are per **event type**, because the game server relays every player
  through one address (see `RATE_LIMITS` in `supabase/functions/game-api/limiter.ts`):
  login 300/IP and 60 *failed* logins/IP (reset by a success), 8 per callsign,
  1200 me/IP + 120 per account, 1200 profile/IP + 120 per account, 600 refresh/IP
  + 60 per account, 300 logout/IP, 30 callsign checks/IP — all per 5 minutes.
* The router derives the client address from the **last** `X-Forwarded-For`
  entry — the one our own edge/Caddy appended — so a caller cannot rotate fake
  addresses to bypass per-IP budgets. Caddy overwrites the header with the real
  peer address; direct calls to the function URL rely on Supabase's own appended
  value.
* Password grants executed **inside the function** are issued from Supabase's
  edge egress, not the player's IP, so they share Supabase's per-IP auth rate
  limit (default 30 sign-ins / 5 min, confirm in the dashboard). A busy game will
  hit that. Raise **Authentication → Rate Limits → Sign in / sign up** before
  launch; browser logins (which go directly to GoTrue from the player's own IP)
  are unaffected.

---

## 8. Verification status (what was and was not tested)

| Check | Status |
| --- | --- |
| TypeScript / production build | **verified locally** (see [`OPERATOR_GUIDE.md`](./OPERATOR_GUIDE.md) section 9 for the local verification commands) |
| Static export contains no server runtime | **verified** — no API routes, no middleware; `out/` is plain files |
| Base-path asset resolution | **verified** locally with a sub-path preview server |
| Visual comparison vs. pre-migration screenshots | **verified** at 1440×900 and 390×844 |
| Router contract (status codes, error codes, JSON shapes, CORS) | **verified** with an injected fake backend (`tests/unit/game-api-contract.test.ts`) |
| Real game `CentralAuthClient` against the new router | **verified** with `scripts/game-contract-e2e.mjs` (fake identity backend, real client) |
| Browser-to-desktop authorization (issue/exchange, PKCE S256, redirect binding, replay, expiry) | **verified** with an injected fake backend (`tests/unit/desktop-auth.test.ts`) |
| Download ticket issue/redeem (single use, 302 to server-held URL) | **verified** with an injected fake backend (`tests/unit/desktop-auth.test.ts`) |
| Live Supabase registration / login / recovery | **NOT verified** — requires the project URL + publishable key and a reachable Edge Function; no live credentials were used |
| Real email delivery | **NOT verified** — needs custom SMTP/Send Email hook and a real inbox |
| Packaged desktop game login | **NOT verified** here — it needs the deployed origin and the built client |
| Live browser-to-desktop PKCE sign-in / live download | **NOT verified** — needs the deployed origin, migration `0003` applied and the built client |

A mock-backend test is not a live integration test; the table above keeps that
distinction explicit.

---

## 9. Known blockers / operator actions

1. **Custom SMTP** (or Send Email hook) before any real player can verify an
   email — the built-in sender is 2/hour and team-only.
2. **Edge Function deployment + origin router** before registration works
   (the callsign pre-check is mandatory) and before the game can log in.
3. **Supabase redirect URLs** must include `/auth/confirm` and `/auth/recovery`.
4. **GitHub Pages** cannot set security headers; accept that or front the site
   with a proxy/CDN.
5. The suspended-account write guard is part of `0002_hardening.sql` (the
   `profiles_update_own` RLS policy requires `account_status = 'active'`). It
   only takes effect once `0002` is applied; verify it with the SQL in the
   operator guide, section 5.
