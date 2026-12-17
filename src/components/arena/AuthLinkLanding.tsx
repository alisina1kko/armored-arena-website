"use client";

/**
 * ARMORED ARENA — email-link landing (signup confirmation / password recovery).
 *
 * On a static site there is no `/auth/callback` route handler. Supabase's
 * email links can arrive in three shapes, and all three are handled here:
 *
 *   1. `?token_hash=…&type=signup|recovery`  → `verifyOtp({ token_hash, type })`
 *      (works even when the mail is opened on a different device)
 *   2. `?code=…`                             → exchanged automatically by the
 *      Supabase browser client (PKCE, same browser only)
 *   3. `#access_token=…` (implicit fallback) → detected automatically
 *
 * A `token_hash` link is what the recommended email template produces; see
 * docs/STATIC_MIGRATION.md for the template snippet.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { BrandMark } from "./icons";
import { LOGIN_URL, RESET_PASSWORD_URL } from "@/lib/links";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/browser";

type Flow = "verify" | "recovery";

const COPY: Record<Flow, { kicker: string; title: string; body: string }> = {
  verify: {
    kicker: "// UPLINK HANDSHAKE",
    title: "VERIFYING EMAIL",
    body: "Confirming your enlistment. You will be routed to the Command Center in a moment.",
  },
  recovery: {
    kicker: "// RECOVERY CHANNEL",
    title: "VERIFYING LINK",
    body: "Opening a single-use recovery session so you can set a new passcode.",
  },
};

export default function AuthLinkLanding({ flow }: { flow: Flow }) {
  const params = useSearchParams();
  const router = useRouter();
  const started = useRef(false);

  // Derived during render (no setState-in-effect): a link that already failed,
  // or a build without Supabase configuration, can never succeed.
  const [error, setError] = useState<string | null>(() => {
    const authError = params.get("error");
    if (authError) return (params.get("error_description") ?? "LINK REJECTED").toUpperCase().slice(0, 140);
    if (!isSupabaseConfigured) return "AUTH BACKEND OFFLINE — SUPABASE ENV NOT CONFIGURED. SEE docs/AUTH_SETUP.md.";
    return null;
  });

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const supabase = getSupabase();
    if (!supabase || error) return;

    const tokenHash = params.get("token_hash");
    const typeParam = params.get("type");

    const finish = () => {
      router.replace(flow === "recovery" ? `${RESET_PASSWORD_URL}?recovered=1` : `${LOGIN_URL}?verified=1`);
    };

    if (tokenHash) {
      const type = (typeParam ?? (flow === "recovery" ? "recovery" : "signup")) as
        | "signup"
        | "recovery"
        | "email"
        | "magiclink"
        | "invite"
        | "email_change";
      void supabase.auth
        .verifyOtp({ token_hash: tokenHash, type })
        .then(({ error: verifyError }) => {
          if (verifyError) {
            setError("LINK INVALID OR EXPIRED — RECOVERY LINKS ARE SINGLE-USE. REQUEST A FRESH ONE.");
            return;
          }
          finish();
        });
      return;
    }

    // PKCE `?code=` and implicit `#access_token` are consumed by the client
    // itself on init; give it a short, bounded window to land a session.
    let cancelled = false;
    let attempts = 0;
    const poll = async () => {
      if (cancelled) return;
      attempts += 1;
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        finish();
        return;
      }
      if (attempts >= 12) {
        setError("NO SESSION FOUND IN THIS LINK — IT MAY HAVE EXPIRED OR ALREADY BEEN USED.");
        return;
      }
      window.setTimeout(() => void poll(), 400);
    };
    void poll();

    return () => {
      cancelled = true;
    };
  }, [params, router, flow, error]);

  const copy = COPY[flow];

  return (
    <div className="relative flex min-h-screen flex-col bg-gunmetal bg-hex">
      <header className="border-b border-white/10 bg-black/30 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 md:h-[72px] md:px-8">
          <Link href="/" className="flex items-center gap-3" aria-label="Armored Arena — back to base">
            <BrandMark className="h-8 w-8" />
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-16 md:px-8">
        <p className="font-hud text-[10px] tracking-[0.5em] text-cyan/80">{copy.kicker}</p>
        <h1 className="mt-3 font-display text-4xl font-bold tracking-[0.06em] text-white md:text-5xl">
          {copy.title}
        </h1>
        <p className="mt-3 max-w-md font-body text-sm leading-relaxed text-steel">{copy.body}</p>

        <div className="mt-8 clip-notch border border-white/10 bg-black/40 p-6">
          {error ? (
            <div className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.16em] text-alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{error}</p>
            </div>
          ) : (
            <div className="flex items-center gap-3 font-hud text-[11px] tracking-[0.22em] text-emerald-400">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>STAND BY — WORKING</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href={LOGIN_URL}
            className="clip-notch-sm inline-flex items-center gap-2 border border-white/15 px-4 py-2 font-hud text-[10px] tracking-[0.3em] text-steel transition-colors hover:border-cyan/60 hover:text-cyan"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            COMMAND CENTER
          </Link>
          <Link
            href="/"
            className="font-hud text-[10px] tracking-[0.3em] text-steel/70 underline-offset-4 transition-colors hover:text-amber hover:underline"
          >
            BACK TO BASE
          </Link>
        </div>
      </main>
    </div>
  );
}
