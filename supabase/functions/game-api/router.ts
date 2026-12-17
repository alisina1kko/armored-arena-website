/**
 * ARMORED ARENA — game account API (Supabase Edge Function) — router.
 *
 * This file contains NO runtime-specific or vendor-specific code: it takes a
 * standard `Request` and returns a standard `Response`. That makes the contract
 * testable with plain `node`/`bun` (see tests/unit/game-api-contract.test.ts)
 * without Deno, Docker or a live Supabase project.
 *
 * Contract (unchanged, see website/docs/GAME_API.md):
 *   POST /api/game/auth/login     {username, password}
 *   GET  /api/game/auth/me        Authorization: Bearer <access_token>
 *   POST /api/game/auth/refresh   {refresh_token}
 *   POST /api/game/auth/logout    Authorization: Bearer <access_token>
 *   GET  /api/game/profile        Authorization: Bearer <access_token>
 *
 * Website-only helper (never reachable by the game server):
 *   POST /api/auth/username-available {username} → {available}
 *
 * Routing is by URL SUFFIX, so the same function works behind
 *   https://<auth-host>/api/game/auth/login        (Caddy rewrite)
 *   https://<ref>.supabase.co/functions/v1/game-api/api/game/auth/login
 * without depending on the platform-specific path prefix.
 */

/* -------------------------------------------------------------------------- */
/* Backend contract                                                           */
/* -------------------------------------------------------------------------- */

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  email_verified: boolean;
  account_status: "active" | "suspended" | "banned";
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  email?: string | null;
}

export interface Session {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  expires_at: number;
  user_id: string;
}

export type PasswordGrant =
  | { ok: true; session: Session }
  | { ok: false; reason: "invalid" | "unverified" | "rate_limited" };

export interface Backend {
  /** Privileged, indexed lookup — the ONLY place a username maps to an email. */
  profileByUsername(username: string): Promise<Profile | null>;
  profileById(id: string): Promise<Profile | null>;
  /** GoTrue password grant; enforces email confirmation itself. */
  passwordGrant(email: string, password: string): Promise<PasswordGrant>;
  refreshSession(refreshToken: string): Promise<Session | null>;
  userIdForToken(accessToken: string): Promise<string | null>;
  revokeSession(accessToken: string): Promise<void>;
  touchLastLogin(id: string): Promise<void>;
  usernameAvailable(username: string): Promise<boolean>;
  /* --- Browser-to-desktop authorization (opaque, single-use codes) --- */
  createDesktopCode(input: DesktopCodeInput): Promise<void>;
  consumeDesktopCode(codeHash: string): Promise<DesktopCodeRow | null>;
  /** Mint a fresh Supabase session for a known user id (service side only). */
  mintSession(userId: string): Promise<Session | null>;
  /* --- DEMO download tickets (short-lived, single-use) --- */
  createDownloadTicket(input: { ticketHash: string; userId: string; ttlSeconds: number }): Promise<void>;
  consumeDownloadTicket(ticketHash: string): Promise<string | null>;
  /** The real installer URL (a server secret) or null when not configured. */
  downloadUrl(): string | null;
}

export interface DesktopCodeInput {
  codeHash: string;
  userId: string;
  state: string;
  codeChallenge: string;
  redirectUri: string;
  ttlSeconds: number;
}

export interface DesktopCodeRow {
  userId: string;
  state: string;
  codeChallenge: string;
  redirectUri: string;
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

/* Desktop authorization request shapes (validated before any work is done). */
const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
const CODE_RE = /^[A-Za-z0-9_-]{20,200}$/;
/** Only IPv4 loopback (or the literal `localhost`) with an ephemeral port. */
const LOOPBACK_REDIRECT_RE = /^http:\/\/(127\.0\.0\.1|localhost):([0-9]{1,5})\/callback$/;

/** Authorization code lifetime (seconds) — short by design. */
const DESKTOP_CODE_TTL = 90;
/** DEMO download ticket lifetime (seconds). */
const DOWNLOAD_TICKET_TTL = 120;

type ErrorCode =
  | "VALIDATION_ERROR"
  | "CORS_ORIGIN_REJECTED"
  | "AUTH_REQUIRED"
  | "AUTH_INVALID_CREDENTIALS"
  | "AUTH_INVALID_TOKEN"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_SUSPENDED"
  | "ACCOUNT_BANNED"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "AUTH_SERVICE_UNAVAILABLE"
  | "INTERNAL_ERROR";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  // Account data, tokens and session state must never be cached by a browser,
  // an intermediary proxy or a mobile client's HTTP stack.
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function ok(payload: Record<string, unknown>): Response {
  return json({ success: true, ...payload }, 200);
}

function error(status: number, code: ErrorCode, message: string, extra?: Record<string, unknown>): Response {
  return json({ success: false, error: { code, message, ...(extra ?? {}) } }, status);
}

function bearer(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token ? token : null;
}

/* -------------------------------------------------------------------------- */
/* Crypto helpers (WebCrypto — available in Deno, Node 22 and bun)            */
/* -------------------------------------------------------------------------- */

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A cryptographically random, URL-safe opaque token. */
function randomToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256(input: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return new Uint8Array(digest);
}

/** sha256(token) as lowercase hex — the only form ever stored. */
async function sha256Hex(input: string): Promise<string> {
  return Array.from(await sha256(input))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** BASE64URL(SHA-256(verifier)) — the PKCE S256 challenge. */
async function s256(input: string): Promise<string> {
  return base64Url(await sha256(input));
}

/** Constant-time string comparison (length leak is acceptable for these). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function clientIp(req: Request): string {
  // The LAST X-Forwarded-For entry is the one our own edge appended; earlier
  // entries are client-supplied and therefore spoofable. Behind Caddy the
  // header is overwritten with a single value, so last === real client.
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1]!;
  }
  return req.headers.get("x-real-ip")?.trim() || req.headers.get("cf-connecting-ip")?.trim() || "unknown";
}

function publicIdentity(profile: Profile) {
  return {
    id: profile.id,
    username: profile.username,
    display_name: profile.display_name,
    avatar_url: profile.avatar_url,
    email_verified: profile.email_verified,
  };
}

/** Public profile for in-game display. Deliberately excludes email + reason. */
function publicProfile(profile: Profile) {
  return {
    id: profile.id,
    username: profile.username,
    display_name: profile.display_name,
    avatar_url: profile.avatar_url,
    account_status: profile.account_status,
    email_verified: profile.email_verified,
    created_at: profile.created_at,
    updated_at: profile.updated_at,
    last_login_at: profile.last_login_at,
  };
}

function sessionPayload(session: Session) {
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    token_type: session.token_type || "bearer",
    expires_in: session.expires_in,
    expires_at: session.expires_at,
  };
}

/** Post-authentication account gate (identical wording to the former server). */
function accessFailure(profile: Profile): Response | null {
  if (!profile.email_verified) {
    return error(403, "EMAIL_NOT_VERIFIED", "EMAIL NOT VERIFIED — CONFIRM YOUR EMAIL ON THE WEBSITE FIRST.");
  }
  if (profile.account_status === "suspended") {
    return error(403, "ACCOUNT_SUSPENDED", "ACCOUNT SUSPENDED — CONTACT COMMAND.");
  }
  if (profile.account_status === "banned") {
    return error(403, "ACCOUNT_BANNED", "ACCOUNT PERMANENTLY BANNED.");
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Rate limiting                                                              */
/* -------------------------------------------------------------------------- */

import {
  RATE_LIMITS,
  RATE_WINDOW_MS,
  createMemoryRateLimiter,
  type RateDecision,
  type RateLimiter,
} from "./limiter.ts";

export { createMemoryRateLimiter } from "./limiter.ts";
export type { RateDecision, RateLimiter } from "./limiter.ts";

/**
 * Process-wide default.
 *
 * CRITICAL: this used to be created inline in `handleRequest`, which handed
 * every request a fresh empty bucket and disabled limiting entirely. It is now
 * a module singleton, so even a caller that forgets to inject a limiter gets a
 * shared one. Production still injects the Postgres-backed limiter (see
 * production.ts / index.ts) so the budget spans every isolate.
 */
const DEFAULT_LIMITER: RateLimiter = createMemoryRateLimiter();

/** Await a possibly-async limiter decision. */
async function hit(limiter: RateLimiter, key: string, limit: number, windowMs = RATE_WINDOW_MS): Promise<RateDecision> {
  return await limiter.check(key, limit, windowMs);
}

async function forgive(limiter: RateLimiter, key: string): Promise<void> {
  try {
    await limiter.reset?.(key);
  } catch {
    /* best effort: the window expires on its own */
  }
}

/* -------------------------------------------------------------------------- */
/* Handler                                                                    */
/* -------------------------------------------------------------------------- */

export interface HandlerOptions {
  /** Browser origins allowed to read responses (the game server sends none). */
  allowedOrigins?: string[];
  /** Shared limiter. Production injects the Postgres-backed one. */
  rateLimiter?: RateLimiter;
  now?: () => number;
}

const CORS_METHODS = "GET, POST, OPTIONS";
const CORS_HEADERS = "Authorization, Content-Type";

function corsHeaders(origin: string | null, allowed: string[]): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": CORS_METHODS,
    "Access-Control-Allow-Headers": CORS_HEADERS,
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (origin && allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function withCors(res: Response, origin: string | null, allowed: string[]): Response {
  const merged = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders(origin, allowed))) merged.set(k, v);
  return new Response(res.body, { status: res.status, headers: merged });
}

function routeName(pathname: string): string {
  const path = pathname.replace(/\/+$/, "");
  const routes: [string, string][] = [
    ["/api/game/auth/login", "game-login"],
    ["/api/game/auth/me", "game-me"],
    ["/api/game/auth/refresh", "game-refresh"],
    ["/api/game/auth/logout", "game-logout"],
    ["/api/game/auth/desktop/authorize", "desktop-authorize"],
    ["/api/game/auth/desktop/exchange", "desktop-exchange"],
    ["/api/game/profile", "game-profile"],
    ["/api/game/download/ticket", "download-ticket"],
    ["/api/game/download/file", "download-file"],
    ["/api/auth/username-available", "username-available"],
    ["/health", "health"],
  ];
  for (const [suffix, name] of routes) {
    if (path.endsWith(suffix)) return name;
  }
  return "";
}

async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await req.json();
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Validate the bearer token and resolve the profile (shared by 3 routes). */
async function authenticate(
  req: Request,
  backend: Backend
): Promise<{ profile: Profile } | { failure: Response }> {
  const token = bearer(req);
  if (!token) return { failure: error(401, "AUTH_REQUIRED", "MISSING BEARER ACCESS TOKEN.") };
  const userId = await backend.userIdForToken(token);
  if (!userId || !UUID_RE.test(userId)) {
    return { failure: error(401, "AUTH_INVALID_TOKEN", "ACCESS TOKEN INVALID OR EXPIRED — REFRESH THE SESSION.") };
  }
  const profile = await backend.profileById(userId);
  if (!profile) {
    return { failure: error(401, "AUTH_INVALID_TOKEN", "ACCESS TOKEN INVALID OR EXPIRED — REFRESH THE SESSION.") };
  }
  const blocked = accessFailure(profile);
  if (blocked) return { failure: blocked };
  return { profile };
}

export async function handleRequest(req: Request, backend: Backend, options: HandlerOptions = {}): Promise<Response> {
  const allowedOrigins = options.allowedOrigins ?? [];
  const limiter = options.rateLimiter ?? DEFAULT_LIMITER;
  const origin = req.headers.get("origin");
  const url = new URL(req.url);
  const route = routeName(url.pathname);
  const method = req.method.toUpperCase();

  if (method === "OPTIONS") {
    // Preflight is answered for every path; the ACAO header is only added for
    // explicitly allowed browser origins.
    return new Response(null, {
      status: 204,
      headers: { ...corsHeaders(origin, allowedOrigins), "Cache-Control": "no-store" },
    });
  }

  // A browser that is not on the allow-list cannot read the answer anyway; say
  // so explicitly instead of doing the work and hiding the result. Non-browser
  // clients (the game server) send no Origin and are unaffected.
  if (origin && !allowedOrigins.includes(origin)) {
    return error(403, "CORS_ORIGIN_REJECTED", "ORIGIN NOT ALLOWED — CHECK GAME_API_ALLOWED_ORIGINS.");
  }

  if (!route) {
    return withCors(error(404, "NOT_FOUND", "UNKNOWN ENDPOINT."), origin, allowedOrigins);
  }

  const respond = (res: Response) => withCors(res, origin, allowedOrigins);
  const ip = clientIp(req);

  try {
    if (route === "health") {
      return respond(ok({ service: "armored-arena-game-api", time: new Date().toISOString() }));
    }

    /* ---------------------------- username check --------------------------- */
    if (route === "username-available") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const limit = await hit(limiter, `uname:${ip}`, RATE_LIMITS.USERNAME_CHECK_PER_IP);
      if (!limit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: limit.retryAfterSec }));
      }
      const body = await readJsonBody(req);
      const username = typeof body?.username === "string" ? body.username.trim() : "";
      if (!USERNAME_RE.test(username)) {
        return respond(error(400, "VALIDATION_ERROR", "USERNAME — 3-16 CHARS · A-Z 0-9 _"));
      }
      const available = await backend.usernameAvailable(username);
      return respond(ok({ available }));
    }

    /* -------------------------------- login -------------------------------- */
    if (route === "game-login") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));

      // The game server relays player logins, so every relayed request arrives
      // from ONE address. A low per-IP ceiling would throttle a busy server, so
      // the IP budget is generous and the per-username / per-failure ceilings
      // (below) plus GoTrue's own limits remain the brute-force controls.
      const ipLimit = await hit(limiter, `login-ip:${ip}`, RATE_LIMITS.LOGIN_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY LOGIN ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      // Failure budget for this address. Legitimate logins reset it, so only
      // wrong passwords/unknown callsigns accumulate against it.
      const failureLimit = await hit(limiter, `login-fail-ip:${ip}`, RATE_LIMITS.LOGIN_FAILURES_PER_IP);
      if (!failureLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY LOGIN ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: failureLimit.retryAfterSec }));
      }

      const body = await readJsonBody(req);
      const username = typeof body?.username === "string" ? body.username.trim() : "";
      const password = typeof body?.password === "string" ? body.password : "";
      if (!username || username.length > 64 || !password || password.length > 72) {
        return respond(error(400, "VALIDATION_ERROR", "USERNAME AND PASSWORD ARE REQUIRED."));
      }

      const userKey = `login-user:${username.toLowerCase()}`;
      const userLimit = await hit(limiter, userKey, RATE_LIMITS.LOGIN_PER_USERNAME);
      if (!userLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY LOGIN ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: userLimit.retryAfterSec }));
      }

      // Username → account row. An unknown callsign and a wrong password return
      // the SAME answer (no account enumeration).
      const profile = await backend.profileByUsername(username);
      if (!profile?.email) {
        return respond(error(401, "AUTH_INVALID_CREDENTIALS", "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED."));
      }

      const grant = await backend.passwordGrant(profile.email, password);
      if (!grant.ok) {
        if (grant.reason === "unverified") {
          return respond(error(403, "EMAIL_NOT_VERIFIED", "EMAIL NOT VERIFIED — CONFIRM YOUR EMAIL ON THE WEBSITE FIRST."));
        }
        if (grant.reason === "rate_limited") {
          return respond(error(429, "RATE_LIMITED", "TOO MANY LOGIN ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: 60 }));
        }
        return respond(error(401, "AUTH_INVALID_CREDENTIALS", "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED."));
      }

      // Proven credentials: this player is not a brute-force attempt.
      await forgive(limiter, userKey);
      await forgive(limiter, `login-fail-ip:${ip}`);

      // Credentials are proven — now it is safe to be specific about state.
      const blocked = accessFailure(profile);
      if (blocked) return respond(blocked);

      await backend.touchLastLogin(profile.id);

      return respond(
        ok({
          user: publicIdentity(profile),
          session: sessionPayload(grant.session),
        })
      );
    }

    /* --------------------------------- me ---------------------------------- */
    if (route === "game-me") {
      if (method !== "GET") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `me-ip:${ip}`, RATE_LIMITS.ME_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }
      const result = await authenticate(req, backend);
      if ("failure" in result) return respond(result.failure);
      // Per-account ceiling: the relayed server shares one IP, so individual
      // accounts must be bounded separately.
      const userLimit = await hit(limiter, `me-user:${result.profile.id}`, RATE_LIMITS.ME_PER_USER);
      if (!userLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: userLimit.retryAfterSec }));
      }
      return respond(ok({ user: publicIdentity(result.profile) }));
    }

    /* ------------------------------- profile -------------------------------- */
    if (route === "game-profile") {
      if (method !== "GET") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `profile-ip:${ip}`, RATE_LIMITS.PROFILE_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }
      const result = await authenticate(req, backend);
      if ("failure" in result) return respond(result.failure);
      const userLimit = await hit(limiter, `profile-user:${result.profile.id}`, RATE_LIMITS.PROFILE_PER_USER);
      if (!userLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: userLimit.retryAfterSec }));
      }
      return respond(ok({ profile: publicProfile(result.profile) }));
    }

    /* ------------------------------- refresh -------------------------------- */
    if (route === "game-refresh") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `refresh-ip:${ip}`, RATE_LIMITS.REFRESH_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REFRESH ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      const body = await readJsonBody(req);
      const refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : "";
      if (refreshToken.length < 10 || refreshToken.length > 1024) {
        return respond(error(400, "VALIDATION_ERROR", "REFRESH TOKEN IS REQUIRED."));
      }

      const session = await backend.refreshSession(refreshToken);
      if (!session) {
        // Supabase rotates refresh tokens; a replayed one is rejected here and
        // the client must return to the sign-in screen.
        return respond(error(401, "AUTH_INVALID_TOKEN", "ACCESS TOKEN INVALID OR EXPIRED — REFRESH THE SESSION."));
      }

      const profile = await backend.profileById(session.user_id);
      if (!profile) {
        return respond(error(401, "AUTH_INVALID_TOKEN", "ACCESS TOKEN INVALID OR EXPIRED — REFRESH THE SESSION."));
      }
      // Re-check account state on EVERY refresh so a ban takes effect promptly.
      const blocked = accessFailure(profile);
      if (blocked) return respond(blocked);

      const userLimit = await hit(limiter, `refresh-user:${profile.id}`, RATE_LIMITS.REFRESH_PER_USER);
      if (!userLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REFRESH ATTEMPTS — COOLDOWN ACTIVE.", { retryAfter: userLimit.retryAfterSec }));
      }

      await backend.touchLastLogin(profile.id);

      return respond(ok({ user: publicIdentity(profile), session: sessionPayload(session) }));
    }

    /* -------------------------------- logout -------------------------------- */
    if (route === "game-logout") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const limit = await hit(limiter, `logout:${ip}`, RATE_LIMITS.LOGOUT_PER_IP);
      if (!limit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: limit.retryAfterSec }));
      }

      const token = bearer(req);
      if (!token) return respond(error(401, "AUTH_REQUIRED", "MISSING BEARER ACCESS TOKEN."));

      await backend.revokeSession(token);
      // Any outcome is treated as success by the client, which wipes its
      // credential store regardless (see docs/GAME_API.md).
      return respond(ok({ loggedOut: true }));
    }

    /* ------------------- desktop authorization: issue --------------------- */
    if (route === "desktop-authorize") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `desktop-authz-ip:${ip}`, RATE_LIMITS.DESKTOP_AUTHORIZE_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      // The browser must be signed in. authenticate() also enforces verified
      // email and an active account before any code is minted.
      const result = await authenticate(req, backend);
      if ("failure" in result) return respond(result.failure);

      const userLimit = await hit(limiter, `desktop-authz-user:${result.profile.id}`, RATE_LIMITS.DESKTOP_AUTHORIZE_PER_USER);
      if (!userLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: userLimit.retryAfterSec }));
      }

      const body = await readJsonBody(req);
      const state = typeof body?.state === "string" ? body.state : "";
      const codeChallenge = typeof body?.code_challenge === "string" ? body.code_challenge : "";
      const method_ = typeof body?.code_challenge_method === "string" ? body.code_challenge_method : "";
      const redirectUri = typeof body?.redirect_uri === "string" ? body.redirect_uri : "";

      if (!STATE_RE.test(state) || !CHALLENGE_RE.test(codeChallenge) || method_ !== "S256" || !LOOPBACK_REDIRECT_RE.test(redirectUri)) {
        return respond(error(400, "VALIDATION_ERROR", "INVALID AUTHORIZATION REQUEST."));
      }

      const code = randomToken(32);
      await backend.createDesktopCode({
        codeHash: await sha256Hex(code),
        userId: result.profile.id,
        state,
        codeChallenge,
        redirectUri,
        ttlSeconds: DESKTOP_CODE_TTL,
      });

      return respond(ok({ code, expiresIn: DESKTOP_CODE_TTL }));
    }

    /* ------------------ desktop authorization: exchange ------------------- */
    if (route === "desktop-exchange") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `desktop-exchange-ip:${ip}`, RATE_LIMITS.DESKTOP_EXCHANGE_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      const body = await readJsonBody(req);
      const code = typeof body?.code === "string" ? body.code.trim() : "";
      const verifier = typeof body?.code_verifier === "string" ? body.code_verifier.trim() : "";
      const redirectUri = typeof body?.redirect_uri === "string" ? body.redirect_uri : "";

      if (!CODE_RE.test(code) || !VERIFIER_RE.test(verifier) || !LOOPBACK_REDIRECT_RE.test(redirectUri)) {
        return respond(error(400, "VALIDATION_ERROR", "INVALID EXCHANGE REQUEST."));
      }

      // Atomic, single-use consumption. A replay (or a concurrent second call)
      // gets null and fails closed.
      const row = await backend.consumeDesktopCode(await sha256Hex(code));
      if (!row) {
        return respond(error(401, "AUTH_INVALID_TOKEN", "AUTHORIZATION CODE INVALID OR EXPIRED."));
      }

      // The code is bound to one exact loopback redirect URI.
      if (!timingSafeEqual(row.redirectUri, redirectUri)) {
        return respond(error(401, "AUTH_INVALID_TOKEN", "AUTHORIZATION CODE INVALID OR EXPIRED."));
      }

      // PKCE S256 must match the challenge recorded at issuance.
      const computed = await s256(verifier);
      if (!timingSafeEqual(computed, row.codeChallenge)) {
        return respond(error(401, "AUTH_INVALID_TOKEN", "AUTHORIZATION CODE INVALID OR EXPIRED."));
      }

      // Re-check eligibility at exchange time (a ban may have landed since).
      const profile = await backend.profileById(row.userId);
      if (!profile) {
        return respond(error(401, "AUTH_INVALID_TOKEN", "AUTHORIZATION CODE INVALID OR EXPIRED."));
      }
      const blocked = accessFailure(profile);
      if (blocked) return respond(blocked);

      const session = await backend.mintSession(row.userId);
      if (!session) {
        return respond(error(503, "AUTH_SERVICE_UNAVAILABLE", "ACCOUNT SERVICE ERROR — TRY AGAIN."));
      }

      await backend.touchLastLogin(profile.id);

      return respond(ok({ user: publicIdentity(profile), session: sessionPayload(session) }));
    }

    /* --------------------- DEMO download: issue ticket -------------------- */
    if (route === "download-ticket") {
      if (method !== "POST") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `download-ticket-ip:${ip}`, RATE_LIMITS.DOWNLOAD_TICKET_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      // Server-side eligibility: authenticated + verified email + active.
      const result = await authenticate(req, backend);
      if ("failure" in result) return respond(result.failure);

      // No installer configured → honest "not available" (never a fake link).
      if (!backend.downloadUrl()) {
        return respond(ok({ available: false }));
      }

      const ticket = randomToken(24);
      await backend.createDownloadTicket({
        ticketHash: await sha256Hex(ticket),
        userId: result.profile.id,
        ttlSeconds: DOWNLOAD_TICKET_TTL,
      });
      return respond(ok({ available: true, ticket, expiresIn: DOWNLOAD_TICKET_TTL }));
    }

    /* ------------------ DEMO download: redeem ticket --------------------- */
    if (route === "download-file") {
      if (method !== "GET") return respond(error(405, "VALIDATION_ERROR", "METHOD NOT ALLOWED."));
      const ipLimit = await hit(limiter, `download-file-ip:${ip}`, RATE_LIMITS.DOWNLOAD_FILE_PER_IP);
      if (!ipLimit.allowed) {
        return respond(error(429, "RATE_LIMITED", "TOO MANY REQUESTS — COOLDOWN ACTIVE.", { retryAfter: ipLimit.retryAfterSec }));
      }

      const ticket = (url.searchParams.get("ticket") ?? "").trim();
      if (!CODE_RE.test(ticket)) {
        return respond(error(403, "NOT_FOUND", "DOWNLOAD TICKET INVALID OR EXPIRED."));
      }
      const userId = await backend.consumeDownloadTicket(await sha256Hex(ticket));
      if (!userId) {
        return respond(error(403, "NOT_FOUND", "DOWNLOAD TICKET INVALID OR EXPIRED."));
      }
      const target = backend.downloadUrl();
      if (!target) {
        return respond(error(503, "AUTH_SERVICE_UNAVAILABLE", "DOWNLOAD NOT CONFIGURED."));
      }
      // Redirect to the real installer URL (a server secret, never in the
      // static bundle). No caching of the redirect or its target.
      return respond(
        new Response(null, {
          status: 302,
          headers: { Location: target, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
        })
      );
    }

    return respond(error(404, "NOT_FOUND", "UNKNOWN ENDPOINT."));
  } catch (err) {
    // Never leak internals (or tokens) to a client.
    console.error("[game-api] unhandled error:", err instanceof Error ? err.message : String(err));
    return respond(error(500, "INTERNAL_ERROR", "ACCOUNT SERVICE ERROR — TRY AGAIN."));
  }
}
