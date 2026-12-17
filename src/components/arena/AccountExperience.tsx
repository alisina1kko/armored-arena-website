"use client";

/**
 * ARMORED ARENA — Account Console.
 * Displays the central account identity and lets the captain edit the fields
 * they are permitted to change (display name, callsign via controlled RPC,
 * passcode). Visual language matches the Download bay / Command Center.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  ChevronLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { BrandMark } from "./icons";
import { HudBanner, HudField } from "./hud-form";
import Cursor from "./Cursor";
import { DOWNLOAD_URL, LOGIN_URL, SIGNUP_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, sfxClick, sfxHover } from "@/lib/sound";
import { useAccount } from "@/hooks/use-account";
import { apiPost, apiRequest } from "@/lib/api-client";

function hudDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString().slice(0, 10).replace(/-/g, ".");
}

function IdentityRow({
  label,
  value,
  mono = false,
  locked = false,
  accent,
}: {
  label: string;
  value: string;
  mono?: boolean;
  locked?: boolean;
  accent?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/5 py-3 last:border-0">
      <span className="flex items-center gap-2 font-hud text-[10px] tracking-[0.3em] text-steel/70">
        {label}
        {locked && <Lock className="h-3 w-3 text-steel/50" aria-hidden="true" />}
      </span>
      <span
        className={`${mono ? "font-mono text-xs" : "font-display text-lg font-bold tracking-[0.06em]"} ${
          accent ?? "text-white"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

export default function AccountExperience() {
  const account = useAccount();
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);

  const [displayName, setDisplayName] = useState("");
  const [displayMsg, setDisplayMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [displayBusy, setDisplayBusy] = useState(false);

  const [newUsername, setNewUsername] = useState("");
  const [usernameErr, setUsernameErr] = useState<string | undefined>(undefined);
  const [usernameMsg, setUsernameMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [usernameBusy, setUsernameBusy] = useState(false);

  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [pwErr, setPwErr] = useState<string | undefined>(undefined);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);

  /* sync local form state with the authoritative profile */
  useEffect(() => {
    if (account.profile && !displayName) setDisplayName(account.profile.display_name);
     
  }, [account.profile]);

  /* entrance animation */
  useEffect(() => {
    initSfx();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: 0.05 });
      tl.fromTo(".acc-anim", { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out", stagger: 0.07 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  const profile = account.profile;

  async function saveDisplayName() {
    if (displayBusy || !profile) return;
    setDisplayMsg(null);
    if (displayName.trim() === profile.display_name) {
      setDisplayMsg({ ok: true, text: "IDENTITY ALREADY SYNCED." });
      return;
    }
    setDisplayBusy(true);
    try {
      const res = await apiRequest<{ profile: unknown }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ displayName: displayName.trim() }),
      });
      if (!res.ok) {
        setDisplayMsg({ ok: false, text: res.error.message });
        return;
      }
      await account.refresh();
      setDisplayMsg({ ok: true, text: "PUBLIC IDENTITY UPDATED — THE ARENA WILL SEE IT INSTANTLY." });
    } finally {
      setDisplayBusy(false);
    }
  }

  async function changeUsername() {
    if (usernameBusy || !profile) return;
    setUsernameErr(undefined);
    setUsernameMsg(null);
    if (!/^[A-Za-z0-9_]{3,16}$/.test(newUsername.trim())) {
      setUsernameErr("3–16 · A-Z 0-9 _");
      return;
    }
    setUsernameBusy(true);
    try {
      const res = await apiPost<{ username: string }>("/api/profile/username", {
        username: newUsername.trim(),
      });
      if (!res.ok) {
        setUsernameErr(res.error.code === "USERNAME_TAKEN" ? "CALLSIGN TAKEN" : res.error.message);
        return;
      }
      await account.refresh();
      setNewUsername("");
      setUsernameMsg({ ok: true, text: `CALLSIGN UPDATED — WELCOME, ${res.data.username.toUpperCase()}.` });
    } finally {
      setUsernameBusy(false);
    }
  }

  async function changePassword() {
    if (pwBusy) return;
    setPwErr(undefined);
    setPwMsg(null);
    if (pw.length < 8 || !/\d/.test(pw) || !/[A-Za-z]/.test(pw)) {
      setPwErr("MIN 8 · LETTERS + NUMBERS");
      return;
    }
    if (pw !== pw2) {
      setPwErr(undefined);
      setPwMsg({ ok: false, text: "CONFIRM PASSCODE DOES NOT MATCH." });
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiPost("/api/auth/update-password", {
        password: pw,
        confirmPassword: pw2,
      });
      if (!res.ok) {
        setPwMsg({ ok: false, text: res.error.message });
        return;
      }
      setPw("");
      setPw2("");
      setPwMsg({ ok: true, text: "PASSCODE UPDATED — USE IT ON THE WEBSITE AND IN THE GAME." });
    } finally {
      setPwBusy(false);
    }
  }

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

  async function handleLogout() {
    await account.logout();
    router.push(LOGIN_URL);
  }

  const statusChip = profile
    ? profile.account_status === "active"
      ? { label: account.emailVerified ? "ACTIVE · VERIFIED" : "ACTIVE · UNVERIFIED", cls: "text-emerald-400 border-emerald-400/50 bg-emerald-400/10" }
      : profile.account_status === "suspended"
        ? { label: "SUSPENDED", cls: "text-alert border-alert/50 bg-alert/10" }
        : { label: "BANNED", cls: "text-alert border-alert/50 bg-alert/10" }
    : null;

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

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-14 md:px-8 md:py-20">
        <p className="acc-anim font-hud text-xs tracking-[0.4em] text-cyan">{"// COMMAND CONSOLE"}</p>
        <h1 className="acc-anim mt-3 font-display text-5xl font-bold tracking-[0.08em] text-white md:text-6xl">
          ACCOUNT <span className="text-amber glow-amber">TERMINAL</span>
        </h1>
        <p className="acc-anim mt-4 max-w-xl text-sm leading-relaxed text-steel md:text-base">
          One account for the website and the game. Your callsign is the permanent identifier;
          your display name is what the Arena sees.
        </p>

        {/* loading */}
        {account.loading && (
          <div className="mt-10 border border-white/10 bg-panel/70 p-8 clip-notch">
            <p className="flex items-center gap-3 font-hud text-[11px] tracking-[0.3em] text-steel">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              SYNCING UPLINK…
            </p>
          </div>
        )}

        {/* not logged in */}
        {!account.loading && !account.authenticated && (
          <div className="mt-10 border border-white/10 bg-panel/70 p-8 clip-notch">
            {account.backendConfigured ? (
              <>
                <HudBanner variant="info">NO ACTIVE UPLINK — LOG IN TO OPEN YOUR ACCOUNT TERMINAL.</HudBanner>
                <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                  <Link
                    href={LOGIN_URL}
                    onClick={sfxClick}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-12 flex-1 items-center justify-center bg-amber font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)]"
                  >
                    LOG IN
                  </Link>
                  <Link
                    href={SIGNUP_URL}
                    onClick={sfxClick}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-12 flex-1 items-center justify-center border border-white/15 bg-white/5 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan"
                  >
                    ENLIST
                  </Link>
                </div>
              </>
            ) : (
              <HudBanner variant="alert">
                AUTH BACKEND OFFLINE — SUPABASE ENV NOT CONFIGURED. SEE docs/AUTH_SETUP.md.
              </HudBanner>
            )}
          </div>
        )}

        {/* console */}
        {!account.loading && account.authenticated && profile && (
          <div className="mt-10 space-y-6">
            {/* unverified banner */}
            {!account.emailVerified && (
              <div className="acc-anim border border-cyan/30 bg-cyan/5 p-5 clip-notch-sm">
                <p className="flex items-start gap-3 font-hud text-[11px] leading-relaxed tracking-[0.18em] text-cyan/90">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  EMAIL NOT VERIFIED — CONFIRM {account.email?.toUpperCase()} TO UNLOCK GAME ACCESS.
                </p>
                {resendMsg && (
                  <div className="mt-3">
                    <HudBanner variant="info">{resendMsg}</HudBanner>
                  </div>
                )}
                <button
                  type="button"
                  onClick={resendVerification}
                  disabled={resendBusy}
                  onMouseEnter={sfxHover}
                  className="mt-4 inline-flex h-10 items-center justify-center border border-cyan/50 bg-cyan/10 px-5 font-hud text-[10px] font-semibold tracking-[0.25em] text-cyan transition-all duration-300 clip-btn hover:bg-cyan/20 disabled:opacity-70"
                >
                  {resendBusy ? "RE-DISPATCHING…" : "RESEND CONFIRMATION EMAIL"}
                </button>
              </div>
            )}

            {/* suspended banner */}
            {profile.account_status !== "active" && (
              <HudBanner variant="alert">
                {profile.account_status === "banned"
                  ? "ACCOUNT PERMANENTLY BANNED — CONTACT COMMAND."
                  : "ACCOUNT SUSPENDED — CONTACT COMMAND."}
              </HudBanner>
            )}

            <div className="grid gap-6 md:grid-cols-2">
              {/* identity card */}
              <div className="acc-anim hud-frame border border-white/10 bg-panel/70 p-6 clip-notch md:col-span-2">
                <p className="font-hud text-[10px] tracking-[0.35em] text-amber">IDENTITY // CENTRAL ACCOUNT</p>
                <div className="mt-4">
                  <IdentityRow label="CALLSIGN (USERNAME)" value={`@${profile.username}`} locked accent="text-amber" />
                  <IdentityRow label="DISPLAY NAME" value={profile.display_name} accent="text-white" />
                  <IdentityRow label="EMAIL" value={account.email ?? "—"} mono accent="text-steel" />
                  <IdentityRow label="STATUS" value={statusChip?.label ?? "—"} />
                  <IdentityRow label="MEMBER SINCE" value={hudDate(profile.created_at)} mono accent="text-steel" />
                  <IdentityRow label="LAST UPLINK" value={hudDate(profile.last_login_at)} mono accent="text-steel" />
                  <IdentityRow label="USER ID" value={profile.id} mono accent="text-steel/70" />
                </div>
                <p className="mt-4 font-hud text-[9px] leading-relaxed tracking-[0.2em] text-steel/60">
                  THE USER ID IS IMMUTABLE — ALL PROGRESS AND STATS ARE BOUND TO IT. THE CALLSIGN
                  LOGS YOU IN ON BOTH PLATFORMS; THE DISPLAY NAME IS PURELY COSMETIC.
                </p>
              </div>

              {/* display name */}
              <div className="acc-anim border border-white/10 bg-panel/70 p-6 clip-notch">
                <p className="font-hud text-[10px] tracking-[0.35em] text-cyan">PUBLIC IDENTITY</p>
                <p className="mt-2 text-xs leading-relaxed text-steel">
                  Change how the Arena sees you. Your callsign and account stay untouched.
                </p>
                <div className="mt-5 space-y-4">
                  <HudField
                    label="DISPLAY NAME"
                    icon={User}
                    type="text"
                    name="display-name"
                    maxLength={24}
                    placeholder="e.g. THE PHANTOM"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    disabled={displayBusy}
                  />
                  {displayMsg && <HudBanner variant={displayMsg.ok ? "success" : "alert"}>{displayMsg.text}</HudBanner>}
                  <button
                    type="button"
                    onClick={saveDisplayName}
                    disabled={displayBusy}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 bg-amber font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)] disabled:opacity-80"
                  >
                    {displayBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        SAVING
                      </>
                    ) : (
                      "SAVE DISPLAY NAME"
                    )}
                  </button>
                </div>
              </div>

              {/* callsign */}
              <div className="acc-anim border border-white/10 bg-panel/70 p-6 clip-notch">
                <p className="font-hud text-[10px] tracking-[0.35em] text-cyan">CALLSIGN CONTROL</p>
                <p className="mt-2 text-xs leading-relaxed text-steel">
                  Your callsign is the permanent login on both platforms. Changes are limited and
                  reserved names are blocked.
                </p>
                <div className="mt-5 space-y-4">
                  <HudField
                    label="NEW CALLSIGN"
                    icon={ShieldCheck}
                    error={usernameErr}
                    type="text"
                    name="new-username"
                    maxLength={16}
                    placeholder="e.g. IRONHIDE_77"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    disabled={usernameBusy}
                  />
                  {usernameMsg && <HudBanner variant={usernameMsg.ok ? "success" : "alert"}>{usernameMsg.text}</HudBanner>}
                  <button
                    type="button"
                    onClick={changeUsername}
                    disabled={usernameBusy || !newUsername}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 border border-white/15 bg-white/5 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-amber/60 hover:text-amber disabled:opacity-60"
                  >
                    {usernameBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        CHANGING
                      </>
                    ) : (
                      "CHANGE CALLSIGN"
                    )}
                  </button>
                </div>
              </div>

              {/* passcode */}
              <div className="acc-anim border border-white/10 bg-panel/70 p-6 clip-notch md:col-span-2">
                <p className="font-hud text-[10px] tracking-[0.35em] text-cyan">SECURITY // PASSCODE</p>
                <p className="mt-2 text-xs leading-relaxed text-steel">
                  Stored only inside the central authentication provider — never on this site&apos;s
                  servers, never in the game client.
                </p>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <HudField
                    label="NEW PASSCODE"
                    icon={Lock}
                    error={pwErr}
                    type={showPw ? "text" : "password"}
                    name="new-passcode"
                    autoComplete="new-password"
                    placeholder="MIN 8 CHARS · LETTERS + NUMBERS"
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                    disabled={pwBusy}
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
                    name="confirm-passcode"
                    autoComplete="new-password"
                    placeholder="REPEAT YOUR PASSCODE"
                    value={pw2}
                    onChange={(e) => setPw2(e.target.value)}
                    disabled={pwBusy}
                  />
                </div>
                {pwMsg && (
                  <div className="mt-4">
                    <HudBanner variant={pwMsg.ok ? "success" : "alert"}>{pwMsg.text}</HudBanner>
                  </div>
                )}
                <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={changePassword}
                    disabled={pwBusy || !pw}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 border border-white/15 bg-white/5 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-amber/60 hover:text-amber disabled:opacity-60"
                  >
                    {pwBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        UPDATING
                      </>
                    ) : (
                      "UPDATE PASSCODE"
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    onMouseEnter={sfxHover}
                    className="inline-flex h-11 flex-1 items-center justify-center border border-alert/40 bg-alert/5 font-hud text-xs font-semibold tracking-[0.25em] text-alert transition-all duration-300 clip-btn hover:bg-alert/10"
                  >
                    LOG OUT
                  </button>
                </div>
              </div>
            </div>

            <p className="acc-anim text-center font-hud text-[10px] tracking-[0.3em] text-steel/60">
              SAME ACCOUNT ON THE WEBSITE AND IN ARMORED ARENA.EXE — ONE IDENTITY, TWO PLATFORMS.
            </p>
          </div>
        )}

        {/* CTA when logged in */}
        {!account.loading && account.authenticated && (
          <div className="mt-8 text-center">
            <Link
              href={DOWNLOAD_URL}
              onClick={sfxClick}
              onMouseEnter={sfxHover}
              className="inline-flex h-12 items-center justify-center bg-amber px-8 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)]"
            >
              GO TO DOWNLOAD BAY
            </Link>
          </div>
        )}
      </main>

      {/* global film effects */}
      <div className="scanlines pointer-events-none fixed inset-0 z-[60] opacity-40" aria-hidden="true" />
    </div>
  );
}
