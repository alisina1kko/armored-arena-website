"use client";

/**
 * ARMORED ARENA — Reset passcode (after recovery email link).
 * The recovery link lands on /auth/callback, which exchanges the code for a
 * short-lived session; this page then sets the new passcode through it.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Eye, EyeOff, Loader2, Lock, ShieldCheck } from "lucide-react";
import { BrandMark } from "./icons";
import { HudBanner, HudField } from "./hud-form";
import Cursor from "./Cursor";
import { DOWNLOAD_URL, LOGIN_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, sfxClick, sfxHover } from "@/lib/sound";
import { useAccount } from "@/hooks/use-account";
import { apiPost } from "@/lib/api-client";

export default function ResetPasswordExperience() {
  const account = useAccount();
  const rootRef = useRef<HTMLDivElement>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formMsg, setFormMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    initSfx();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(".rst-anim", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out", stagger: 0.07 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setFormMsg(null);
    if (pw.length < 8 || !/\d/.test(pw) || !/[A-Za-z]/.test(pw)) {
      setFormMsg({ ok: false, text: "MIN 8 CHARS · LETTERS + NUMBERS." });
      return;
    }
    if (pw !== pw2) {
      setFormMsg({ ok: false, text: "CONFIRM PASSCODE DOES NOT MATCH." });
      return;
    }
    setBusy(true);
    try {
      const res = await apiPost("/api/auth/update-password", { password: pw, confirmPassword: pw2 });
      if (!res.ok) {
        setFormMsg({ ok: false, text: res.error.message });
        return;
      }
      setDone(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="relative flex min-h-screen flex-col bg-gunmetal bg-hex">
      <Cursor />

      <header className="border-b border-white/10 bg-black/30 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5 md:h-[72px] md:px-8">
          <Link href="/" className="flex items-center gap-3" aria-label="Armored Arena — back to base">
            <BrandMark className="h-8 w-8" />
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-2 border border-white/15 px-4 py-2 font-hud text-[10px] tracking-[0.3em] text-steel transition-colors hover:border-cyan/60 hover:text-cyan clip-notch-sm"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            BACK TO BASE
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-14 md:px-8">
        <p className="rst-anim font-hud text-xs tracking-[0.4em] text-cyan">{"// RECOVERY CHANNEL"}</p>
        <h1 className="rst-anim mt-3 font-display text-5xl font-bold tracking-[0.08em] text-white">
          NEW <span className="text-amber glow-amber">PASSCODE</span>
        </h1>
        <p className="rst-anim mt-4 text-sm leading-relaxed text-steel">
          Set a fresh passcode for your central account. It works on the website and in the game.
        </p>

        <div className="rst-anim relative mt-8 border border-white/10 bg-panel/80 p-6 backdrop-blur-sm clip-notch sm:p-8">
          {account.loading ? (
            <p className="flex items-center gap-3 py-6 font-hud text-[11px] tracking-[0.3em] text-steel">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              VERIFYING RECOVERY CHANNEL…
            </p>
          ) : done ? (
            <div className="space-y-5 text-center">
              <HudBanner variant="success">PASSCODE UPDATED — YOUR UPLINK IS SECURE AGAIN.</HudBanner>
              <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
                <Link
                  href={DOWNLOAD_URL}
                  onClick={sfxClick}
                  onMouseEnter={sfxHover}
                  className="inline-flex h-12 items-center justify-center bg-amber px-6 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)]"
                >
                  GO TO DOWNLOAD
                </Link>
                <Link
                  href="/"
                  onClick={sfxClick}
                  onMouseEnter={sfxHover}
                  className="inline-flex h-12 items-center justify-center border border-white/20 bg-white/5 px-6 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan"
                >
                  BACK TO BASE
                </Link>
              </div>
            </div>
          ) : account.authenticated ? (
            <form onSubmit={submit} noValidate className="space-y-5">
              {formMsg && <HudBanner variant="alert">{formMsg.text}</HudBanner>}
              <HudField
                label="NEW PASSCODE"
                icon={Lock}
                type={showPw ? "text" : "password"}
                name="new-password"
                autoComplete="new-password"
                placeholder="MIN 8 CHARS · LETTERS + NUMBERS"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                disabled={busy}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? "Hide passcode" : "Show passcode"}
                    className="flex h-8 w-8 items-center justify-center text-steel/70 transition-colors hover:text-amber"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
              />
              <HudField
                label="CONFIRM PASSCODE"
                icon={ShieldCheck}
                type={showPw ? "text" : "password"}
                name="confirm-password"
                autoComplete="new-password"
                placeholder="REPEAT YOUR PASSCODE"
                value={pw2}
                onChange={(e) => setPw2(e.target.value)}
                disabled={busy}
              />
              <button
                type="submit"
                disabled={busy}
                onMouseEnter={sfxHover}
                className="inline-flex h-12 w-full items-center justify-center gap-3 bg-amber font-hud text-sm font-semibold tracking-[0.3em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_30px_rgba(255,178,30,0.5)] disabled:opacity-80"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    UPDATING
                  </>
                ) : (
                  "SET NEW PASSCODE"
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-5 text-center">
              <HudBanner variant="alert">
                RECOVERY LINK INVALID OR EXPIRED — RECOVERY SESSIONS ARE SINGLE-USE. REQUEST A FRESH ONE.
              </HudBanner>
              <Link
                href={LOGIN_URL}
                onClick={sfxClick}
                onMouseEnter={sfxHover}
                className="inline-flex h-12 w-full items-center justify-center bg-amber font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)]"
              >
                BACK TO COMMAND CENTER
              </Link>
            </div>
          )}
        </div>
      </main>

      <div className="scanlines pointer-events-none fixed inset-0 z-[60] opacity-40" aria-hidden="true" />
    </div>
  );
}
