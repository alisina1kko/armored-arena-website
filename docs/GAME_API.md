# ARMORED ARENA — Windows Game Authentication API (v1)

Contract for the future **ArmoredArena.exe** desktop client. The game shares
the central account system with the website: a player registers once on the
website, verifies their email, and logs into the game with the **same username
and password**. There are no separate game accounts.

Base URL (production): `https://YOUR-DOMAIN` — HTTPS only.
All endpoints live under `/api/game/*`.

---

## Conventions

- Request bodies are JSON, UTF-8, `Content-Type: application/json`.
- Every response uses one envelope:

```jsonc
// success
{ "success": true, ...payload }

// failure
{ "success": false, "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "..." } }
```

- Sessions are **Supabase Auth sessions**: `access_token` (JWT, ~1 h),
  `refresh_token` (rotating), `expires_at` (unix seconds).
- The **email is never returned by any game endpoint**.
- Tokens must be stored in Windows secure credential storage (DPAPI /
  Credential Manager). **Never** embed a service-role key or any server secret
  in the EXE — the game only ever talks to this API.
- The desktop game's webview and the website are browsers: they DO send
  `Origin`, so CORS matters for them. Configure the exact origins in
  `GAME_API_ALLOWED_ORIGINS`:
  `https://<user>.github.io` (the website — no path), `http://tauri.localhost`
  and `https://tauri.localhost` (the packaged game). The Node game server sends
  no `Origin` and is unaffected. Wildcards are rejected; a browser request from
  an unlisted origin receives `403 CORS_ORIGIN_REJECTED`.
- CORS is not authentication: every token-bearing route still validates the
  token, and login still verifies the password.

---

## Endpoints

### POST /api/game/auth/login

Authenticate with username + password (the website credentials).

**Request**

```json
{ "username": "ShadowTank", "password": "Rusted4Armor" }
```

**200 OK**

```json
{
  "success": true,
  "user": {
    "id": "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4",
    "username": "ShadowTank",
    "display_name": "THE PHANTOM"
  },
  "session": {
    "access_token": "eyJhbGciOi...",
    "refresh_token": "sUP3...rotating",
    "token_type": "bearer",
    "expires_in": 3600,
    "expires_at": 1765120800
  }
}
```

`user.id` is the **immutable** internal user id — all progress, stats,
achievements, inventory and multiplayer records must reference it, never the
display name.

**Errors**

| HTTP | code | when |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | missing/malformed fields |
| 401 | `AUTH_INVALID_CREDENTIALS` | unknown username **or** wrong password (identical response — no account enumeration) |
| 403 | `EMAIL_NOT_VERIFIED` | password correct but email not confirmed (verify on the website) |
| 403 | `ACCOUNT_SUSPENDED` / `ACCOUNT_BANNED` | password correct, account blocked |
| 429 | `RATE_LIMITED` | brute-force cooldown: 300 attempts/IP, 60 **failed** attempts/IP and 8 per callsign per 5 min; wait `retryAfter` seconds. The IP budgets are generous because the game server relays player logins from a single address, and a successful login clears the failure counter; the per-callsign budget is the brute-force control |
| 503 | `SUPABASE_NOT_CONFIGURED` / `AUTH_SERVICE_UNAVAILABLE` | server misconfiguration or outage |

curl example:

```bash
curl -s -X POST https://YOUR-DOMAIN/api/game/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"ShadowTank","password":"Rusted4Armor"}'
```

---

### POST /api/game/auth/refresh

Exchange a (rotating) refresh token for a fresh session. Use before every
authenticated call once `expires_at` is near.

**Request**

```json
{ "refresh_token": "<refresh_token from login/previous refresh>" }
```

**200 OK** — same shape as login, with **new** `access_token` **and** a
**rotated** `refresh_token`. The game MUST persist the new refresh token.
Reusing an old one after rotation is rejected by Supabase (replay protection).

**Errors**

| HTTP | code | when |
| --- | --- | --- |
| 401 | `AUTH_INVALID_TOKEN` | refresh token invalid, expired, revoked or replayed → send the player back to the login screen |
| 403 | `EMAIL_NOT_VERIFIED` / `ACCOUNT_SUSPENDED` / `ACCOUNT_BANNED` | account state changed since login |
| 429 | `RATE_LIMITED` | too many refresh attempts (600/IP, 60 per account, per 5 min) |

---

### POST /api/game/auth/logout

Revoke the session bound to the access token.

**Request** — `Authorization: Bearer <access_token>` (empty body)

```bash
curl -s -X POST https://YOUR-DOMAIN/api/game/auth/logout \
  -H "Authorization: Bearer <access_token>"
```

**200 OK** → `{ "success": true, "loggedOut": true }`

**Errors**: `401 AUTH_REQUIRED` (no token) / `401 AUTH_INVALID_TOKEN`
(token already invalid). Client contract: **wipe local credential storage on
any response, including 401.**

---

### GET /api/game/auth/me

Resolve the authenticated player identity from an access token (validated
server-side; client-supplied user ids are never trusted).

**Request** — `Authorization: Bearer <access_token>`

**200 OK**

```json
{
  "success": true,
  "user": {
    "id": "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4",
    "username": "ShadowTank",
    "display_name": "THE PHANTOM"
  }
}
```

**Errors**: `401 AUTH_REQUIRED | AUTH_INVALID_TOKEN`, `403` (unverified /
suspended / banned), `429 RATE_LIMITED` (300/IP per 5 min).

---

### GET /api/game/profile

Full permitted profile for in-game display (identity card, HUD, scoreboard).

**Request** — `Authorization: Bearer <access_token>`

**200 OK**

```json
{
  "success": true,
  "profile": {
    "id": "0f6d3a19-2a1e-4a52-9a21-6f2e93a1c9d4",
    "username": "ShadowTank",
    "display_name": "THE PHANTOM",
    "avatar_url": null,
    "account_status": "active",
    "email_verified": true,
    "created_at": "2026-12-07T10:15:00.000Z",
    "updated_at": "2026-12-07T11:02:14.331Z",
    "last_login_at": "2026-12-07T12:00:02.100Z"
  }
}
```

Deliberately excluded: `email` (never shown in-game), suspension_reason
(internal), any credential material. Re-fetch this periodically — display
name changes made on the website appear here without the player re-logging in.

---

## Browser-to-desktop authorization (PKCE S256)

The desktop app can sign a player in through the system browser without ever
handling their password. The flow is RFC 8252 (loopback redirect) + RFC 7636
(PKCE S256). Only an opaque, short-lived, single-use **code** travels through
the browser — never an access token, refresh token or password.

```
game ──bind 127.0.0.1:<ephemeral>──▶ browser ──▶ /auth/authorize (website)
                                                   │ user approves (explicit)
                                                   ▼
game ◀── code + state ── 127.0.0.1:<port>/callback ◀── website
  │
  └─ POST /api/game/auth/desktop/exchange { code, code_verifier, redirect_uri }
        └─▶ { user, session }   (same Supabase UUID, same session shape as login)
```

### POST /api/game/auth/desktop/authorize

Issues an opaque authorization code. The browser must already be signed in with
a **verified email** and an **active** account (otherwise `403`).

**Request** — `Authorization: Bearer <access_token>`

```json
{
  "state": "…16–128 url-safe chars…",
  "code_challenge": "…BASE64URL(SHA-256(verifier))…",
  "code_challenge_method": "S256",
  "redirect_uri": "http://127.0.0.1:53682/callback"
}
```

`redirect_uri` **must** be `http://127.0.0.1:<port>/callback` or
`http://localhost:<port>/callback`. Anything else is rejected (`400`).

**200 OK**

```json
{ "success": true, "code": "opaque-single-use-code", "expiresIn": 90 }
```

### POST /api/game/auth/desktop/exchange

Atomically consumes the code and returns the same identity + session shape as
`/api/game/auth/login`. A replay, an expired code, a wrong PKCE verifier, a
mismatched `redirect_uri`, or an account that became suspended/banned between
issuance and exchange all fail closed.

**Request** (no bearer — the code + verifier are the proof)

```json
{ "code": "opaque-single-use-code", "code_verifier": "…43–128 chars…", "redirect_uri": "http://127.0.0.1:53682/callback" }
```

**200 OK** — identical to `/api/game/auth/login` (`user` + `session`).

---

## Callsign availability (registration pre-check)

### POST /api/auth/username-available

**Request** — `{ "username": "ShadowTank" }` (no auth; rate-limited per IP).

- Valid, unused callsign → `{ "success": true, "available": true }`
- Valid, taken callsign → `{ "success": true, "available": false }`
- Malformed callsign → `400 VALIDATION_ERROR` (3–16 chars, `A-Z 0-9 _`)
- Too many checks → `429 RATE_LIMITED`

This is a convenience pre-check only: the unique index on
`username_normalized` is the real guard, and a lost race fails the signup with
`USERNAME_TAKEN`. The website calls it from the registration form.

---

## DEMO download access control

The installer URL is a **server secret** (`AA_DOWNLOAD_URL`) and is never in the
static bundle. A verified, active, signed-in player requests a short-lived
ticket; the browser then follows an authenticated redirect to the real object.

### POST /api/game/download/ticket

**Request** — `Authorization: Bearer <access_token>`

- Verified + active → `{ "success": true, "available": true, "ticket": "…", "expiresIn": 120 }`
- No installer configured server-side → `{ "success": true, "available": false }` (honest "AWAITING OPEN BETA", never a fake link)
- Unverified / suspended / banned / unauthenticated → `403` / `401`

### GET /api/game/download/file?ticket=…

Consumes the ticket once and responds `302 Found` with `Location` set to the
real installer URL (`Cache-Control: no-store`). A reused or unknown ticket is
rejected (`403`). No storage credentials are ever exposed to the browser.

---

## Recommended EXE flow

```
┌────────────────────────────────────────────────────────────┐
│ boot                                                       │
│   read tokens from DPAPI store                             │
│   ├─ none found            → show login screen             │
│   ├─ access token valid    → GET /api/game/auth/me         │
│   │                          ├─ 200  → enter game          │
│   │                          └─ 401  → try refresh         │
│   └─ try refresh: POST /api/game/auth/refresh              │
│         ├─ 200  → persist NEW tokens → enter game          │
│         ├─ 403  → blocked account: show error.message      │
│         └─ 401  → wipe store → login screen                │
│                                                            │
│ login screen                                               │
│   POST /api/game/auth/login                                │
│     ├─ 200  → persist tokens (DPAPI) → enter game          │
│     ├─ 401  → "ACCESS DENIED" (generic, per contract)      │
│     ├─ 403  → show error.message (verify email / suspended)│
│     └─ 429  → countdown retryAfter seconds                 │
│                                                            │
│ logout                                                     │
│   POST /api/game/auth/logout (best-effort)                 │
│   wipe DPAPI store regardless of status                    │
└────────────────────────────────────────────────────────────┘
```

Pseudocode (C#-flavored):

```csharp
var res = await Http.PostJsonAsync<LoginResponse>(
    $"{ApiBase}/api/game/auth/login",
    new { username = nameBox.Text.Trim(), password = passBox.Password });

if (res.Success)
{
    SecureStore.Save(res.Session.AccessToken, res.Session.RefreshToken,
                     res.Session.ExpiresAt);   // DPAPI-encrypted
    game.LoadPlayer(res.User.Id, res.User.Username, res.User.DisplayName);
}
else
{
    ui.ShowHudError(res.Error.Code, res.Error.Message);  // already player-safe
}
```

## Server-side protections you get for free

- username → email resolution happens server-side (service role) — the game
  never learns email addresses and never talks to Supabase directly;
- brute-force / credential-stuffing rate limits (per IP and per username);
- identical generic error for unknown username and wrong password;
- email verification, suspension and ban enforced on login **and** on every
  refresh;
- token validation server-side on every `/me` / `/profile` call;
- consistent JSON error envelope; no stack traces, no secrets in responses.
