"use client";

/**
 * ARMORED ARENA — browser-to-desktop authorization screen.
 *
 * The desktop game opens this page in the system browser with:
 *   ?state=…&code_challenge=…&code_challenge_method=S256&redirect_uri=http://127.0.0.1:<port>/callback
 *
 * This page:
 *   1. validates the request shape (state / challenge / loopback redirect),
 *   2. requires an authenticated, verified, active account (never silent),
 *   3. shows an EXPLICIT "Authorize" / "Cancel" decision,
 *   4. on approve, asks the Edge Function for a short-lived single-use code and
 *      redirects ONLY that opaque code back to the exact loopback URI.
 *
 * No access token, refresh token, password or service key ever enters the
 * callback URL.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2, ShieldCheck, ShieldX } from "lucide-react";
import { BrandMark } from "./icons";
import { LOGIN_URL } from "@/lib/links";
import { useAccount } from "@/hooks/use-account";
import { apiPost } from "@/lib/api-client";
import { GAME_API_BASE, getSupabase, isAccountServiceConfigured } from "@/lib/supabase/browser";

const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const LOOPBACK_RE = /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}\/callback$/;

type Phase = "checking" | "invalid" | "login" | "verify" | "blocked" | "ready" | "submitting" | "error";

export default function AuthorizeExperience() {
  const params = useSearchParams();
  const account = useAccount();

  const request = useMemo(() => {
    const state = params.get("state") ?? "";
    const challenge = params.get("code_challenge") ?? "";
    const method = params.get("code_challenge_method") ?? "";
    const redirect = params.get("redirect_uri") ?? "";
    const valid =
      STATE_RE.test(state) &&
      CHALLENGE_RE.test(challenge) &&
      method === "S256" &&
      LOOPBACK_RE.test(redirect);
    return { state, challenge, method, redirect, valid };
  }, [params]);

  const [phase, setPhase] = useState<Phase>("checking");
  const [error, setError] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  // Base-path-free return path so next/link + the App Router prefix it once.
  const nextPath = `/auth/authorize?${params.toString()}`;

  useEffect(() => {
    if (!request.valid) {
      setPhase("invalid");
      return;
    }
    if (account.loading) {
      setPhase("checking");
      return;
    }
    if (!account.authenticated) {
      setPhase("login");
      return;
    }
    if (!account.emailVerified) {
      setPhase("verify");
      return;
    }
    if (account.profile && account.profile.account_status !== "active") {
      setPhase("blocked");
      return;
    }
    setPhase("ready");
  }, [request.valid, account.loading, account.authenticated, account.emailVerified, account.profile]);

  async function resendVerification() {
    if (resendBusy || !account.email) return;
    setResendBusy(true);
    try {
      const res = await apiPost("/api/auth/resend-verification", { email: account.email });
      setResendMsg(res.ok ? "CONFIRMATION RE-DISPATCHED — CHECK YOUR INBOX." : "COULD NOT RESEND — TRY AGAIN SHORTLY.");
    } finally {
      setResendBusy(false);
    }
  }

  function returnToGame(query: string) {
    window.location.replace(`${request.redirect}?${query}`);
  }

  async function approve() {
    if (!request.valid) return;
    setPhase("submitting");
    setError(null);
    if (!isAccountServiceConfigured) {
      setError("ACCOUNT SERVICE NOT CONFIGURED — SIGN-IN CANNOT COMPLETE.");
      setPhase("error");
      return;
    }
    const supabase = getSupabase();
    const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
    const accessToken = data.session?.access_token ?? "";
    if (!accessToken) {
      setPhase("login");
      return;
    }
    try {
      const res = await fetch(`${GAME_API_BASE}/api/game/auth/desktop/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        body: JSON.stringify({
          state: request.state,
          code_challenge: request.challenge,
          code_challenge_method: "S256",
          redirect_uri: request.redirect,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { success?: boolean; code?: string; error?: { message?: string } };
      if (!res.ok || body.success !== true || !body.code) {
        setError(body.error?.message ?? "AUTHORIZATION FAILED — TRY AGAIN.");
        setPhase("error");
        return;
      }
      returnToGame(`code=${encodeURIComponent(body.code)}&state=${encodeURIComponent(request.state)}`);
    } catch {
      setError("UPLINK FAILURE — CHECK YOUR CONNECTION AND RETRY.");
      setPhase("error");
    }
  }

  const callsign = account.profile?.username ? `@${account.profile.username.toUpperCase()}` : "your account";

  return (
    <div className="relative flex min-h-screen flex-col bg-gunmetal bg-hex">
      <header className="border-b border-white/10 bg-black/30 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5 md:h-[72px] md:px-8">
          <Link href="/" className="flex items-center gap-3" aria-label="Armored Arena — back to base">
            <BrandMark className="h-8 w-8" />
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
          </Link>
          <span className="font-hud text-[10px] tracking-[0.3em] text-steel/70">SECURE SIGN-IN</span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-16 md:px-8">
        <p className="font-hud text-[10px] tracking-[0.5em] text-cyan/80">{"// DESKTOP AUTHORIZATION"}</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-[0.06em] text-white md:text-5xl">
          AUTHORIZE <span className="text-amber glow-amber">SIGN-IN</span>
        </h1>

        <div className="mt-8 clip-notch border border-white/10 bg-black/40 p-6">
          {phase === "checking" && (
            <div className="flex items-center gap-3 font-hud text-[11px] tracking-[0.22em] text-cyan">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              CHECKING SESSION…
            </div>
          )}

          {phase === "invalid" && (
            <div className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.16em] text-alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>THIS SIGN-IN REQUEST IS INVALID OR WAS TAMPERED WITH. START THE SIGN-IN AGAIN FROM THE GAME.</p>
            </div>
          )}

          {phase === "login" && (
            <div>
              <p className="font-hud text-[11px] leading-relaxed tracking-[0.18em] text-steel">
                SIGN IN TO YOUR ARMORED ARENA ACCOUNT TO CONTINUE. YOU WILL RETURN HERE AUTOMATICALLY.
              </p>
              <Link
                href={`${LOGIN_URL}?mode=login&next=${encodeURIComponent(nextPath)}`}
                className="mt-5 inline-flex h-12 items-center justify-center bg-amber px-7 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal clip-btn hover:brightness-110"
              >
                LOG IN
              </Link>
              <Link
                href={`${LOGIN_URL}?mode=enlist&next=${encodeURIComponent(nextPath)}`}
                className="mt-3 block font-hud text-[10px] tracking-[0.25em] text-cyan underline-offset-4 hover:underline"
              >
                NO ACCOUNT? ENLIST FREE
              </Link>
            </div>
          )}

          {phase === "verify" && (
            <div>
              <p className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.18em] text-cyan">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                VERIFY YOUR EMAIL BEFORE AUTHORIZING A DESKTOP SIGN-IN.
              </p>
              {resendMsg ? (
                <p className="mt-3 font-hud text-[10px] tracking-[0.2em] text-cyan">{resendMsg}</p>
              ) : (
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={resendBusy}
                  className="mt-4 inline-flex h-11 items-center justify-center border border-cyan/50 bg-cyan/10 px-5 font-hud text-[10px] font-semibold tracking-[0.25em] text-cyan clip-btn hover:bg-cyan/20 disabled:opacity-70"
                >
                  {resendBusy ? "RE-DISPATCHING…" : "RESEND CONFIRMATION"}
                </button>
              )}
            </div>
          )}

          {phase === "blocked" && (
            <div className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.16em] text-alert">
              <ShieldX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>THIS ACCOUNT IS SUSPENDED OR DISABLED AND CANNOT AUTHORIZE A DESKTOP SIGN-IN.</p>
            </div>
          )}

          {(phase === "ready" || phase === "submitting") && (
            <div>
              <p className="font-hud text-[11px] leading-relaxed tracking-[0.18em] text-steel">
                THE <span className="text-white">ARMORED ARENA</span> DESKTOP APP IS REQUESTING TO SIGN YOU IN AS{" "}
                <span className="text-amber">{callsign}</span>.
              </p>
              <p className="mt-3 font-hud text-[10px] leading-relaxed tracking-[0.18em] text-steel/70">
                ONLY APPROVE IF YOU STARTED THIS SIGN-IN FROM THE GAME ON THIS PC.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={approve}
                  disabled={phase === "submitting"}
                  className="inline-flex h-12 flex-1 items-center justify-center gap-2 bg-amber px-6 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal clip-btn hover:brightness-110 disabled:opacity-70"
                >
                  {phase === "submitting" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  {phase === "submitting" ? "AUTHORIZING…" : "AUTHORIZE"}
                </button>
                <button
                  type="button"
                  onClick={() => returnToGame(`error=access_denied&state=${encodeURIComponent(request.state)}`)}
                  disabled={phase === "submitting"}
                  className="inline-flex h-12 flex-1 items-center justify-center border border-white/15 px-6 font-hud text-xs font-semibold tracking-[0.25em] text-steel clip-btn hover:border-alert/60 hover:text-alert disabled:opacity-70"
                >
                  CANCEL
                </button>
              </div>
            </div>
          )}

          {phase === "error" && (
            <div>
              <div className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.16em] text-alert">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>{error ?? "AUTHORIZATION FAILED — TRY AGAIN."}</p>
              </div>
              <button
                type="button"
                onClick={() => setPhase("ready")}
                className="mt-5 inline-flex h-11 items-center justify-center border border-white/15 px-5 font-hud text-[10px] font-semibold tracking-[0.25em] text-steel clip-btn hover:border-cyan/60 hover:text-cyan"
              >
                TRY AGAIN
              </button>
            </div>
          )}
        </div>

        <p className="mt-6 font-hud text-[10px] leading-relaxed tracking-[0.2em] text-steel/50">
          YOUR PASSWORD AND TOKENS NEVER LEAVE THIS PAGE. ONLY A SHORT-LIVED, SINGLE-USE CODE IS RETURNED TO THE GAME.
        </p>
      </main>
    </div>
  );
}
