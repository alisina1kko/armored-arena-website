/**
 * Unit tests — pure HTTP/auth helpers (framework-free).
 * Run: bun test tests/unit
 */
import { describe, expect, it } from "bun:test";

import {
  extractBearerToken,
  genericInvalidCredentials,
  isSameOrigin,
  originAllowed,
  sanitizeNextPath,
} from "@/lib/auth/pure";

function req(headers: Record<string, string>): Request {
  return new Request("https://armored-arena.example.com/api/auth/login", { headers });
}

describe("extractBearerToken", () => {
  it("parses Bearer tokens", () => {
    expect(extractBearerToken(req({ Authorization: "Bearer abc.def.ghi" }))).toBe("abc.def.ghi");
  });

  it("is case-insensitive and trims", () => {
    expect(extractBearerToken(req({ Authorization: "bearer   tok " }))).toBe("tok");
  });

  it("rejects missing or malformed headers", () => {
    expect(extractBearerToken(req({}))).toBeNull();
    expect(extractBearerToken(req({ Authorization: "Basic abc" }))).toBeNull();
    expect(extractBearerToken(req({ Authorization: "Bearer   " }))).toBeNull();
  });
});

describe("isSameOrigin (CSRF)", () => {
  it("allows requests without Origin (native EXE clients)", () => {
    expect(isSameOrigin(req({ Host: "armored-arena.example.com" }))).toBe(true);
  });

  it("allows matching origins", () => {
    expect(
      isSameOrigin(req({ Host: "armored-arena.example.com", Origin: "https://armored-arena.example.com" }))
    ).toBe(true);
  });

  it("respects x-forwarded-host", () => {
    expect(
      isSameOrigin(
        req({
          "x-forwarded-host": "play.armoredarena.gg",
          "x-forwarded-proto": "https",
          Origin: "https://play.armoredarena.gg",
        })
      )
    ).toBe(true);
  });

  it("rejects mismatched origins", () => {
    expect(
      isSameOrigin(req({ Host: "armored-arena.example.com", Origin: "https://evil.example.net" }))
    ).toBe(false);
  });
});

describe("sanitizeNextPath", () => {
  it("allows internal paths", () => {
    expect(sanitizeNextPath("/reset-password", "/login")).toBe("/reset-password");
    expect(sanitizeNextPath("/login?verified=1", "/login")).toBe("/login?verified=1");
  });

  it("blocks absolute, protocol-relative and scheme paths", () => {
    expect(sanitizeNextPath("https://evil.net/x", "/login")).toBe("/login");
    expect(sanitizeNextPath("//evil.net/x", "/login")).toBe("/login");
    expect(sanitizeNextPath("C:\\Users", "/login")).toBe("/login");
    expect(sanitizeNextPath("javascript:alert(1)", "/login")).toBe("/login");
  });

  it("falls back when missing", () => {
    expect(sanitizeNextPath(null, "/login?verified=1")).toBe("/login?verified=1");
  });
});

describe("originAllowed (game CORS)", () => {
  it("denies empty origin", () => {
    expect(originAllowed(null, ["https://docs.armoredarena.gg"])).toBe(false);
  });

  it("allows only whitelisted origins", () => {
    const list = ["https://docs.armoredarena.gg"];
    expect(originAllowed("https://docs.armoredarena.gg", list)).toBe(true);
    expect(originAllowed("https://evil.net", list)).toBe(false);
  });
});

describe("genericInvalidCredentials", () => {
  it("is always the same opaque message (anti-enumeration)", () => {
    expect(genericInvalidCredentials().message).toBe("ACCESS DENIED — CALLSIGN OR PASSCODE REJECTED.");
    expect(genericInvalidCredentials().status).toBe(401);
  });
});
