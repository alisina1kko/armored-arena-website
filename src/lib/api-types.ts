/**
 * ARMORED ARENA — result envelope shared by the browser API client.
 *
 * Kept in its own module so the auth actions and the client do not import each
 * other (avoids a runtime cycle).
 */

export interface ApiFailure {
  code: string;
  message: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure; status: number };
