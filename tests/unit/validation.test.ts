/**
 * Unit tests — account validation schemas (authoritative server rules).
 * Run: bun test tests/unit
 */
import { describe, expect, it } from "bun:test";

import {
  emailSchema,
  displayNameSchema,
  gameLoginSchema,
  isUsernameReserved,
  passwordIdentityViolation,
  passwordSchema,
  registerSchema,
  usernameSchema,
} from "@/lib/auth/validation";

describe("usernameSchema", () => {
  it("accepts valid callsigns", () => {
    for (const name of ["ShadowTank", "IRONHIDE_77", "abc", "a_b_c_1_2", "000"]) {
      expect(usernameSchema.safeParse(name).success).toBe(true);
    }
  });

  it("rejects too short / too long", () => {
    expect(usernameSchema.safeParse("ab").success).toBe(false);
    expect(usernameSchema.safeParse("a".repeat(17)).success).toBe(false);
  });

  it("rejects invalid characters", () => {
    for (const name of ["has space", "däsh-", "user!name", "call$ign", "-leading", null as unknown as string]) {
      expect(usernameSchema.safeParse(name).success).toBe(false);
    }
  });

  it("rejects reserved administrative handles", () => {
    expect(usernameSchema.safeParse("admin").success).toBe(false);
    expect(usernameSchema.safeParse("Admin").success).toBe(false);
    expect(usernameSchema.safeParse("ADMIN_77").success).toBe(false);
    expect(usernameSchema.safeParse("nora").success).toBe(false);
    expect(usernameSchema.safeParse("NORA_OFFICIAL").success).toBe(false);
    expect(usernameSchema.safeParse("support").success).toBe(false);
    expect(isUsernameReserved("moderator")).toBe(true);
    expect(isUsernameReserved("ShadowTank")).toBe(false);
  });

  it("trims whitespace before validating", () => {
    const parsed = usernameSchema.safeParse("  ShadowTank  ");
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe("ShadowTank");
  });
});

describe("emailSchema", () => {
  it("accepts valid emails and lowercases", () => {
    const parsed = emailSchema.safeParse("  Captain@Arena.GG  ");
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toBe("captain@arena.gg");
  });

  it("rejects invalid emails", () => {
    for (const bad of ["nope", "a@b", "@x.com", "user@@host.com", "a b@c.com"]) {
      expect(emailSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("passwordSchema", () => {
  it("accepts letters+digits with min 8 chars", () => {
    expect(passwordSchema.safeParse("Talon-99").success).toBe(true);
    expect(passwordSchema.safeParse("armored123").success).toBe(true);
  });

  it("rejects weak / short / digitless", () => {
    expect(passwordSchema.safeParse("a1b2c3d").success).toBe(false); // 7 chars
    expect(passwordSchema.safeParse("nodigitshere").success).toBe(false);
    expect(passwordSchema.safeParse("12345678").success).toBe(false);
    expect(passwordSchema.safeParse("password123").success).toBe(false); // denylist
    expect(passwordSchema.safeParse("x".repeat(73) + "1").success).toBe(false); // >72
  });
});

describe("passwordIdentityViolation", () => {
  it("flags passwords containing the username", () => {
    expect(passwordIdentityViolation("ShadowTank99!", "ShadowTank")).toBe("PASSWORD CONTAINS CALLSIGN");
    expect(passwordIdentityViolation("t4lon-99", "ShadowTank")).toBeNull();
  });

  it("flags passwords containing the email local part", () => {
    expect(passwordIdentityViolation("captain123x", undefined, "captain@arena.gg")).toBe(
      "PASSWORD CONTAINS EMAIL"
    );
  });
});

describe("displayNameSchema", () => {
  it("accepts display names like THE PHANTOM", () => {
    expect(displayNameSchema.safeParse("THE PHANTOM").success).toBe(true);
    expect(displayNameSchema.safeParse("Aurèle-2").success).toBe(true);
  });

  it("rejects too short / too long / forbidden chars", () => {
    expect(displayNameSchema.safeParse("A").success).toBe(false);
    expect(displayNameSchema.safeParse("x".repeat(25)).success).toBe(false);
    expect(displayNameSchema.safeParse("bad<script>").success).toBe(false);
  });
});

describe("registerSchema", () => {
  const base = {
    username: "ShadowTank",
    email: "shadow@arena.gg",
    password: "Rusted4Armor",
    confirmPassword: "Rusted4Armor",
    termsAccepted: true,
  };

  it("accepts a complete valid registration", () => {
    expect(registerSchema.safeParse(base).success).toBe(true);
  });

  it("requires terms acceptance", () => {
    expect(registerSchema.safeParse({ ...base, termsAccepted: false }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, termsAccepted: undefined }).success).toBe(false);
  });

  it("rejects mismatched confirmation", () => {
    expect(registerSchema.safeParse({ ...base, confirmPassword: "different99" }).success).toBe(false);
  });

  it("rejects when username is reserved", () => {
    expect(registerSchema.safeParse({ ...base, username: "admin" }).success).toBe(false);
  });
});

describe("gameLoginSchema", () => {
  it("accepts username+password", () => {
    expect(gameLoginSchema.safeParse({ username: "ShadowTank", password: "pw" }).success).toBe(true);
  });

  it("requires both fields", () => {
    expect(gameLoginSchema.safeParse({ username: "ShadowTank" }).success).toBe(false);
    expect(gameLoginSchema.safeParse({ password: "pw" }).success).toBe(false);
  });
});
