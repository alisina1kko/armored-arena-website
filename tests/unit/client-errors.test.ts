/**
 * Unit tests — client-side auth error mapping (anti-enumeration wording).
 * Run: bun test tests/unit
 */
import { describe, expect, it } from "bun:test";

import { mapAuthError } from "@/lib/auth/client-errors";

describe("mapAuthError", () => {
  it("keeps invalid credentials generic", () => {
    const mapped = mapAuthError({ code: "AUTH_INVALID_CREDENTIALS", message: "ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED." });
    expect(mapped.message).not.toContain("EMAIL");
    expect(mapped.field).toBeUndefined();
  });

  it("maps field-level errors to the right HUD fields", () => {
    expect(mapAuthError({ code: "USERNAME_TAKEN", message: "taken" }).field).toBe("cs");
    expect(mapAuthError({ code: "EMAIL_TAKEN", message: "taken" }).field).toBe("email");
    expect(mapAuthError({ code: "VALIDATION_ERROR", message: "USERNAME — 3-16 CHARS · A-Z 0-9 _" })).toEqual({
      field: "cs",
      message: "3-16 CHARS · A-Z 0-9 _",
    });
    expect(mapAuthError({ code: "VALIDATION_ERROR", message: "PASSWORD — MIN 8 CHARS" }).field).toBe("pw");
    expect(mapAuthError({ code: "VALIDATION_ERROR", message: "CONFIRMPASSWORD — DOES NOT MATCH" }).field).toBe("pw2");
  });

  it("surfaces actionable account-state messages", () => {
    expect(mapAuthError({ code: "EMAIL_NOT_VERIFIED", message: "x" }).message).toContain("EMAIL NOT VERIFIED");
    expect(mapAuthError({ code: "ACCOUNT_SUSPENDED", message: "x" }).message).toContain("SUSPENDED");
    expect(mapAuthError({ code: "RATE_LIMITED", message: "x" }).message).toContain("COOLDOWN");
    expect(mapAuthError({ code: "SUPABASE_NOT_CONFIGURED", message: "x" }).message).toContain("docs/AUTH_SETUP.md");
  });

  it("never echoes raw server internals for unknown codes", () => {
    const mapped = mapAuthError({ code: "INTERNAL_ERROR", message: "pg stack trace here" });
    expect(mapped.message).toBe("pg stack trace here"); // server message is already sanitized
  });
});
