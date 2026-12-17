# ARMORED ARENA — Central Account System: Setup Guide

> **ARCHITECTURE UPDATE — STATIC WEBSITE (GitHub Pages).**
> The website is now a fully static export: there are no `/api/*` route handlers,
> no middleware and no server-side session. Authentication runs in the browser
> against Supabase, and the game's `/api/game/*` contract is served by the
> `game-api` Supabase Edge Function. Read
> [`STATIC_MIGRATION.md`](./STATIC_MIGRATION.md) for the current flow, the email
> template snippets, deployment steps and the security trade-offs.
> Everything below about the **database** (profiles, triggers, RLS, grants, RPC)
> is still exactly correct and unchanged.

One account. One username. One identity. Two platforms.

This guide explains how to configure the free-tier infrastructure that powers
registration, login, email verification, password recovery and the Windows
game authentication API.

---

## 1. Architecture overview

```
Website (Next.js 16)                Windows EXE (Tauri)
        │                                   │
        │  /api/auth/* (httpOnly cookies)   │  /api/game/auth/* (Bearer tokens)
        ▼                                   ▼
┌──────────────────────────────────────────────────────┐
│        Armored Arena API (this repository)           │
│  • authoritative validation + rate limiting          │
│  • CSRF origin checks, security headers              │
│  • service-role access (server-only, never shipped)  │
└───────────────────────────┬──────────────────────────┘
                            ▼
┌──────────────────────────────────────────────────────┐
│      Supabase Auth (GoTrue) — THE identity provider  │
│      • email + password, email verification          │
│      • recovery emails, JWT sessions, refresh tokens │
│      NO plaintext passwords outside GoTrue. Ever.    │
└───────────────────────────┬──────────────────────────┘
                            ▼
┌──────────────────────────────────────────────────────┐
│  Supabase PostgreSQL — public.profiles               │
│  1:1 with auth.users (provisioned by DB trigger)     │
│  username (unique, case-insensitive) · display_name  │
│  email_verified · account_status · RLS + column      │
│  grants: players can only touch display_name/avatar  │
└──────────────────────────────────────────────────────┘
```

Key decisions:

- **Supabase Auth owns authentication.** The app never sees or stores password
  hashes; it calls the official GoTrue API via `@supabase/supabase-js` and
  `@supabase/ssr`.
- **Browser Supabase client (publishable key only).** On a static host the
  session must live in the browser; `@supabase/ssr`'s browser client keeps it in
  a first-party cookie that JavaScript can read. That is weaker than the former
  httpOnly cookie — an explicit, documented trade-off of static hosting. The
  service-role key never enters the browser bundle.
- **`public.profiles` (Supabase PostgreSQL) owns identity data.** It is
  provisioned automatically by the `on_auth_user_created` trigger and is
  protected by RLS + column-level grants. Username changes go through the
  `change_username()` RPC only.
- **Prisma/SQLite stays untouched and unused** for identity (see the header
  comment in `prisma/schema.prisma`). It has no users/passwords today.
- **Free tier compatible.** Everything here runs on the Supabase free plan.
  Known free-tier limits are documented in section 10.

---

## 2. Create the free Supabase project

1. Go to <https://supabase.com/> → **Start your project** → sign up (free).
2. **New project**: name it `armored-arena`, pick a region close to your
   players, generate a strong database password (store it somewhere safe).
3. Wait for provisioning (~2 minutes).

## 3. Configure authentication

In the dashboard → **Authentication → Sign In / Providers**:

1. **Disable all OAuth providers** (the game must never need Google etc.).
   Only **Email** stays enabled.
2. Under **Email** → keep "Allow new users to sign up" ON.
3. **Authentication → Settings → User Sessions**: leave defaults (JWT expiry
   3600s, refresh token rotation ON). Rotation is what makes the game's
   refresh flow safe.

### Email verification (mandatory before game access)

1. **Authentication → Emails → Templates**:
   - `Confirm signup` — default template already includes both the link and
     the 6-digit code (both are supported by our UI).
   - `Reset password` — leave default.
2. **Authentication → Sign In/Providers → Email** → enable **"Confirm email"**.
   This is what makes `email_verified` a hard gate for the game API.

### Redirect URLs (production)

**Authentication → URL Configuration**:

- **Site URL**: your production origin, e.g. `https://armored-arena.example.com`
- **Redirect URLs** (add all of these):
  - `https://YOUR-DOMAIN/auth/confirm` (signup verification)
  - `https://YOUR-DOMAIN/auth/recovery` (password recovery)
  - `http://localhost:4173/auth/confirm`, `http://localhost:4173/auth/recovery`

Emails are sent with `emailRedirectTo = <origin>/auth/confirm` (signup) or
`<origin>/auth/recovery` (recovery), where `<origin>` is `NEXT_PUBLIC_SITE_URL`.
Use the `token_hash` template snippets in
[`STATIC_MIGRATION.md`](./STATIC_MIGRATION.md) so the link also works when the
email is opened on a different device.

### SMTP (REQUIRED for real players)

The built-in Supabase mail sender allows **2 emails/hour per project** and
refuses recipients that are not on the project team — real players cannot
register or recover until it is replaced. Add your
own SMTP in **Project Settings → Auth → SMTP** (free tiers of Resend, Brevo,
Mailgun etc. work). Custom sender → Settings → any address you own.

## 4. Create the database tables

Run the migrations in filename order - `0001_init.sql`, `0002_hardening.sql`,
`0003_desktop_auth.sql` (all idempotent, safe to re-run). This repository does
not apply them; it is an operator action against your own Supabase project.

```bash
# Option A - from your machine, using the postgres connection string:
#   Supabase Dashboard -> Project Settings -> Database -> Connection string -> URI
#   (scripts/apply-supabase-migrations.mjs runs every *.sql in supabase/migrations/ in order)
SUPABASE_DB_URL="postgresql://postgres:PASSWORD@db.REF.supabase.co:5432/postgres" \
  npm run supabase:migrate

# Option B - Supabase Dashboard -> SQL Editor -> New query -> Run, one file at a
# time in this order:
#   1. supabase/migrations/0001_init.sql
#   2. supabase/migrations/0002_hardening.sql
#   3. supabase/migrations/0003_desktop_auth.sql
```

What they create:

| Object | Purpose |
| --- | --- |
| `public.profiles` | Player identity: username, display_name, email mirror, email_verified, account_status, timestamps |
| unique index on `username_normalized` | case-insensitive global username uniqueness |
| unique index on `email` | fast duplicate-email checks |
| `on_auth_user_created` trigger | auto-provisions a profile at signup |
| `on_auth_user_updated` trigger | keeps email + email_verified in sync with GoTrue |
| RLS policies | players can SELECT/UPDATE **their own row only** |
| column grants | players can UPDATE **only display_name / avatar_url** - never id, username, email_verified, account_status |
| `change_username(p_username)` RPC | atomic, validated, reserved-name-aware username change |
| `public.rate_limits` + `rate_limit_hit()` (0002) | shared fixed-window rate limiter for every Edge isolate |
| `desktop_auth_codes` + `desktop_auth_create()` / `desktop_auth_consume()` (0003) | short-lived single-use browser-to-desktop authorization codes |
| `download_tickets` + `download_ticket_create()` / `download_ticket_consume()` (0003) | short-lived single-use DEMO download tickets |

Verify with the SQL in `docs/OPERATOR_GUIDE.md` section 5 (table/RPC/trigger
presence, `anon` cannot read `rate_limits`, and the `profiles_update_own` policy
requires `account_status = 'active'`). **`0003` is required** for the desktop
PKCE authorization and download-ticket routes - without it those Edge Function
routes return `500 INTERNAL_ERROR`.

## 5. Configure environment variables

Copy the template and fill in values:

```bash
cp .env.example .env.local
```

> `.env.local` must sit **inside `website/`** (next to `next.config.ts`).
> Next.js does not load an `.env` from the parent folder; put only
> `NEXT_PUBLIC_*` values here and keep `SUPABASE_SERVICE_ROLE_KEY` in the
> Supabase dashboard only.

| Variable | Where it comes from | Scope |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project Settings → API → Project URL | public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project Settings → API → anon/publishable key | public |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API → service_role key | **server-only** |
| `SUPABASE_DB_URL` | Project Settings → Database → URI (for migrations only) | **server-only** |
| `NEXT_PUBLIC_SITE_URL` | your production origin, e.g. `https://arena.example.com` | public |
| `AA_DOWNLOAD_URL` | **server-only** Edge Function secret — the real installer URL. The site never carries a permanent installer link: `/api/game/download/ticket` issues a single-use ticket and `/api/game/download/file?ticket=…` answers a server-controlled **HTTP 302** to this URL. When unset, the API returns `available:false` and the site shows an honest "AWAITING OPEN BETA" state. | **server** |
| `NEXT_PUBLIC_DOWNLOAD_FILE_URL` | **DEPRECATED — do not set.** Unused by the code; a static bundle must never carry a permanent installer URL. Kept only as a documented tombstone. | n/a |
| `GAME_API_ALLOWED_ORIGINS` | **required for the site**: exact browser origins allowed to call `/api/game/*` — `https://<user>.github.io` (Pages, no path), `http://tauri.localhost`, `https://tauri.localhost`; wildcards rejected | server |
> The service-role key grants full database access. It is **not** referenced
> anywhere in `src/`; it exists only as a Supabase Edge Function secret, read
> from the Deno environment in `supabase/functions/game-api/backend.ts`
> (`SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`). The browser client
> (`src/lib/supabase/browser.ts`) uses only the publishable/anon key.
>
> Isolation is enforced by:
>
> * `scripts/check-public-env.mjs` (release guard) - refuses a privileged key
>   placed in a `NEXT_PUBLIC_*` slot;
> * `.github/workflows/pages.yml` - fails the build if `out/` contains
>   `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL` or `service_role`;
> * `scripts/verify-static-output.mjs` - scans the emitted HTML for the same
>   privileged names;
> * `tests/unit/secrets.test.ts` - fails the suite if any `src/` file references
>   a privileged secret pattern.

**Production note (standalone build):** `NEXT_PUBLIC_*` variables are inlined
at build time. Set them in the environment when running `npm run build`, not
only at runtime.

## 6. Test website registration

```bash
npm run dev   # http://localhost:3000
```

1. Visit `/login?mode=enlist` → register with username + email + password.
   On success you land on the "ENLISTMENT RECEIVED" panel.
2. Without SMTP configured: enter the 6-digit code from the Supabase email, or
   confirm the user manually in **Authentication → Users → ⋯ → Confirm email**.
3. Log in at `/login` with **username or email + password** — both resolve to
   the same account.
4. Visit `/account` → change display name (e.g. `THE PHANTOM`), try username
   change, change passcode. Check `/download` shows the verified-uplink chip.

## 7. Test the game authentication API

The game API is no longer part of the website build. It lives in
`supabase/functions/game-api` and is reached through the auth origin
(`NEXT_PUBLIC_GAME_API_URL` / `AA_AUTH_API_URL`):

```bash
# health probe
curl https://YOUR-AUTH-DOMAIN/health

# game login (this is what the EXE will do)
curl -s -X POST https://YOUR-AUTH-DOMAIN/api/game/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"ShadowTank","password":"Rusted4Armor"}'

# authenticated call
curl -s https://YOUR-AUTH-DOMAIN/api/game/auth/me \
  -H "Authorization: Bearer <access_token>"
```

Full request/response contract: see [`docs/GAME_API.md`](./GAME_API.md).

Automated suites:

```bash
bun test                    # unit tests, including the game API contract
bun run test:contract       # real game CentralAuthClient ↔ new Edge router
GAME_DIR="/path/to/armored-arena-overhauled" bun run test:contract
```

`test:contract` serves the real router over HTTP with an injected fake backend
and drives the real game `CentralAuthClient` through login, `/me`, refresh,
profile and logout. It proves the **contract**, not a live provider. Without
`GAME_DIR` the game half is reported as SKIPPED, never silently passed.

Live checks require a deployed project: see section 8 of
[`STATIC_MIGRATION.md`](./STATIC_MIGRATION.md) for the exact distinction between
mock, local-build and live results.

## 8. Browser-to-desktop authorization (PKCE S256)

The packaged desktop game signs in through the system browser instead of
collecting a password inside the app. The flow follows RFC 8252 (native apps)
and RFC 7636 (PKCE, S256) and is implemented on both sides:

* website: `src/components/arena/AuthorizeExperience.tsx` (`/auth/authorize`) and
  the Edge Function routes `/api/game/auth/desktop/authorize` and
  `/api/game/auth/desktop/exchange` (`supabase/functions/game-api/router.ts`);
* game: `src/auth/DesktopAuth.ts`, `src/auth/CentralAuthClient.ts` and the Rust
  loopback listener in `src-tauri/src/lib.rs` (`desktop_oauth_login`).

### Flow

1. **Start.** The game generates a random PKCE `code_verifier`, its S256
   `code_challenge` and a random `state`, then binds an ephemeral listener on
   `127.0.0.1` only and opens the system browser at
   `<portal>/auth/authorize?state=...&code_challenge=...&code_challenge_method=S256&redirect_uri=http://127.0.0.1:<port>/callback`.
2. **Website authorization.** The page validates the request shape (state length,
   43-128 char challenge, method `S256`, loopback redirect URI with an ephemeral
   port). It requires an authenticated, email-verified, active account; if the
   visitor is not signed in it links to `/login` and returns them to the same
   authorize URL afterwards.
3. **Explicit consent.** The page shows the account callsign and an explicit
   **AUTHORIZE / CANCEL** choice. Nothing is issued until the user clicks
   AUTHORIZE. On approval the page calls
   `POST /api/game/auth/desktop/authorize` with the user's Supabase access token
   (Bearer) and the validated `state`, `code_challenge`, `code_challenge_method`
   and `redirect_uri`.
4. **Short-lived single-use code.** The Edge Function re-checks the bearer token,
   verified email and active status, then stores `sha256(code)` (never the code
   itself) with the user id, state, challenge and redirect URI, expiring after
   **90 seconds**. It returns the opaque code to the page.
5. **Callback.** The page redirects only that opaque `code` and `state` to the
   exact loopback `redirect_uri`. No access token, refresh token, password or
   service key ever enters the callback URL.
6. **Exchange.** The game's Rust listener accepts exactly one request on
   `127.0.0.1`, checks the `Host` header against its own `127.0.0.1:<port>`
   (DNS-rebinding defence), checks the path is `/callback`, and compares `state`
   in constant time. It then calls
   `POST /api/game/auth/desktop/exchange` with `code`, `code_verifier` and
   `redirect_uri`.
7. **Consumption.** The Edge Function consumes the code atomically
   (`UPDATE ... WHERE consumed_at IS NULL AND expires_at > now() RETURNING`), so
   a replay or a concurrent second exchange fails closed. It then verifies the
   stored `redirect_uri` matches and that `BASE64URL(SHA256(code_verifier))`
   equals the stored challenge. A mismatch returns `401 AUTH_INVALID_TOKEN`.
8. **Same UUID.** On success the function mints a fresh Supabase session for the
   **exact** user id the code was bound to (and fails closed if the minted
   session's user id differs) and returns the same `user` + `session` shape as
   `/api/game/auth/login`. The game therefore signs in as the same Supabase Auth
   UUID as the website account - no second account is created.

### Security properties

| Property | How it is enforced |
| --- | --- |
| Request-bound state | `state` is generated by the game, echoed through the website and checked in constant time by the Rust callback and again in the game client |
| PKCE S256 | Challenge stored at issue time; verifier checked at exchange time via SHA-256 |
| Explicit user consent | `/auth/authorize` requires a click on AUTHORIZE; CANCEL returns `error=access_denied` |
| Short-lived single-use code | 90-second TTL; atomic consume; a second exchange returns 401 |
| Replay protection | Single-use `consumed_at` update; expired rows are rejected |
| Account-substitution protection | The code is bound to the authenticated user id; the minted session must belong to that exact UUID |
| Redirect binding | The redirect URI must match the exact loopback URI recorded at issuance |
| Loopback only | Rust binds `127.0.0.1:0` and validates the `Host` header; non-loopback redirect URIs are rejected by the Edge Function |
| Eligibility re-check | Verified email + active account are checked at both issue and exchange time |

### Required configuration

* **Migration `0003_desktop_auth.sql`** must be applied - it creates
  `desktop_auth_codes` and the `desktop_auth_create` / `desktop_auth_consume`
  RPCs. Without it the authorize/exchange routes return `500 INTERNAL_ERROR`.
* **Edge Function `game-api`** deployed with `--no-verify-jwt` (the exchange is
  authenticated by the code + PKCE, not by a Supabase JWT).
* **`GAME_API_ALLOWED_ORIGINS`** must include the website origin
  (`https://<user>.github.io`) and the Tauri origins
  (`http://tauri.localhost`, `https://tauri.localhost`).
* **`NEXT_PUBLIC_GAME_API_URL`** (website) and the game's `AA_AUTH_API_URL` must
  point at the same HTTPS origin (the Caddy auth origin), because the game
  client reduces the portal URL to its origin.
* **Supabase Auth**: email confirmation ON, and the account must be signed in on
  the website before authorizing.
* No secret is required in the browser for this flow; the service-role key stays
  in the Edge Function only.

## 9. The Windows EXE (already integrated)

The actual game source (`armored-arena-overhauled`) is integrated: it has no
user database of its own and authenticates through the shared backend below.
The contract remains available for any other client:

1. Implement login against `POST /api/game/auth/login` (username + password —
   no OAuth, no Google, no Discord).
2. Store `access_token`, `refresh_token`, `expires_at` in Windows secure
   credential storage (DPAPI `CryptProtectData` / Windows Credential Manager /
   WinWebAuthn-style storage) — **never** in plaintext files, registry or
   `%APPDATA%` JSON.
3. Before each authenticated call, check `expires_at`; refresh via
   `POST /api/game/auth/refresh` when expired (persist the rotated
   `refresh_token`).
4. Fetch identity via `GET /api/game/auth/me` and display via
   `GET /api/game/profile` — always re-read `display_name` from the backend so
   website edits appear in-game.
5. On logout, call `POST /api/game/auth/logout` with the access token, then
   wipe the credential store regardless of the HTTP status.
6. **Never** embed `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL` or any other
   server secret in the EXE. The anon key alone is NOT needed by the game —
   all privileged resolution happens server-side.
7. HTTPS only in production. Error handling contract is in
   [`docs/GAME_API.md`](./GAME_API.md).

Implemented in the game repo (see its `docs/UNIFIED_ACCOUNTS.md`):

- `server/auth/CentralAuth.ts` — HTTP client for `/api/game/auth/*`.
- `server/auth/AuthService.ts` — login / session validation / logout, with
  per-IP and per-username brute-force throttling; no credential storage.
- `src/ui/AuthGate.ts` — username + password gate, loading/error states,
  session expiry handling, website links for registration/recovery.
- `src/auth/SessionStore.ts` + `src-tauri/src/lib.rs` — DPAPI-encrypted token
  storage (`auth_store_save/load/clear` Rust commands). No plaintext
  passwords, no Supabase keys inside the EXE.
- `AA_AUTH_API_URL` points the game at this website; production refuses a
  cleartext or loopback URL.

## 10. Free-tier limitations (documented, not hidden)

| Limitation | Impact | Mitigation |
| --- | --- | --- |
| Supabase built-in email sender is rate-limited (~2–4/h) | testing only | add free custom SMTP (Resend/Brevo) |
| Rate limiting is a Postgres fixed window (`rate_limit_hit`, migration 0002) | one extra database round-trip per request | apply 0002; the function falls back to a per-isolate limiter if the store is unavailable |
| Supabase free project pauses after 1 week of inactivity | scheduled logins keep it warm, or upgrade | none needed for dev |
| RLS is bypassed by the service-role client | by design; every service-role code path is server-side and rate-limited | keep the key server-only (guarded by tests) |
| Username change has no cooldown | players could churn names | add a `username_changed_at` column + check in `change_username()` when needed |

## 11. Moderation (suspension / ban)

Suspend or ban an account from the SQL Editor:

```sql
update public.profiles
   set account_status = 'suspended', suspension_reason = 'tos-violation'
 where username_normalized = 'shadowtank';

-- reinstate:
update public.profiles
   set account_status = 'active', suspension_reason = null
 where username_normalized = 'shadowtank';
```

Suspended/banned players are rejected at login (website shows a specific
message only after a correct password) and at every game refresh.
