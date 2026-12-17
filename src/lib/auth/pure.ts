/**
 * ARMORED ARENA — pure auth helpers (no framework imports).
 * Kept dependency-free so they are unit-testable (bun test) and usable in any
 * runtime (node route handlers, proxy, tests).
 */

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "AUTH_REQUIRED"
  | "AUTH_INVALID_CREDENTIALS"
  | "AUTH_INVALID_TOKEN"
  | "AUTH_SERVICE_UNAVAILABLE"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_SUSPENDED"
  | "ACCOUNT_BANNED"
  | "USERNAME_TAKEN"
  | "EMAIL_TAKEN"
  | "USERNAME_INVALID"
  | "USERNAME_RESERVED"
  | "EMAIL_SEND_LIMITED"
  | "RATE_LIMITED"
  | "CSRF_REJECTED"
  | "WEAK_PASSWORD"
  | "SUPABASE_NOT_CONFIGURED"
  | "INTERNAL_ERROR";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly extra?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Best-effort client IP for rate limiting (behind standard proxy headers). */
export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

/** Extract and validate the Bearer token from an Authorization header. */
export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1].trim();
  return token ? token : null;
}

/**
 * CSRF defense for cookie-authenticated mutations: browsers attach an Origin
 * header to cross-site fetches; the desktop game does not. Returns false when
 * the origin mismatches the request host.
 */
export function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // native clients (EXE) and navigations
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host");
  if (!host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Only allow internal, relative redirect targets for auth callbacks. */
export function sanitizeNextPath(next: string | null, fallback: string): string {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes(":\\")) return fallback;
  if (/[?&#]/.test(next.slice(1)) && /[:@]/.test(next)) return fallback;
  return next;
}

/**
 * Anti-enumeration: every login failure maps to the SAME generic response.
 * Only checked AFTER a correct password may account-specific errors surface.
 */
export function genericInvalidCredentials(): ApiError {
  return new ApiError(
    401,
    "AUTH_INVALID_CREDENTIALS",
    "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED."
  );
}

/** Decide whether a cross-origin browser request may read game API responses. */
export function originAllowed(origin: string | null | undefined, allowList: string[]): boolean {
  if (!origin) return false;
  return allowList.includes(origin);
}
