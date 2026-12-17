"use client";

/**
 * ARMORED ARENA — static authentication actions.
 *
 * These functions replace the former Next.js `/api/auth/*` route handlers. They
 * run in the browser and speak to exactly two authorities:
 *
 *   1. Supabase Auth / PostgREST  (publishable key, RLS-enforced)
 *   2. The game account service   (Supabase Edge Function, edge-routed at
 *      `${NEXT_PUBLIC_GAME_API_URL}/api/...`) — used ONLY where privileged
 *      logic is unavoidable: username availability, and username→email
 *      sign-in (email addresses must never be resolvable from the client).
 *
 * The public error codes and messages are identical to the former server API,
 * so every screen and `mapAuthError()` keep working unchanged.
 *
 * Security notes (documented, not hidden):
 *  - Account status (suspended/banned) is genuinely enforced server-side by the
 *    game API on login/refresh/me. On the website it is also checked after
 *    login and the session is dropped, but the browser is not a trust boundary.
 *  - Password recovery / verification emails are dispatched by Supabase itself,
 *    so delivery depends on SMTP configuration (see docs/STATIC_MIGRATION.md).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { siteUrl } from "@/lib/asset";
import type { ApiFailure, ApiResult } from "@/lib/api-types";
import {
  passwordIdentityViolation,
  normalizeUsername,
  registerSchema,
  loginSchema,
  updatePasswordSchema,
  verifyOtpSchema,
  usernameChangeSchema,
  profileUpdateSchema,
  emailSchema,
} from "@/lib/auth/validation";
import { GAME_API_BASE, getSupabase, isAccountServiceConfigured, isSupabaseConfigured } from "@/lib/supabase/browser";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export interface AccountProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  account_status: "active" | "suspended" | "banned";
  email_verified: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface MeResponse {
  authenticated: boolean;
  user?: { id: string; email: string | null; emailVerified: boolean };
  profile?: AccountProfile;
}

export interface LoginResponse {
  user: { id: string; email: string; emailVerified: boolean };
  profile: { username: string; display_name: string };
}

export interface RegisterResponse {
  user: { id: string; email: string };
  profile: { username: string; display_name: string };
  verification: { required: boolean; sentTo: string };
}

const PROFILE_COLUMNS =
  "id, username, display_name, avatar_url, account_status, email_verified, created_at, updated_at, last_login_at";

const NOT_CONFIGURED: ApiFailure = {
  code: "SUPABASE_NOT_CONFIGURED",
  message:
    "AUTH BACKEND OFFLINE — SUPABASE ENV NOT CONFIGURED (SEE docs/AUTH_SETUP.md).",
};

const ACCOUNT_SERVICE_DOWN: ApiFailure = {
  code: "AUTH_SERVICE_UNAVAILABLE",
  message: "ACCOUNT SERVICE UNREACHABLE — TRY AGAIN SHORTLY.",
};

/** The failure half of ApiResult, as a concrete type (so `.status` narrows). */
type ApiFail = { ok: false; status: number; error: ApiFailure };

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, data });
const fail = (status: number, code: string, message: string): ApiFail => ({
  ok: false,
  status,
  error: { code, message },
});

/** Generic wording for a blocked account: status only, never the reason. */
const BLOCKED_MESSAGE = {
  suspended: "ACCOUNT SUSPENDED — CONTACT COMMAND.",
  banned: "ACCOUNT PERMANENTLY BANNED.",
} as const;

function blockedFailure(status: AccountProfile["account_status"]): ApiFail | null {
  if (status === "banned") return fail(403, "ACCOUNT_BANNED", BLOCKED_MESSAGE.banned);
  if (status === "suspended") return fail(403, "ACCOUNT_SUSPENDED", BLOCKED_MESSAGE.suspended);
  return null;
}

/** Map a Supabase/GoTrue error to the contract's stable codes. */
function mapAuthFailure(error: { code?: string; message?: string; status?: number }): ApiFail {
  const code = error.code ?? "";
  const status = error.status ?? 0;

  if (code === "email_not_confirmed") {
    return fail(403, "EMAIL_NOT_VERIFIED", "EMAIL NOT VERIFIED — CHECK YOUR INBOX OR RESEND THE CONFIRMATION LINK.");
  }
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429) {
    return fail(429, "EMAIL_SEND_LIMITED", "VERIFICATION EMAIL LIMIT HIT — TRY AGAIN SHORTLY.");
  }
  if (code === "weak_password" || code === "password_against_list") {
    return fail(400, "WEAK_PASSWORD", "PASSCODE REJECTED BY THE AUTH SERVICE.");
  }
  if (code === "same_password") {
    return fail(400, "WEAK_PASSWORD", "NEW PASSCODE MATCHES THE CURRENT ONE.");
  }
  if (code === "user_already_exists" || code === "email_exists") {
    return fail(409, "EMAIL_TAKEN", "EMAIL ALREADY REGISTERED.");
  }
  if (code === "signup_disabled") {
    return fail(403, "VALIDATION_ERROR", "ENLISTMENT TEMPORARILY CLOSED.");
  }
  if (code === "validation_failed" || code === "email_address_invalid") {
    return fail(400, "VALIDATION_ERROR", "INVALID EMAIL.");
  }
  if (code === "session_not_found" || code === "refresh_token_not_found" || status === 401) {
    return fail(401, "AUTH_INVALID_TOKEN", "SESSION EXPIRED — SIGN IN AGAIN.");
  }
  return fail(status >= 400 && status < 600 ? status : 400, "AUTH_INVALID_CREDENTIALS", "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED.");
}

/** Map a zod issue to the legacy `FIELD — message` validation envelope. */
function validationFailure(
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
): ApiFail {
  const first = issues[0];
  const field = first ? first.path.map(String).join(".") : "";
  const message = first
    ? `${field ? `${field.toUpperCase()} — ` : ""}${first.message}`
    : "INVALID REQUEST";
  return fail(400, "VALIDATION_ERROR", message);
}

async function loadProfile(userId: string, client?: SupabaseClient | null): Promise<AccountProfile | null> {
  const supabase = client ?? getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as AccountProfile | null) ?? null;
}

/** Account-state gate (mirrors the former server behaviour after a valid password). */
function statusFailure(status: AccountProfile["account_status"]): ApiFail | null {
  return blockedFailure(status);
}

async function callAccountService<T>(
  path: string,
  init: RequestInit
): Promise<ApiResult<T>> {
  if (!isAccountServiceConfigured) return { ok: false, status: 503, error: ACCOUNT_SERVICE_DOWN };
  let res: Response;
  try {
    res = await fetch(GAME_API_BASE + path, {
      cache: "no-store",
      ...init,
      headers: { "Content-Type": "application/json", Accept: "application/json", ...(init.headers ?? {}) },
    });
  } catch {
    return { ok: false, status: 0, error: { code: "NETWORK_ERROR", message: "UPLINK FAILURE — CHECK YOUR CONNECTION AND RETRY." } };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  if (!res.ok || body.success !== true) {
    const error = (body.error ?? {}) as { code?: string; message?: string };
    return {
      ok: false,
      status: res.status,
      error: {
        code: error.code ?? "INTERNAL_ERROR",
        message: error.message ?? "REQUEST REJECTED — TRY AGAIN.",
      },
    };
  }
  return { ok: true, data: body as T };
}

/* -------------------------------------------------------------------------- */
/* Session restore                                                            */
/* -------------------------------------------------------------------------- */

/** Injectable seam for tests (production passes nothing). */
export interface GetMeDeps {
  supabase?: SupabaseClient | null;
}

export async function getMe(deps: GetMeDeps = {}): Promise<ApiResult<MeResponse>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };
  try {
    // Authoritative check: a revoked/expired token must not restore a session.
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return ok({ authenticated: false });
    const profile = await loadProfile(data.user.id, supabase);
    // A suspension must end the WEBSITE session too, not just the game one.
    // The row is the trusted source: the browser cannot forge it, and the RLS
    // policy in migration 0002 blocks writes even if this check were skipped.
    const blocked = profile ? blockedFailure(profile.account_status) : null;
    if (blocked) {
      await supabase.auth.signOut({ scope: "local" });
      return blocked;
    }
    return ok({
      authenticated: true,
      user: {
        id: data.user.id,
        email: data.user.email ?? null,
        emailVerified: Boolean(data.user.email_confirmed_at),
      },
      profile: profile ?? undefined,
    });
  } catch {
    return { ok: false, status: 503, error: { code: "AUTH_SERVICE_UNAVAILABLE", message: "AUTH SERVICE UNREACHABLE — TRY AGAIN SHORTLY." } };
  }
}

/* -------------------------------------------------------------------------- */
/* Registration                                                               */
/* -------------------------------------------------------------------------- */

/** Injectable seams so the registration race can be tested without a network. */
export interface RegisterDeps {
  supabase?: SupabaseClient | null;
  availability?: (username: string) => Promise<ApiResult<{ available: boolean }>>;
  site?: string;
}

const USERNAME_TAKEN: ApiFailure = { code: "USERNAME_TAKEN", message: "CALLSIGN ALREADY IN USE — PICK ANOTHER." };

export async function register(input: unknown, deps: RegisterDeps = {}): Promise<ApiResult<RegisterResponse>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };

  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error.issues);
  const body = parsed.data;

  const identityViolation = passwordIdentityViolation(body.password, body.username, body.email);
  if (identityViolation) return fail(400, "WEAK_PASSWORD", identityViolation);

  const checkAvailability = async (): Promise<ApiResult<{ available: boolean }>> => {
    if (deps.availability) return deps.availability(body.username);
    if (!isAccountServiceConfigured) return { ok: false, status: 503, error: ACCOUNT_SERVICE_DOWN };
    return callAccountService<{ available: boolean }>("/api/auth/username-available", {
      method: "POST",
      body: JSON.stringify({ username: body.username }),
    });
  };

  // Pre-check through the trusted service so a taken callsign is a clean,
  // explicit error instead of a failed signup. The database remains the final
  // arbiter: migration 0002 makes a collision FAIL the signup (no silent rename).
  const availability = await checkAvailability();
  if (!availability.ok) return { ok: false, status: availability.status, error: availability.error };
  if (!availability.data.available) {
    return fail(409, USERNAME_TAKEN.code, USERNAME_TAKEN.message);
  }

  const { data, error } = await supabase.auth.signUp({
    email: body.email,
    password: body.password,
    options: {
      data: { username: body.username, display_name: body.username },
      emailRedirectTo: `${deps.site ?? siteUrl()}/auth/confirm`,
    },
  });
  if (error) {
    const mapped = mapAuthFailure(error);
    // A collision that slipped past the pre-check aborts the database trigger
    // with USERNAME_TAKEN, which GoTrue reports as a generic 500. Re-check the
    // callsign so the player sees the real cause rather than "try again".
    if (mapped.status >= 500 || error.code === "unexpected_failure") {
      const after = await checkAvailability();
      if (after.ok && after.data.available === false) {
        return fail(409, USERNAME_TAKEN.code, USERNAME_TAKEN.message);
      }
    }
    return mapped;
  }
  if (!data.user) return fail(409, "EMAIL_TAKEN", "EMAIL ALREADY REGISTERED.");
  // With email confirmation ON, GoTrue obfuscates an existing confirmed address
  // by returning a user with an empty identities array and no real id.
  if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return fail(409, "EMAIL_TAKEN", "EMAIL ALREADY REGISTERED.");
  }

  return ok({
    user: { id: data.user.id, email: body.email },
    // Provisioned by the on_auth_user_created trigger with exactly these values.
    profile: { username: body.username, display_name: body.username },
    verification: { required: true, sentTo: body.email },
  });
}

/* -------------------------------------------------------------------------- */
/* Login                                                                      */
/* -------------------------------------------------------------------------- */

export async function login(input: { id: string; password: string }): Promise<ApiResult<LoginResponse>> {
  if (!isSupabaseConfigured) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error.issues);
  const identifier = parsed.data.id;
  const password = parsed.data.password;
  const supabase = getSupabase()!;

  if (!identifier.includes("@")) {
    // Username sign-in needs the trusted resolver (never expose username→email).
    const res = await callAccountService<{ session: { access_token: string; refresh_token: string } }>(
      "/api/game/auth/login",
      { method: "POST", body: JSON.stringify({ username: identifier, password }) }
    );
    if (!res.ok) return { ok: false, status: res.status, error: res.error };
    const { error: setError } = await supabase.auth.setSession({
      access_token: res.data.session.access_token,
      refresh_token: res.data.session.refresh_token,
    });
    if (setError) return mapAuthFailure(setError);
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email: identifier.toLowerCase(), password });
    if (error) return mapAuthFailure(error);
  }

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return fail(401, "AUTH_INVALID_CREDENTIALS", "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED.");

  let profile: AccountProfile | null = null;
  try {
    profile = await loadProfile(user.id);
  } catch {
    profile = null;
  }

  // Blocked accounts must never keep a session, on either surface.
  const blocked = profile ? statusFailure(profile.account_status) : null;
  if (blocked) {
    await supabase.auth.signOut({ scope: "local" });
    return blocked;
  }
  if (profile && !profile.email_verified) {
    await supabase.auth.signOut({ scope: "local" });
    return fail(403, "EMAIL_NOT_VERIFIED", "EMAIL NOT VERIFIED — CHECK YOUR INBOX OR RESEND THE CONFIRMATION LINK.");
  }

  return ok({
    user: { id: user.id, email: user.email ?? "", emailVerified: Boolean(user.email_confirmed_at) },
    profile: {
      username: profile?.username ?? normalizeUsername(identifier),
      display_name: profile?.display_name ?? profile?.username ?? identifier,
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Email verification + recovery                                              */
/* -------------------------------------------------------------------------- */

export async function resendVerification(email: string): Promise<ApiResult<{ dispatched: boolean; sentTo: string; alreadyVerified?: boolean }>> {
  if (!isSupabaseConfigured) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return validationFailure(parsed.error.issues);
  const supabase = getSupabase()!;

  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data,
    options: { emailRedirectTo: `${siteUrl()}/auth/confirm` },
  });
  // Uniform response: an unknown address must not be distinguishable from a
  // known one, and GoTrue's own throttle is not surfaced here.
  if (error && error.status === 429) {
    return fail(429, "EMAIL_SEND_LIMITED", "EMAIL DISPATCH LIMIT HIT — TRY AGAIN SHORTLY.");
  }
  return ok({ dispatched: true, sentTo: parsed.data });
}

export async function verifySignupCode(email: string, token: string): Promise<ApiResult<LoginResponse>> {
  if (!isSupabaseConfigured) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = verifyOtpSchema.safeParse({ email, token });
  if (!parsed.success) return validationFailure(parsed.error.issues);
  const supabase = getSupabase()!;

  const { data, error } = await supabase.auth.verifyOtp({
    type: "signup",
    email: parsed.data.email,
    token: parsed.data.token,
  });
  if (error || !data.user) {
    return fail(400, "AUTH_INVALID_TOKEN", "CODE REJECTED — CHECK THE LATEST EMAIL OR REQUEST A NEW CODE.");
  }
  const profile = await loadProfile(data.user.id).catch(() => null);
  return ok({
    user: {
      id: data.user.id,
      email: data.user.email ?? parsed.data.email,
      emailVerified: Boolean(data.user.email_confirmed_at),
    },
    profile: {
      username: profile?.username ?? "",
      display_name: profile?.display_name ?? profile?.username ?? "",
    },
  });
}

export async function forgotPassword(
  email: string,
  deps: SessionDeps = {}
): Promise<ApiResult<{ dispatched: boolean; sentTo: string }>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return validationFailure(parsed.error.issues);

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${siteUrl()}/auth/recovery`,
  });
  if (error && error.status === 429) {
    return fail(429, "EMAIL_SEND_LIMITED", "RECOVERY DISPATCH LIMIT HIT — TRY AGAIN SHORTLY.");
  }
  // Identical answer whether or not the address belongs to an account.
  return ok({ dispatched: true, sentTo: parsed.data });
}

/* -------------------------------------------------------------------------- */
/* Profile + password                                                         */
/* -------------------------------------------------------------------------- */

/** Injectable seam for tests (production passes nothing). */
export interface SessionDeps {
  supabase?: SupabaseClient | null;
}

export async function updatePassword(
  input: { password: string; confirmPassword?: string },
  deps: SessionDeps = {}
): Promise<ApiResult<{ updated: boolean; otherSessionsRevoked: boolean }>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = updatePasswordSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error.issues);

  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) {
    return fail(401, "AUTH_REQUIRED", "NO ACTIVE SESSION — LOG IN AGAIN OR REQUEST A FRESH RECOVERY LINK.");
  }
  const violation = passwordIdentityViolation(parsed.data.password, undefined, user.email ?? undefined);
  if (violation) return fail(400, "WEAK_PASSWORD", violation);

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return mapAuthFailure(error);

  // A passcode change must not leave other devices — or an old game session on
  // another machine — holding a credential that was just rotated. `others`
  // keeps THIS session (the tab the player is standing in) and revokes every
  // other refresh token. Best effort: the password is already changed, so a
  // failure here must not report the change as failed.
  let otherSessionsRevoked = false;
  try {
    const { error: revokeError } = await supabase.auth.signOut({ scope: "others" });
    otherSessionsRevoked = !revokeError;
  } catch {
    otherSessionsRevoked = false;
  }
  return ok({ updated: true, otherSessionsRevoked });
}

export async function updateProfile(
  input: { displayName?: string; avatarUrl?: string | null },
  deps: SessionDeps = {}
): Promise<ApiResult<{ profile: AccountProfile }>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = profileUpdateSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error.issues);

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return fail(401, "AUTH_REQUIRED", "LOG IN TO EDIT YOUR PROFILE.");

  // Blocked accounts must not keep write access; RLS (migration 0002) enforces
  // the same rule even if this early return were bypassed.
  const current = await loadProfile(user.id, supabase).catch(() => null);
  const blocked = current ? blockedFailure(current.account_status) : null;
  if (blocked) return blocked;

  const patch: Record<string, unknown> = {};
  if (parsed.data.displayName !== undefined) patch.display_name = parsed.data.displayName;
  if (parsed.data.avatarUrl !== undefined) patch.avatar_url = parsed.data.avatarUrl;

  // RLS + column-level grants allow ONLY display_name / avatar_url on your row.
  const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (error) {
    return fail(400, "VALIDATION_ERROR", "PROFILE UPDATE REJECTED — CHECK FIELD RULES.");
  }
  const profile = await loadProfile(user.id, supabase);
  if (!profile) return fail(500, "INTERNAL_ERROR", "PROFILE RECORD MISSING.");
  return ok({ profile });
}

export async function changeUsername(
  username: string,
  deps: SessionDeps = {}
): Promise<ApiResult<{ profile: AccountProfile | null; username: string }>> {
  const supabase = deps.supabase ?? getSupabase();
  if (!supabase) return { ok: false, status: 503, error: NOT_CONFIGURED };
  const parsed = usernameChangeSchema.safeParse({ username });
  if (!parsed.success) return validationFailure(parsed.error.issues);

  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return fail(401, "AUTH_REQUIRED", "LOG IN TO CHANGE YOUR CALLSIGN.");

  // Atomic, reserved-name-aware, column-protected RPC (migration 0001/0002).
  const { data, error } = await supabase.rpc("change_username", { p_username: parsed.data.username });
  if (error) {
    const msg = (error.message || "").toUpperCase();
    if (msg.includes("ACCOUNT_SUSPENDED") || msg.includes("ACCOUNT_BANNED")) {
      return fail(403, "ACCOUNT_SUSPENDED", BLOCKED_MESSAGE.suspended);
    }
    if (msg.includes("USERNAME_TAKEN")) return fail(409, "USERNAME_TAKEN", "CALLSIGN ALREADY IN USE — PICK ANOTHER.");
    if (msg.includes("USERNAME_RESERVED")) return fail(409, "USERNAME_RESERVED", "CALLSIGN RESERVED — PICK ANOTHER.");
    if (msg.includes("USERNAME_INVALID") || msg.includes("AUTH_REQUIRED")) {
      return fail(400, "USERNAME_INVALID", "3-16 CHARS · A-Z 0-9 _");
    }
    if (msg.includes("CHANGE_USERNAME") && msg.includes("DOES NOT EXIST")) {
      return fail(503, "SUPABASE_NOT_CONFIGURED", "change_username() IS MISSING — APPLY supabase/migrations (see docs/AUTH_SETUP.md).");
    }
    return fail(500, "INTERNAL_ERROR", "CALLSIGN CHANGE FAILED — TRY AGAIN.");
  }

  const profile = await loadProfile(user.id, supabase).catch(() => null);
  return ok({ profile, username: typeof data === "string" ? data : parsed.data.username });
}

export async function logout(): Promise<ApiResult<{ loggedOut: boolean }>> {
  if (!isSupabaseConfigured) return ok({ loggedOut: true });
  const supabase = getSupabase()!;
  // scope "local" revokes only this browser's session — a concurrent game
  // session uses separate tokens and stays valid (unchanged behaviour).
  await supabase.auth.signOut({ scope: "local" });
  return ok({ loggedOut: true });
}
