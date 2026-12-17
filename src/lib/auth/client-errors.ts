"use client";

/**
 * ARMORED ARENA — client-side mapping of server error codes to HUD messages.
 * Pure and testable. Guarantees anti-enumeration wording stays consistent
 * across every screen (login, download, account, reset).
 */

import type { ApiFailure } from "@/lib/api-client";

export interface MappedAuthError {
  /** HUD form field the error belongs to (cs/email/pw/pw2/id), if field-level. */
  field?: string;
  message: string;
}

export function mapAuthError(error: ApiFailure): MappedAuthError {
  switch (error.code) {
    case "USERNAME_TAKEN":
      return { field: "cs", message: "CALLSIGN TAKEN" };
    case "EMAIL_TAKEN":
      return { field: "email", message: "EMAIL REGISTERED" };
    case "WEAK_PASSWORD":
      return { field: "pw", message: error.message };
    case "EMAIL_NOT_VERIFIED":
      return { message: "EMAIL NOT VERIFIED — CONFIRM YOUR EMAIL TO OPEN THE UPLINK." };
    case "ACCOUNT_SUSPENDED":
      return { message: "ACCOUNT SUSPENDED — CONTACT COMMAND." };
    case "ACCOUNT_BANNED":
      return { message: "ACCOUNT PERMANENTLY BANNED." };
    case "RATE_LIMITED":
    case "EMAIL_SEND_LIMITED":
      return { message: "COOLDOWN ACTIVE — TOO MANY ATTEMPTS. WAIT A MOMENT AND RETRY." };
    case "SUPABASE_NOT_CONFIGURED":
      return {
        message: "AUTH BACKEND OFFLINE — SUPABASE ENV NOT CONFIGURED (SEE docs/AUTH_SETUP.md).",
      };
    case "NETWORK_ERROR":
      return { message: "UPLINK FAILURE — CHECK CONNECTION AND RETRY." };
    case "VALIDATION_ERROR": {
      // Server sends "USERNAME — 3-16 CHARS · A-Z 0-9 _" style messages.
      const m = /^([A-Z_]+)\s+—\s+(.+)$/.exec(error.message);
      if (m) {
        const map: Record<string, string> = {
          USERNAME: "cs",
          EMAIL: "email",
          PASSWORD: "pw",
          CONFIRMPASSWORD: "pw2",
          ID: "id",
        };
        const field = map[m[1]];
        if (field) return { field, message: m[2].toUpperCase() };
      }
      return { message: error.message };
    }
    default:
      return { message: error.message || "REQUEST REJECTED — TRY AGAIN." };
  }
}
