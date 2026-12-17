"use client";

/**
 * ARMORED ARENA — browser API client (static build).
 *
 * The screens still call the same paths they always did (`/api/auth/login`,
 * `/api/profile`, …). On a static site there is no server to answer them, so
 * this module is a thin dispatcher onto the browser auth actions. Keeping the
 * call sites identical means the entire UI (and its visuals) is untouched.
 *
 * Nothing here ever touches a privileged secret: the only key involved is the
 * public Supabase publishable key, and every write is enforced by RLS.
 */

import type { ApiFailure, ApiResult } from "@/lib/api-types";
import {
  changeUsername,
  forgotPassword,
  getMe,
  login as loginAction,
  logout as logoutAction,
  register,
  resendVerification,
  updatePassword,
  updateProfile,
  verifySignupCode,
} from "@/lib/auth/static-actions";

export type { ApiFailure, ApiResult };

const okResult = <T,>(data: T): ApiResult<T> => ({ ok: true, data });
const failResult = (status: number, code: string, message: string): ApiResult<never> => ({
  ok: false,
  status,
  error: { code, message },
});

function readJson(raw: RequestInit["body"]): Record<string, unknown> {
  if (typeof raw !== "string" || raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Resolve one of the legacy API paths to its static implementation.
 * The shapes returned are byte-compatible with the former route handlers.
 */
async function dispatch(
  url: string,
  method: string,
  body: Record<string, unknown>
): Promise<ApiResult<unknown>> {
  const path = url.split("?")[0].replace(/\/+$/, "");

  if (path === "/api/auth/me" && method === "GET") return getMe();

  if (path === "/api/auth/login" && method === "POST") {
    return loginAction({ id: String(body.id ?? ""), password: String(body.password ?? "") });
  }

  if (path === "/api/auth/register" && method === "POST") return register(body);

  if (path === "/api/auth/logout" && method === "POST") return logoutAction();

  if (path === "/api/auth/forgot-password" && method === "POST") {
    return forgotPassword(String(body.email ?? ""));
  }

  if (path === "/api/auth/resend-verification" && method === "POST") {
    return resendVerification(String(body.email ?? ""));
  }

  if (path === "/api/auth/verify-otp" && method === "POST") {
    return verifySignupCode(String(body.email ?? ""), String(body.token ?? ""));
  }

  if (path === "/api/auth/update-password" && method === "POST") {
    return updatePassword({
      password: String(body.password ?? ""),
      confirmPassword: body.confirmPassword === undefined ? undefined : String(body.confirmPassword),
    });
  }

  if (path === "/api/profile" && method === "PATCH") {
    return updateProfile({
      displayName: body.displayName === undefined ? undefined : String(body.displayName),
      avatarUrl: body.avatarUrl === undefined ? undefined : (body.avatarUrl as string | null),
    });
  }

  if (path === "/api/profile/username" && method === "POST") {
    return changeUsername(String(body.username ?? ""));
  }

  return failResult(404, "INTERNAL_ERROR", "UNKNOWN ACCOUNT ACTION.");
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  const method = (init?.method ?? "GET").toUpperCase();
  const body = readJson(init?.body);
  try {
    return (await dispatch(url, method, body)) as ApiResult<T>;
  } catch {
    return failResult(0, "NETWORK_ERROR", "UPLINK FAILURE — CHECK YOUR CONNECTION AND RETRY.");
  }
}

export function apiPost<T>(url: string, body?: unknown): Promise<ApiResult<T>> {
  return apiRequest<T>(url, { method: "POST", body: JSON.stringify(body ?? {}) });
}

export function apiGet<T>(url: string): Promise<ApiResult<T>> {
  return apiRequest<T>(url, { method: "GET" });
}

/** Exposed for tests/diagnostics: an already-built success envelope. */
export { okResult };
