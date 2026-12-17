/**
 * ARMORED ARENA — authoritative request validation (server side).
 *
 * These schemas are the SINGLE SOURCE OF TRUTH used by every auth route.
 * Rules mirror the PostgreSQL constraints in supabase/migrations/0001_init.sql
 * and the change_username() RPC, so the database is the final backstop.
 */

import { z } from "zod";

/* ----------------------------- Username ------------------------------ */
/** Permanent account identifier: 3–16 chars, A-Z a-z 0-9 _ (case-insensitive unique). */
export const USERNAME_REGEX = /^[A-Za-z0-9_]{3,16}$/;

/** Administrative / system handles that cannot be registered (exact matches). */
export const RESERVED_USERNAME_EXACT = [
  "admin",
  "administrator",
  "mod",
  "moderator",
  "staff",
  "support",
  "system",
  "official",
  "root",
  "nora",
  "armored",
  "arena",
] as const;

/** Reserved prefixes — block impersonation like ADMIN_77 or NORA_OFFICIAL. */
export const RESERVED_USERNAME_PREFIXES = [
  "admin_",
  "mod_",
  "moderator_",
  "staff_",
  "support_",
  "system_",
  "official_",
  "root_",
  "nora_",
  "ai_",
  "armored_",
  "arena_",
] as const;

export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function isUsernameReserved(username: string): boolean {
  const u = normalizeUsername(username);
  if ((RESERVED_USERNAME_EXACT as readonly string[]).includes(u)) return true;
  return RESERVED_USERNAME_PREFIXES.some((p) => u.startsWith(p));
}

export const usernameSchema = z
  .string()
  .trim()
  .min(1)
  .max(16)
  .regex(USERNAME_REGEX, "3-16 CHARS · A-Z 0-9 _")
  .refine((v) => !isUsernameReserved(v), "CALLSIGN RESERVED");

/* ------------------------------- Email ------------------------------- */
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(EMAIL_REGEX, "INVALID EMAIL");

/* ------------------------------ Password ----------------------------- */
/** Min 8, max 72 (GoTrue/bcrypt byte limit), letters + digits required. */
export const COMMON_PASSWORDS = [
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "1234567890",
  "qwertyuiop",
  "11111111",
  "iloveyou",
  "letmein1",
  "sunshine1",
  "princess1",
  "football1",
  "baseball1",
  "abc123456",
  "monkey123",
  "dragon123",
  "trustno1",
  "welcome1",
  "welcome123",
  "admin1234",
  "master123",
] as const;

export const passwordSchema = z
  .string()
  .min(8, "MIN 8 CHARS")
  .max(72, "MAX 72 CHARS")
  .regex(/[A-Za-z]/, "LETTERS + NUMBERS")
  .regex(/\d/, "LETTERS + NUMBERS")
  .refine((v) => !(COMMON_PASSWORDS as readonly string[]).includes(v.toLowerCase()), "PASSWORD TOO COMMON");

/** Cross-field policy: the password must not embed the username or email. */
export function passwordIdentityViolation(
  password: string,
  username?: string,
  email?: string
): string | null {
  const pw = password.toLowerCase();
  if (username && pw.includes(normalizeUsername(username))) return "PASSWORD CONTAINS CALLSIGN";
  if (email) {
    const local = email.split("@")[0]?.toLowerCase() ?? "";
    if (local.length >= 3 && pw.includes(local)) return "PASSWORD CONTAINS EMAIL";
  }
  return null;
}

/* ---------------------------- Display name --------------------------- */
/**
 * Public in-game identity. NOT an authentication credential — can be changed
 * freely without affecting username or account id.
 */
export const DISPLAY_NAME_REGEX = /^[\p{L}\p{N} _.:-]{2,24}$/u;

export const displayNameSchema = z
  .string()
  .trim()
  .min(2, "2-24 CHARS")
  .max(24, "2-24 CHARS")
  .regex(DISPLAY_NAME_REGEX, "LETTERS, DIGITS, SPACE, _ . : - ONLY");

export const avatarUrlSchema = z
  .string()
  .trim()
  .max(512)
  .regex(/^https?:\/\/\S+$/i, "HTTPS URL")
  .nullable()
  .optional();

/* ------------------------------ Schemas ------------------------------ */
export const registerSchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().max(72).optional(),
    termsAccepted: z.literal(true),
  })
  .refine(
    (v) => v.confirmPassword === undefined || v.confirmPassword === v.password,
    { path: ["confirmPassword"], message: "DOES NOT MATCH" }
  );

export const loginSchema = z.object({
  /** Username or email — both resolve to the same account. */
  id: z.string().trim().min(3, "MIN 3 CHARS").max(254),
  password: z.string().min(1, "REQUIRED").max(72),
});

export const updatePasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string().max(72).optional(),
  })
  .refine(
    (v) => v.confirmPassword === undefined || v.confirmPassword === v.password,
    { path: ["confirmPassword"], message: "DOES NOT MATCH" }
  );

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resendVerificationSchema = z.object({ email: emailSchema });
export const verifyOtpSchema = z.object({
  email: emailSchema,
  token: z.string().trim().regex(/^\d{6}$/, "6-DIGIT CODE"),
});

export const profileUpdateSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    avatarUrl: avatarUrlSchema,
  })
  .refine((v) => v.displayName !== undefined || v.avatarUrl !== undefined, "NOTHING TO UPDATE");

export const usernameChangeSchema = z.object({ username: usernameSchema });

/* --------------------------- Game API schemas ------------------------ */
export const gameLoginSchema = z.object({
  username: z.string().trim().min(1, "REQUIRED").max(64),
  password: z.string().min(1, "REQUIRED").max(72),
});

export const gameRefreshSchema = z.object({
  refresh_token: z.string().trim().min(10, "REQUIRED").max(1024),
});
