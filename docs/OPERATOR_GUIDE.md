# ARMORED ARENA — Operator Guide (static site + shared accounts)

Everything here is an **operator action on your own infrastructure**. The website
repository only contains code and configuration; nothing in this guide has been
executed or deployed. Replace every `<PLACEHOLDER>` with your own value and never
paste real secrets into an issue, a chat or a commit.

Order matters: steps 1–6 give you a working account API, step 7 puts it at the
origin the game expects, step 8 publishes the site that uses it.

---

## 0. What you need before starting

| Item | Example / note |
| --- | --- |
| Supabase project | free plan is enough to start |
| GitHub repository for `website/` | the workflow assumes `website/` is the repo root |
| A host that can terminate TLS and proxy `/api/*` | the machine that runs the game server is fine |
| A domain or subdomain for the account API | `auth.<your-domain>` |
| SMTP credentials (Resend / Brevo / Mailgun / …) | required for real verification mail |

Two facts that decide several settings below:

* **The game requires the API at the ROOT of an origin.** `AA_AUTH_API_URL` is
  reduced to its origin by the game client, so a path prefix (`/functions/v1/…`)
  cannot be used. That is what the Caddy proxy in step 7 is for.
* **The packaged Windows game's webview origin is `http://tauri.localhost`**
  (Tauri v2 default). Its JSON POSTs are CORS preflighted, so that exact origin
  must be on the allow-list (step 6).

---

## 1. Create the Supabase project and read the public keys

1. Create a project at `https://supabase.com/dashboard`.
2. **Project Settings → API**:
   * copy the **Project URL** → this is `NEXT_PUBLIC_SUPABASE_URL`;
   * copy the **publishable / anon** key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
     (newer projects label it `sb_publishable_…`);
   * the **service-role / secret** key is for the Edge Function only (step 6).
     It must never appear in `NEXT_PUBLIC_*`, in `.env.local`, in the repo, or in
     the built site.

## 2. URL configuration and redirect URLs

**Authentication → URL Configuration**

* **Site URL**: the public origin of the site **including** the Pages sub-path
  for a project site:
  * user/org site: `https://<user>.github.io`
  * project site:  `https://<user>.github.io/<repo>`
* **Redirect URLs** — add each of these exactly:
  * `https://<user>.github.io/<repo>/auth/confirm`
  * `https://<user>.github.io/<repo>/auth/recovery`
  * `http://127.0.0.1:4173/auth/confirm` (local preview)
  * `http://127.0.0.1:4173/auth/recovery`

Wildcards (`https://<user>.github.io/<repo>/**`) are acceptable if your project
allows them; the two explicit paths above are safer.

**Authentication → Sign In / Providers → Email**

* Keep **Confirm email** ON. It is what makes `email_verified` a hard gate before
  the game lets a player in.

## 3. Email templates (cross-device safe links)

**Authentication → Email Templates** — replace the links so they carry
`token_hash`, which works even when the mail is opened on a phone:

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

`.SiteURL` must include the repo sub-path for a project site. The default
`{{ .ConfirmationURL }}` still works in the same browser (PKCE), but not across
devices.

The account screen also accepts a six-digit code; that path needs the OTP
template to include `{{ .Token }}`.

## 4. SMTP or the Send Email Hook (required before real players)

The built-in sender allows **2 emails per hour and only to project team
addresses** — real players cannot register or recover with it.

* **Project Settings → Auth → SMTP**: add host, port, username, password and a
  from-address you own (free tiers of Resend/Brevo/Mailgun are enough). With
  custom SMTP the default limit becomes 30/hour and is configurable under
  **Authentication → Rate Limits**.
* *Alternative:* **Authentication → Hooks → Send Email** pointing at your own
  service if you prefer to render and send yourself.

Do not send test mail to third parties. Test with an inbox you control.

## 5. Apply the database migrations (once, in order)

There are **three** migration files in `supabase/migrations/`. Apply them in
filename order:

| Order | File | What it creates | Needed for |
| --- | --- | --- | --- |
| 1 | `0001_init.sql` | `public.profiles`, the `on_auth_user_*` triggers, RLS + column grants, `change_username()` | Registration, profiles, every login |
| 2 | `0002_hardening.sql` | `public.rate_limits` + `rate_limit_hit()`, atomic callsign reservation (`handle_new_user()`), suspended-account write guard | Shared rate limiting, honest `USERNAME_TAKEN` |
| 3 | `0003_desktop_auth.sql` | `public.desktop_auth_codes` + `desktop_auth_create()` / `desktop_auth_consume()`, `public.download_tickets` + `download_ticket_create()` / `download_ticket_consume()` | **Browser-to-desktop authorization and DEMO download tickets** |

All three files are idempotent and safe to re-run. **`0003` is required**: without
it the Edge Function's `desktop_auth_create` / `desktop_auth_consume` and
`download_ticket_create` / `download_ticket_consume` RPCs do not exist, so
`POST /api/game/auth/desktop/authorize`, `POST /api/game/auth/desktop/exchange`
and `POST /api/game/download/ticket` fail with a `500 INTERNAL_ERROR`.

### Local preparation (no production contact)

These steps only read the repository; they do not touch the Supabase project:

```bash
cd website
ls supabase/migrations            # expect 0001_init.sql, 0002_hardening.sql, 0003_desktop_auth.sql
node scripts/check-public-env.mjs # public build variables (names only, no network)
```

`scripts/apply-supabase-migrations.mjs` reads every `*.sql` in
`supabase/migrations/`, sorts the filenames, and runs each file in its own
transaction. It only connects when `SUPABASE_DB_URL` is set, so nothing happens
until the operator supplies that value.

### Applying to the real Supabase project (operator action)

This repository does **not** apply migrations. Run one of the two options below
yourself, after the local preparation above:

```bash
# Option A - from your machine, with the Postgres URI from
#   Dashboard -> Project Settings -> Database -> Connection string -> URI
#   (the postgres role is required; the service-role API key cannot run DDL)
SUPABASE_DB_URL="postgresql://postgres:<DB_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres" \
  bun run supabase:migrate
```

```text
# Option B - Supabase Dashboard -> SQL Editor -> New query -> Run, one file at a
# time, in this exact order:
#   1. supabase/migrations/0001_init.sql
#   2. supabase/migrations/0002_hardening.sql
#   3. supabase/migrations/0003_desktop_auth.sql
```

Do not skip `0003` when applying by hand: Option A picks it up automatically,
but the SQL Editor does not.

### Verification (run in Supabase Dashboard -> SQL Editor)

```sql
-- 0001: profiles, triggers, RPC
select to_regclass('public.profiles')                         as profiles;
select proname from pg_proc
 where proname in ('change_username','handle_new_user','set_updated_at');
select tgname from pg_trigger where tgname in ('on_auth_user_created','on_auth_user_updated');

-- 0002: shared rate limiter + suspended-account write guard
select to_regclass('public.rate_limits')                      as rate_limits;
select proname from pg_proc where proname = 'rate_limit_hit';
select has_table_privilege('anon','public.rate_limits','select') as anon_can_read_rate_limits; -- expect false
select polname, pg_get_expr(polwithcheck, polrelid) as with_check
  from pg_policy where polname = 'profiles_update_own';        -- expect account_status = 'active'

-- 0003: desktop authorization + download tickets
select to_regclass('public.desktop_auth_codes')               as desktop_auth_codes;
select to_regclass('public.download_tickets')                 as download_tickets;
select proname from pg_proc where proname in
  ('desktop_auth_create','desktop_auth_consume','download_ticket_create','download_ticket_consume');
```

Expected: every table/RPC/trigger above exists, `anon_can_read_rate_limits` is
`false`, and `profiles_update_own` includes `account_status = 'active'`. If any
`0003` object is missing, desktop sign-in and download tickets will fail - apply
`0003_desktop_auth.sql` before continuing.

## 6. Deploy the Edge Function

```bash
cd website
supabase login
supabase link --project-ref <PROJECT_REF>

# verify_jwt MUST be off for this function (declared in supabase/config.toml)
supabase functions deploy game-api --no-verify-jwt

# Browser/webview origins allowed to READ responses (see note below)
# Browser origins allowed to call the API. The SITE origin is required:
# registration's callsign pre-check and callsign sign-in are browser fetches.
# `Origin` has no path, so a project site still sends https://<user>.github.io.
supabase secrets set GAME_API_ALLOWED_ORIGINS="https://<user>.github.io,http://tauri.localhost,https://tauri.localhost"
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
into functions automatically. If your project does not do that, set them with
`supabase secrets set` — never in the repository.

**Why `--no-verify-jwt`:** the Node game server calls these endpoints with no
Supabase key at all, and the endpoints authenticate themselves (GoTrue password
grant, or `admin.auth.getUser` for bearer calls). The platform check would reject
every login with 401 before the handler runs.

**Why the site origin:** `https://<user>.github.io` is where the page runs. Without
it the browser rejects the response to the callsign pre-check (registration) and
to callsign sign-in, and the site reports `ACCOUNT SERVICE UNREACHABLE` while the
game server keeps working.

**Why the Tauri origins:** the packaged game is a Tauri v2 webview served from
`http://tauri.localhost` on Windows (`https://…` only when `useHttpsScheme` is
enabled in `tauri.conf.json`). Posting JSON triggers a CORS preflight; if that
origin is not allowed, the **packaged game cannot sign in** — the game server is
unaffected because it sends no `Origin`.

Rules enforced by the function: entries are normalised to bare origins, wildcards
are rejected, and a browser request from an unlisted origin gets `403
CORS_ORIGIN_REJECTED`. Add `http://localhost:4173,http://127.0.0.1:4173` while
testing the local preview.

## 7. Put the API at the game's origin (Caddy)

Copy [`deploy/auth-proxy.Caddyfile`](../deploy/auth-proxy.Caddyfile) to the host
that will own `auth.<your-domain>`, then:

1. replace `auth.example.com` with `auth.<your-domain>`;
2. replace `PROJECT_REF` with your Supabase project ref;
3. point DNS (`A`/`AAAA`) at that host;
4. allow inbound TCP **80** (ACME challenge) and **443**;
5. run `caddy validate --config auth-proxy.Caddyfile` (must print a valid
   configuration), then start Caddy, e.g. `caddy run --config /etc/caddy/Caddyfile`.

**Version floor: Caddy ≥ 2.8** (`encode zstd`). The file sets
`header_up Host {upstream_hostport}`: Supabase routes by hostname, and Caddy older
than 2.11.1 forwards the client's `Host` unchanged, which makes the edge answer
for the wrong project (404/400). On 2.11+ the line is redundant but harmless.

Caddy obtains the certificate automatically; the game client refuses non-HTTPS
origins unless they are loopback, so plain HTTP will not work.

Checks:

```bash
curl -sS -i https://auth.<your-domain>/health          # 200
curl -sS -o /dev/null -w "%{http_code}\n" \
  -X POST https://auth.<your-domain>/api/game/auth/login \
  -H 'Content-Type: application/json' -d '{}'          # 400 (validation, not 404)
```

The `400` proves the rewrite reached the function. A `404` means the proxy path
is wrong.

## 8. Publish the website on GitHub Pages

1. Put `website/` at the root of the repository and push to `main`.
2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions → Variables** — add:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://<PROJECT_REF>.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | publishable/anon key |
   | `NEXT_PUBLIC_GAME_API_URL` | `https://auth.<your-domain>` |
   | `NEXT_PUBLIC_SITE_URL` | `https://<user>.github.io/<repo>` |

   These are public build inputs, not secrets. The workflow sets
   `NEXT_PUBLIC_BASE_PATH=/<repo>` automatically and publishes only `out/`.
4. Push (or run **Actions → Deploy static site → Run workflow**).

For a **user/org site** (`<user>.github.io`), set `NEXT_PUBLIC_BASE_PATH: ""` in
the workflow and adjust the redirect URLs in step 2.

The workflow fails the build if the artifact contains a privileged secret name,
an `.env`, a key or an archive — so a mistake cannot be published silently.

## 9. Local verification (no production impact)

```bash
cd website
cp .env.example .env.local          # fill the public values only
bun install
bun run typecheck
bun run test                        # unit + contract tests, mock backend
bun run build                       # → out/ (local; no env guard)
bun run build:release               # release build: public-env guard, then build
bun run preview                     # http://127.0.0.1:4173 (base path aware)

# Verify what was actually emitted (base path, Open Graph, leaks):
BASE_PATH=/<repo> SITE_ORIGIN=https://<user>.github.io node scripts/verify-static-output.mjs

# Contract tests against the REAL game clients (read-only; needs a built game):
GAME_DIR=/path/to/armored-arena-overhauled bun run test:contract            # dist-server client
GAME_DIR=/path/to/armored-arena-overhauled bun run test:contract:renderer   # packaged renderer client
```

**Where `.env.local` lives.** It must be inside `website/` (the directory with
`next.config.ts`). Next.js does **not** read an `.env` in the parent folder — a
populated file one level up is silently ignored, and the build falls back to
placeholder canonical/OG URLs. Only `NEXT_PUBLIC_*` values belong here; the
service-role key never does.

**Local vs release validation.** `bun run check:env` accepts a localhost
`NEXT_PUBLIC_SITE_URL` (development). `bun run check:env:release` — used by CI
and by `build:release` — additionally rejects loopback hosts, `example.*`
placeholders and non-HTTPS origins, so a development origin cannot be published
by accident.

If a build fails with `next/font/google … Module not found`
("queries have exactly one entry"), the Turbopack font cache is stale — delete
`.next` and rebuild. CI always starts clean.

Windows/Git Bash: prefix base-path assignments with `MSYS_NO_PATHCONV=1` or Git
Bash rewrites `/repo` into a filesystem path.

Contract test against the real game client (needs a built game checkout):

```bash
GAME_DIR="/path/to/armored-arena" bun run test:contract
```

## 10. Going-live smoke test (in this order)

### Prerequisites (all must be true before starting)

- Migrations `0001`, `0002` **and `0003`** applied (the section 5 verification
  SQL returns every object; `0003` is what makes desktop authorization and
  download tickets work).
- Edge Function `game-api` deployed with `--no-verify-jwt` and
  `GAME_API_ALLOWED_ORIGINS` containing the Pages origin plus
  `http://tauri.localhost` and `https://tauri.localhost` (section 6).
- Custom SMTP configured and a test inbox you control (section 4).
- Supabase URL Configuration: Site URL plus the `/auth/confirm` and
  `/auth/recovery` redirect URLs (section 2), and the token_hash email templates
  (section 3).
- The auth origin (Caddy, section 7) reachable over HTTPS and identical to both
  `NEXT_PUBLIC_GAME_API_URL` and the game's `AA_AUTH_API_URL`.
- GitHub Pages published with the four `NEXT_PUBLIC_*` Actions Variables
  (section 8).
- Optional: `AA_DOWNLOAD_URL` set to a real installer URL if the download flow
  is part of the test (when unset, `/api/game/download/ticket` correctly answers
  `available:false`).

### Checks

1. Register on the published site with an inbox you control -> confirmation mail
   arrives -> link opens `/auth/confirm` -> account console loads.
2. Log out, log in with the **email**, then log in with the **callsign**.
3. Change the display name; confirm it persists after a reload (session restore).
4. Request a password reset, complete it, log in with the new passcode.
5. `POST /api/game/auth/login` with the same callsign from `curl` -> 200 + session.
6. Launch the packaged game and sign in; verify progress is tied to the same UUID.
7. Browser-to-desktop authorization: start "Sign in with browser" in the packaged
   game -> the system browser opens `/auth/authorize?...` -> the page shows the
   account callsign and an explicit **AUTHORIZE / CANCEL** choice -> approve ->
   the browser returns to `http://127.0.0.1:<port>/callback?code=...&state=...`
   -> the game exchanges the code and signs in as the **same Supabase UUID** as
   the website account. Confirm:
   - the callback URL contains only an opaque `code` and `state` (never a token);
   - an expired code (wait longer than 90 s) is rejected;
   - reusing the same code is rejected (single use);
   - CANCEL returns `error=access_denied` and the game does not sign in.
8. If `AA_DOWNLOAD_URL` is set: on `/download`, a verified account receives a
   ticket and is redirected (302) to the installer; reloading the same ticket URL
   is rejected. If it is unset, `/download` shows the honest "not available"
   state and no fake link.

If step 5 fails with `404`, the proxy rewrite is wrong. If step 6 fails while 5
passes, the Tauri origin is missing from `GAME_API_ALLOWED_ORIGINS`. If step 7
fails with `INTERNAL_ERROR`, migration `0003` is probably missing. If logins
start returning `429` under load, see the rate-limit notes in
[`STATIC_MIGRATION.md`](./STATIC_MIGRATION.md) section 7.

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `AUTH BACKEND OFFLINE` on the site | `NEXT_PUBLIC_SUPABASE_URL` / key missing at build time | set the repo variables and rebuild |
| CI fails at “Guard — required public build variables” | a `NEXT_PUBLIC_*` variable is missing or malformed (the message names it) | add/fix the Actions Variable; the guard prints names only, never values |
| Confirmation mail never arrives | built-in SMTP (2/hour, team-only) | configure SMTP (step 4) |
| `EMAIL NOT VERIFIED` in the game | player never confirmed | resend from the account page |
| Game says login failed, `curl` works | CORS preflight rejected | add `http://tauri.localhost` to `GAME_API_ALLOWED_ORIGINS` |
| `404` from `/api/game/...` | Caddy rewrite/host mismatch | re-check step 7 |
| `429` at busy times | shared egress IP hitting Supabase auth limits | raise Auth → Rate Limits (report §8) |
| Site loads but images 404 | wrong base path | set `NEXT_PUBLIC_BASE_PATH` to `/<repo>` |
