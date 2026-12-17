"use client";

/**
 * ARMORED ARENA — DEMO download bay.
 *
 * The installer is NEVER referenced by a static bundle URL. A verified,
 * active, signed-in player asks the Edge Function for a short-lived, single-use
 * download ticket; the browser is then sent to the authenticated
 * `/api/game/download/file` endpoint, which consumes the ticket once and
 * answers an HTTP 302 redirect to the real installer URL (a server secret).
 * Eligibility (authenticated + email verified + active account) is
 * enforced server-side — hiding the button is not the security boundary.
 *
 * When no installer is configured server-side (`AA_DOWNLOAD_URL` unset), the
 * endpoint answers `available:false` and this page shows an honest
 * "AWAITING OPEN BETA" state instead of a dead link or a fake version.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  ChevronLeft,
  CircleAlert,
  HardDrive,
  Loader2,
  Monitor,
  ShieldX,
  UserCheck,
} from "lucide-react";
import { BrandMark, WindowsLogo } from "./icons";
import Cursor from "./Cursor";
import { LOGIN_URL, SIGNUP_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, sfxClick, sfxHover } from "@/lib/sound";
import { useAccount } from "@/hooks/use-account";
import { apiPost } from "@/lib/api-client";
import { GAME_API_BASE, getSupabase, isAccountServiceConfigured } from "@/lib/supabase/browser";

/** Honest, verifiable DEMO prerequisites — no invented specs or version numbers. */
const REQUIREMENTS = [
  { icon: Monitor, k: "OS", v: "Windows 10 / 11 (64-bit)" },
  { icon: HardDrive, k: "RUNTIME", v: "WebView2 (installed automatically if missing)" },
  { icon: UserCheck, k: "ACCOUNT", v: "Free Armored Arena account" },
  { icon: BadgeCheck, k: "EMAIL", v: "Verified address" },
];

const STEPS = [
  { n: "01", title: "ENLIST", desc: "Create your free callsign in the Command Center." },
  { n: "02", title: "VERIFY", desc: "Confirm your email — DEMO downloads open for verified accounts." },
  { n: "03", title: "DEPLOY", desc: "Download the DEMO installer, run setup and deploy into the Arena." },
];

type DownloadState = "idle" | "loading" | "unavailable" | "error";

export default function DownloadExperience() {
  const rootRef = useRef<HTMLDivElement>(null);
  const account = useAccount();
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [downloadState, setDownloadState] = useState<DownloadState>("idle");
  const [notice, setNotice] = useState<string | null>(null);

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

  useEffect(() => {
    initSfx();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: 0.05 });
      tl.fromTo(".dl-card", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.75, ease: "power3.out" })
        .fromTo(".dl-anim", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, stagger: 0.07 }, "-=0.3");
    }, rootRef);
    return () => ctx.revert();
  }, []);

  async function requestDownload() {
    setNotice(null);
    if (!isAccountServiceConfigured) {
      setNotice("ACCOUNT SERVICE NOT CONFIGURED — DOWNLOAD CANNOT START.");
      setDownloadState("error");
      return;
    }
    setDownloadState("loading");
    try {
      const supabase = getSupabase();
      const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
      const token = data.session?.access_token ?? "";
      if (!token) {
        setNotice("SESSION EXPIRED — PLEASE LOG IN AGAIN.");
        setDownloadState("error");
        return;
      }
      const res = await fetch(`${GAME_API_BASE}/api/game/download/ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        cache: "no-store",
        body: "{}",
      });
      const body = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        available?: boolean;
        ticket?: string;
        error?: { message?: string };
      };
      if (!res.ok || body.success !== true) {
        setNotice(body.error?.message ?? "DOWNLOAD AUTHORIZATION FAILED — TRY AGAIN.");
        setDownloadState("error");
        return;
      }
      if (body.available && body.ticket) {
        window.location.href = `${GAME_API_BASE}/api/game/download/file?ticket=${encodeURIComponent(body.ticket)}`;
        return;
      }
      setDownloadState("unavailable");
    } catch {
      setNotice("UPLINK FAILURE — CHECK YOUR CONNECTION AND RETRY.");
      setDownloadState("error");
    }
  }

  const verified = account.authenticated && account.emailVerified;
  const isActive = !account.profile || account.profile.account_status === "active";

  return (
    <div ref={rootRef} className="relative flex min-h-screen flex-col bg-gunmetal bg-hex">
      <Cursor />

      {/* top bar */}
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

      {/* main */}
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 md:px-8 md:py-20">
        <p className="dl-anim font-hud text-xs tracking-[0.4em] text-cyan">{"// DEPLOYMENT BAY"}</p>
        <h1 className="dl-anim mt-3 font-display text-5xl font-bold tracking-[0.08em] text-white md:text-6xl">
          GET THE <span className="text-amber glow-amber">DEMO</span>
        </h1>
        <p className="dl-anim mt-4 max-w-xl text-sm leading-relaxed text-steel md:text-base">
          Armored Arena is preparing its first DEMO release. Enlist, verify your email and deploy
          straight into the Arena — one Windows installer, no launcher bloat.
        </p>

        {/* installer card */}
        <div className="dl-card premium-frame clip-notch mt-10 p-7 sm:p-9">
          <div className="flex flex-col gap-7 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-5">
              <span className="hud-frame hud-frame-cyan flex h-16 w-16 shrink-0 items-center justify-center border border-white/15 bg-black/40 clip-notch-sm">
                <WindowsLogo className="h-8 w-8 text-cyan" />
              </span>
              <div>
                <p className="font-display text-2xl font-bold tracking-[0.1em] text-white">ARMORED ARENA</p>
                <p className="mt-1 font-hud text-[10px] tracking-[0.25em] text-steel">DEMO · WINDOWS INSTALLER</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="border border-amber/50 bg-amber/10 px-2.5 py-1 font-hud text-[9px] tracking-[0.25em] text-amber">
                    DEMO BUILD
                  </span>
                  <span className="border border-white/15 bg-white/5 px-2.5 py-1 font-hud text-[9px] tracking-[0.25em] text-steel">
                    WINDOWS 10 / 11 · 64-BIT
                  </span>
                  <span className="border border-emerald-400/50 bg-emerald-400/10 px-2.5 py-1 font-hud text-[9px] tracking-[0.25em] text-emerald-400">
                    FREE
                  </span>
                </div>
              </div>
            </div>

            {/*
             * Account-aware CTA — real state, no fake downloads:
             *   loading            → sync indicator
             *   logged out         → directed to enlist / login
             *   unverified         → email confirmation required
             *   suspended/disabled → blocked
             *   verified + active  → server-issued ticket → authenticated file
             */}
            {account.loading ? (
              <button
                type="button"
                disabled
                className="inline-flex h-14 shrink-0 items-center justify-center gap-3 border border-white/15 bg-white/5 px-8 font-hud text-sm font-semibold tracking-[0.25em] text-steel clip-notch-sm"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                SYNCING UPLINK
              </button>
            ) : !account.authenticated ? (
              <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
                <Link
                  href={SIGNUP_URL}
                  onClick={sfxClick}
                  onMouseEnter={sfxHover}
                  className="inline-flex h-14 items-center justify-center bg-amber px-8 font-hud text-sm font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_35px_rgba(255,178,30,0.55)] hover:brightness-110"
                >
                  ENLIST FREE
                </Link>
                <Link
                  href={LOGIN_URL}
                  onClick={sfxClick}
                  onMouseEnter={sfxHover}
                  className="inline-flex h-14 items-center justify-center border border-white/15 bg-white/5 px-8 font-hud text-sm font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan"
                >
                  LOG IN
                </Link>
              </div>
            ) : !account.emailVerified ? (
              <div className="shrink-0 border border-cyan/30 bg-cyan/5 p-4 clip-notch-sm">
                <p className="flex items-start gap-3 font-hud text-[10px] leading-relaxed tracking-[0.2em] text-cyan/90">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  VERIFY YOUR EMAIL TO UNLOCK DEPLOYMENT.
                </p>
                {resendMsg ? (
                  <p className="mt-3 font-hud text-[10px] tracking-[0.2em] text-cyan">{resendMsg}</p>
                ) : (
                  <button
                    type="button"
                    onClick={resendVerification}
                    disabled={resendBusy}
                    onMouseEnter={sfxHover}
                    className="mt-3 inline-flex h-10 items-center justify-center border border-cyan/50 bg-cyan/10 px-5 font-hud text-[10px] font-semibold tracking-[0.25em] text-cyan transition-all duration-300 clip-btn hover:bg-cyan/20 disabled:opacity-70"
                  >
                    {resendBusy ? "RE-DISPATCHING…" : "RESEND CONFIRMATION"}
                  </button>
                )}
              </div>
            ) : !isActive ? (
              <div className="shrink-0 border border-alert/40 bg-alert/5 p-4 clip-notch-sm">
                <p className="flex items-start gap-3 font-hud text-[10px] leading-relaxed tracking-[0.2em] text-alert">
                  <ShieldX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  THIS ACCOUNT IS SUSPENDED OR DISABLED AND CANNOT DOWNLOAD THE DEMO.
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={requestDownload}
                disabled={downloadState === "loading"}
                onMouseEnter={sfxHover}
                className="inline-flex h-14 shrink-0 items-center justify-center gap-3 bg-amber px-8 font-hud text-sm font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_35px_rgba(255,178,30,0.55)] hover:brightness-110 disabled:opacity-70"
              >
                {downloadState === "loading" ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <WindowsLogo />
                )}
                {downloadState === "loading" ? "PREPARING…" : "DOWNLOAD DEMO"}
              </button>
            )}
          </div>

          {/* verified callsign chip */}
          {verified && account.profile && (
            <div className="mt-6 flex flex-wrap items-center gap-3 border border-emerald-400/30 bg-emerald-400/5 px-4 py-3 clip-notch-sm">
              <span className="blink inline-block h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <p className="font-hud text-[10px] tracking-[0.25em] text-emerald-400/90">
                UPLINK READY — CAPTAIN {account.profile.display_name.toUpperCase()} · CALLSIGN @{account.profile.username.toUpperCase()}
              </p>
            </div>
          )}

          {/* honest "not yet available" state — no fake download */}
          {downloadState === "unavailable" && (
            <div className="mt-7 border border-cyan/30 bg-cyan/5 p-5 clip-notch-sm">
              <p className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.18em] text-cyan/90">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                TRANSMISSION PENDING — THE DEMO INSTALLER GOES LIVE WITH THE OPEN BETA. YOUR ACCOUNT IS ALREADY
                REGISTERED FOR IT, CAPTAIN.
              </p>
            </div>
          )}

          {/* error state */}
          {downloadState === "error" && notice && (
            <div className="mt-7 border border-alert/40 bg-alert/5 p-5 clip-notch-sm">
              <p className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.18em] text-alert">
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {notice}
              </p>
            </div>
          )}
        </div>

        {/* steps */}
        <div className="mt-14 grid gap-4 sm:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.n} className="dl-anim hud-frame border border-white/10 bg-panel/70 p-5 clip-notch">
              <p className="font-display text-3xl font-bold text-amber/80 glow-amber">{s.n}</p>
              <p className="mt-2 font-hud text-xs font-semibold tracking-[0.3em] text-white">{s.title}</p>
              <p className="mt-2 text-xs leading-relaxed text-steel">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* requirements — honest minimums only */}
        <h2 className="dl-anim mt-14 font-display text-2xl font-bold tracking-[0.1em] text-white">
          DEMO <span className="text-cyan">REQUIREMENTS</span>
        </h2>
        <div className="dl-anim mt-5 border border-white/10 bg-panel/60 p-6 clip-notch">
          <ul className="grid gap-3 sm:grid-cols-2">
            {REQUIREMENTS.map((row) => (
              <li key={row.k} className="flex items-center gap-3 text-sm">
                <row.icon className="h-4 w-4 shrink-0 text-steel/70" aria-hidden="true" />
                <span className="w-20 shrink-0 font-hud text-[10px] tracking-[0.25em] text-steel/70">{row.k}</span>
                <span className="text-steel">{row.v}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="dl-anim mt-10 text-center font-hud text-[10px] tracking-[0.3em] text-steel/60">
          FREE DEMO · ACCOUNT REQUIRED · WINDOWS 10 / 11 · NEED AN ACCOUNT?{" "}
          <Link href={LOGIN_URL} className="text-cyan transition-colors hover:text-white">
            LOG IN
          </Link>
        </p>
      </main>

      {/* global film effects */}
      <div className="scanlines pointer-events-none fixed inset-0 z-[60] opacity-40" aria-hidden="true" />
    </div>
  );
}
