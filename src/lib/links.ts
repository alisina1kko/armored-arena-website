/**
 * Central CTA link constants — rewire every button on the site from one place.
 * The DEMO download is gated server-side: the browser asks the game-api Edge
 * Function for a single-use ticket (`/api/game/download/ticket`) and follows a
 * server-controlled HTTP 302 to the real installer URL. The installer URL lives
 * only in the `AA_DOWNLOAD_URL` Edge Function secret — never in the static
 * bundle. `NEXT_PUBLIC_DOWNLOAD_FILE_URL` is DEPRECATED and unused by the code;
 * do not set it.
 *
 * These are ROUTE paths, deliberately WITHOUT the deployment base path.
 * `next/link` and the App Router apply `basePath` once when they build a URL;
 * pre-prefixing them with `asset()` produced `/repo/repo/login` on GitHub Pages
 * project sites. Use `asset()` only for public FILES (images, icons), never
 * for `href` values that go through `next/link`.
 */

export const DOWNLOAD_URL = "/download";
export const LOGIN_URL = "/login";
/** Signup tab of the command center (login page, ENLIST mode) */
export const SIGNUP_URL = "/login?mode=enlist";
/** Player account console (display name, callsign, passcode) */
export const ACCOUNT_URL = "/account";
/** New-password page after the recovery email link */
export const RESET_PASSWORD_URL = "/reset-password";
