"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { BrandMark, DiscordIcon } from "./icons";
import { HudBanner, HudCheck, HudField } from "./hud-form";
import { SOCIAL_LINKS } from "./Footer";
import Cursor from "./Cursor";
import { ACCOUNT_URL, DOWNLOAD_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, sfxClick, sfxHover } from "@/lib/sound";
import { useAccount } from "@/hooks/use-account";
import { apiPost } from "@/lib/api-client";
import { mapAuthError } from "@/lib/auth/client-errors";
import { sanitizeNextPath } from "@/lib/auth/pure";
import { asset } from "@/lib/asset";
import { isAccountServiceConfigured, isSupabaseConfigured } from "@/lib/supabase/browser";

type Mode = "login" | "enlist";

/** Overlay content shown above the auth card. */
type Overlay =
  | { kind: "granted"; title: string; sub: string }
  | { kind: "check-email"; email: string; devLink?: string }
  | { kind: "session"; displayName: string; username: string }
  | null;

interface ProfileShape {
  username: string;
  display_name: string;
}
interface LoginResponse {
  user: { id: string; email: string; emailVerified: boolean };
  profile: ProfileShape;
}
interface RegisterResponse {
  user: { id: string; email: string };
  profile: ProfileShape;
  verification: { required: boolean; sentTo: string; devVerificationLink?: string };
}

const NORA_LINES = [
  "WELCOME BACK, CAPTAIN~",
  "YOUR TANK IS FUELED AND WAITING.",
  "TURRETS HOT. TACTICS LOADED.",
  "THE ARENA MISSED YOU, CAPTAIN.",
];

const BOOT_LINES = [
  "> UPLINK ..................... STABLE",
  "> HANGAR SYNC ................ OK",
  "> NORA CORE .................. ONLINE",
];

const STRENGTH_LABEL = ["", "WEAK", "STANDARD", "TACTICAL", "ARMORED"];
const STRENGTH_TEXT = ["", "text-alert", "text-amber", "text-cyan", "text-emerald-400"];
const STRENGTH_BAR = ["", "bg-alert", "bg-amber", "bg-cyan", "bg-emerald-400"];

/** Cycling typewriter for Nora's greeting on the art panel. */
function NoraQuote() {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<"typing" | "hold" | "deleting">("typing");
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const full = NORA_LINES[idx];
    let t: ReturnType<typeof setTimeout>;
    if (phase === "typing") {
      if (text.length < full.length) {
        t = setTimeout(() => setText(full.slice(0, text.length + 1)), 38);
      } else {
        t = setTimeout(() => setPhase("hold"), 1800);
      }
    } else if (phase === "hold") {
      t = setTimeout(() => setPhase("deleting"), 420);
    } else {
      if (text.length > 0) {
        t = setTimeout(() => setText(full.slice(0, text.length - 1)), 14);
      } else {
        t = setTimeout(() => {
          setIdx((i) => (i + 1) % NORA_LINES.length);
          setPhase("typing");
        }, 120);
      }
    }
    return () => clearTimeout(t);
  }, [text, phase, idx]);

  return (
    <>
      {text}
      <span className="caret ml-1 inline-block h-[1em] w-[0.55ch] translate-y-[0.1em] bg-amber/90" />
    </>
  );
}

/** The full command-center experience — split art panel + auth card. */
function AuthExperience() {
  const params = useSearchParams();
  const router = useRouter();
  const account = useAccount();
  const rootRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const firstModeRender = useRef(true);

  const [mode, setMode] = useState<Mode>(params.get("mode") === "enlist" ? "enlist" : "login");
  const [fields, setFields] = useState({
    id: "",
    pw: "",
    cs: "",
    email: "",
    pw2: "",
    remember: true,
    terms: false,
    recoverEmail: "",
    resendEmail: "",
  });
  const [showPw, setShowPw] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [recoverHint, setRecoverHint] = useState(false);
  const [recoverBusy, setRecoverBusy] = useState(false);
  const [recoverMsg, setRecoverMsg] = useState<string | null>(null);
  const [resendOpen, setResendOpen] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMsg, setOtpMsg] = useState<string | null>(null);

  const score = (() => {
    const pw = fields.pw;
    if (!pw) return 0;
    let s = 1;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (/\d/.test(pw) && /[A-Za-z]/.test(pw)) s++;
    return Math.min(s, 4);
  })();

  /* boot */
  useEffect(() => {
    initSfx();
    const saved = window.localStorage.getItem("aa-callsign");
    if (saved) setFields((f) => ({ ...f, id: saved }));
  }, []);

  /* an already-authenticated captain gets the session overlay */
  useEffect(() => {
    if (account.loading) return;
    // A desktop-authorization handoff must resume where it left off, not show
    // the generic session overlay.
    const resume = sanitizeNextPath(params.get("next"), "");
    if (resume && account.authenticated && account.emailVerified) {
      router.replace(resume);
      return;
    }
    if (account.authenticated && account.profile && !overlay) {
      setOverlay({
        kind: "session",
        displayName: account.profile.display_name,
        username: account.profile.username,
      });
    }
     
  }, [account.loading, account.authenticated, account.emailVerified, account.profile, params, router, overlay]);

  /* entrance animation */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: 0.05 });
      tl.fromTo(".auth-panel", { opacity: 0, scale: 1.05 }, { opacity: 1, scale: 1, duration: 0.9, ease: "power2.out" })
        .fromTo(".auth-card", { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }, "-=0.4")
        .fromTo(".auth-anim", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, stagger: 0.05 }, "-=0.3");
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* tab switch slide */
  useEffect(() => {
    if (firstModeRender.current) {
      firstModeRender.current = false;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !formRef.current) return;
    gsap.fromTo(
      formRef.current,
      { opacity: 0, x: mode === "login" ? -22 : 22 },
      { opacity: 1, x: 0, duration: 0.35, ease: "power2.out" }
    );
    setErrors({});
    setFormError(null);
    setRecoverHint(false);
    setRecoverMsg(null);
    setResendOpen(false);
    setResendMsg(null);
  }, [mode]);

  const set = (k: keyof typeof fields) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setFields((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (mode === "login") {
      if (fields.id.trim().length < 3) e.id = "MIN 3 CHARS";
      if (fields.pw.length < 1) e.pw = "REQUIRED";
    } else {
      if (!/^[A-Za-z0-9_]{3,16}$/.test(fields.cs.trim())) e.cs = "3–16 · A-Z 0-9 _";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) e.email = "INVALID EMAIL";
      if (fields.pw.length < 8) e.pw = "MIN 8 CHARS";
      else if (!/\d/.test(fields.pw) || !/[A-Za-z]/.test(fields.pw)) e.pw = "LETTERS + NUMBERS";
      if (!fields.pw2 || fields.pw2 !== fields.pw) e.pw2 = "DOES NOT MATCH";
      if (!fields.terms) e.terms = "REQUIRED";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setFormError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await apiPost<LoginResponse>("/api/auth/login", {
          id: fields.id.trim(),
          password: fields.pw,
        });
        if (!res.ok) {
          const mapped = mapAuthError(res.error);
          if (mapped.field) {
            setErrors({ [mapped.field]: mapped.message });
          } else {
            setFormError(mapped.message);
            if (res.error.code === "EMAIL_NOT_VERIFIED") setResendOpen(true);
          }
          return;
        }
        if (fields.remember) {
          window.localStorage.setItem("aa-callsign", fields.id.trim());
        }
        const name = res.data.profile?.display_name ?? fields.id.trim();
        setOverlay({
          kind: "granted",
          title: "ACCESS GRANTED",
          sub: `UPLINK ESTABLISHED FOR ${name.toUpperCase()} — YOUR HANGAR IS IN SYNC.`,
        });
        await account.refresh();
      } else {
        const res = await apiPost<RegisterResponse>("/api/auth/register", {
          username: fields.cs.trim(),
          email: fields.email.trim().toLowerCase(),
          password: fields.pw,
          confirmPassword: fields.pw2,
          termsAccepted: fields.terms,
        });
        if (!res.ok) {
          const mapped = mapAuthError(res.error);
          if (mapped.field) {
            setErrors({ [mapped.field]: mapped.message });
          } else {
            setFormError(mapped.message);
          }
          return;
        }
        window.localStorage.setItem("aa-callsign", fields.cs.trim());
        setOverlay({
          kind: "check-email",
          email: fields.email.trim().toLowerCase(),
          devLink: res.data.verification?.devVerificationLink,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendRecovery() {
    if (recoverBusy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.recoverEmail.trim())) {
      setRecoverMsg(null);
      setErrors((e) => ({ ...e, recoverEmail: "INVALID EMAIL" }));
      return;
    }
    setErrors((e) => ({ ...e, recoverEmail: undefined }));
    setRecoverBusy(true);
    try {
      const res = await apiPost("/api/auth/forgot-password", {
        email: fields.recoverEmail.trim().toLowerCase(),
      });
      setRecoverMsg(
        res.ok
          ? "RECOVERY DISPATCH SENT — CHECK YOUR INBOX FOR THE RESET LINK."
          : "COULD NOT DISPATCH RECOVERY — TRY AGAIN SHORTLY."
      );
    } finally {
      setRecoverBusy(false);
    }
  }

  async function resendVerification(email: string) {
    if (resendBusy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setResendMsg("ENTER A VALID EMAIL TO RESEND.");
      return;
    }
    setResendBusy(true);
    try {
      const res = await apiPost("/api/auth/resend-verification", { email: email.trim().toLowerCase() });
      setResendMsg(
        res.ok ? "CONFIRMATION RE-DISPATCHED — CHECK YOUR INBOX." : "COULD NOT RESEND — TRY AGAIN SHORTLY."
      );
    } finally {
      setResendBusy(false);
    }
  }

  async function verifyCode(email: string) {
    if (otpBusy) return;
    if (!/^\d{6}$/.test(otp.trim())) {
      setOtpMsg("ENTER THE 6-DIGIT CODE FROM YOUR EMAIL.");
      return;
    }
    setOtpBusy(true);
    setOtpMsg(null);
    try {
      const res = await apiPost<LoginResponse>("/api/auth/verify-otp", {
        email: email.trim().toLowerCase(),
        token: otp.trim(),
      });
      if (!res.ok) {
        setOtpMsg(res.error.message);
        return;
      }
      const name = res.data.profile?.display_name ?? "";
      setOverlay({
        kind: "granted",
        title: "ACCESS GRANTED",
        sub: `CALLSIGN ${name.toUpperCase()} ACTIVE — WELCOME TO THE ARENA, CAPTAIN.`,
      });
      await account.refresh();
    } finally {
      setOtpBusy(false);
    }
  }

  async function handleLogout() {
    await account.logout();
    setOverlay(null);
    setFields((f) => ({ ...f, pw: "" }));
  }

  return (
    <div ref={rootRef} className="relative min-h-screen bg-gunmetal">
      <Cursor />
      <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
        {/* ---------- left art panel ---------- */}
        <div className="auth-panel relative hidden overflow-hidden border-r border-white/10 lg:block">
          <Image
            src={asset("/images/nora-promo.webp")}
            alt="Nora — your tactical AI officer, standing by her teal battle tank"
            fill
            priority
            sizes="55vw"
            className="object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-gunmetal/20 via-transparent to-gunmetal" aria-hidden="true" />
          <div className="absolute inset-0 bg-gradient-to-t from-gunmetal via-gunmetal/10 to-gunmetal/40" aria-hidden="true" />
          <div className="absolute inset-0 bg-hex opacity-30" aria-hidden="true" />

          <span className="pointer-events-none absolute left-6 top-6 z-10 h-10 w-10 border-l-2 border-t-2 border-cyan/60" aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-6 right-6 z-10 h-10 w-10 border-b-2 border-r-2 border-cyan/60" aria-hidden="true" />

          <Link
            href="/"
            className="absolute left-8 top-8 z-10 inline-flex items-center gap-3"
            aria-label="Back to base"
          >
            <BrandMark className="h-9 w-9" />
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
          </Link>

          {/* Nora terminal card */}
          <div className="absolute inset-x-8 bottom-8 z-10">
            <div className="clip-notch border border-white/10 bg-black/55 p-5 backdrop-blur-md">
              <div className="space-y-1 font-hud text-[10px] tracking-[0.25em] text-emerald-400/90">
                {BOOT_LINES.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </div>
              <div className="mt-4 h-px w-full bg-white/10" aria-hidden="true" />
              <p className="mt-4 min-h-[2.2em] font-display text-2xl font-bold tracking-[0.06em] text-white" aria-live="polite">
                <NoraQuote />
              </p>
              <p className="mt-2 font-hud text-[10px] tracking-[0.35em] text-amber">
                NORA // TACTICAL AI OFFICER
              </p>
            </div>
          </div>
        </div>

        {/* ---------- right form panel ---------- */}
        <div className="relative flex items-center justify-center px-5 py-14 sm:px-10">
          <div className="pointer-events-none absolute left-1/4 top-0 h-72 w-72 rounded-full bg-amber/5 blur-3xl" aria-hidden="true" />
          <div className="pointer-events-none absolute bottom-0 right-0 h-72 w-72 rounded-full bg-cyan/5 blur-3xl" aria-hidden="true" />

          <div className="auth-card relative w-full max-w-md">
            <Link
              href="/"
              className="auth-anim inline-flex items-center gap-2 font-hud text-[10px] tracking-[0.3em] text-steel transition-colors hover:text-amber"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              BACK TO BASE
            </Link>

            <div className="auth-anim mt-6 flex items-center gap-3 lg:hidden">
              <BrandMark className="h-8 w-8" />
              <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
                ARMORED<span className="text-amber">ARENA</span>
              </span>
            </div>

            <h1 className="auth-anim mt-3 font-display text-4xl font-bold tracking-[0.1em] text-white">
              COMMAND <span className="text-amber glow-amber">CENTER</span>
            </h1>
            <p className="auth-anim mt-2 text-sm text-steel">
              Sync your hangar and progress — or enlist a brand-new callsign.
            </p>

            <div className="auth-anim relative mt-8 border border-white/10 bg-panel/80 p-6 backdrop-blur-sm clip-notch sm:p-8">
              {/* mode tabs */}
              <div className="relative grid grid-cols-2 border border-white/10 bg-black/40 clip-notch-sm" role="tablist" aria-label="Login or enlist">
                <span
                  aria-hidden="true"
                  className={`absolute inset-y-0 left-0 w-1/2 bg-amber transition-transform duration-300 ease-out clip-notch-sm ${
                    mode === "enlist" ? "translate-x-full" : "translate-x-0"
                  }`}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "login"}
                  onClick={() => setMode("login")}
                  className={`relative z-10 h-11 font-hud text-xs font-semibold tracking-[0.3em] transition-colors ${
                    mode === "login" ? "text-gunmetal" : "text-steel hover:text-white"
                  }`}
                >
                  LOG IN
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "enlist"}
                  onClick={() => setMode("enlist")}
                  className={`relative z-10 h-11 font-hud text-xs font-semibold tracking-[0.3em] transition-colors ${
                    mode === "enlist" ? "text-gunmetal" : "text-steel hover:text-white"
                  }`}
                >
                  ENLIST
                </button>
              </div>

              {/* forms */}
              <div ref={formRef} key={mode} className="mt-7">
                {formError && (
                  <div className="mb-5">
                    <HudBanner variant="alert">{formError}</HudBanner>
                  </div>
                )}
                <form onSubmit={submit} noValidate className="space-y-5">
                  {mode === "login" ? (
                    <>
                      <HudField
                        label="CALLSIGN OR EMAIL"
                        icon={User}
                        error={errors.id}
                        type="text"
                        name="username"
                        autoComplete="username"
                        placeholder="e.g. IRONHIDE_77"
                        value={fields.id}
                        onChange={set("id")}
                        disabled={busy}
                      />
                      <HudField
                        label="PASSCODE"
                        icon={Lock}
                        error={errors.pw}
                        type={showPw ? "text" : "password"}
                        name="password"
                        autoComplete="current-password"
                        placeholder="••••••••"
                        value={fields.pw}
                        onChange={set("pw")}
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

                      <div className="flex items-center justify-between gap-3">
                        <HudCheck
                          checked={fields.remember}
                          onChange={() => setFields((f) => ({ ...f, remember: !f.remember }))}
                        >
                          REMEMBER CALLSIGN
                        </HudCheck>
                        <button
                          type="button"
                          onClick={() => setRecoverHint((v) => !v)}
                          className="font-hud text-[10px] tracking-[0.22em] text-cyan/90 transition-colors hover:text-cyan"
                        >
                          FORGOT PASSCODE?
                        </button>
                      </div>
                      {recoverHint && (
                        <div className="space-y-3 border border-cyan/25 bg-cyan/5 px-4 py-4 clip-notch-sm">
                          {recoverMsg ? (
                            <HudBanner variant="success">{recoverMsg}</HudBanner>
                          ) : (
                            <>
                              <p className="font-hud text-[10px] leading-relaxed tracking-[0.2em] text-cyan/90">
                                ENTER YOUR ACCOUNT EMAIL — A RECOVERY LINK WILL BE DISPATCHED.
                              </p>
                              <HudField
                                label="EMAIL"
                                icon={Mail}
                                error={errors.recoverEmail}
                                type="email"
                                name="recover-email"
                                placeholder="captain@armoredarena.game"
                                value={fields.recoverEmail}
                                onChange={set("recoverEmail")}
                                disabled={recoverBusy}
                              />
                              <button
                                type="button"
                                onClick={sendRecovery}
                                disabled={recoverBusy}
                                onMouseEnter={sfxHover}
                                className="inline-flex h-10 w-full items-center justify-center gap-2 border border-cyan/50 bg-cyan/10 font-hud text-[11px] font-semibold tracking-[0.25em] text-cyan transition-all duration-300 clip-btn hover:bg-cyan/20 disabled:opacity-70"
                              >
                                {recoverBusy ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    DISPATCHING
                                  </>
                                ) : (
                                  "SEND RECOVERY LINK"
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={busy}
                        onMouseEnter={sfxHover}
                        className="group relative inline-flex h-13 w-full items-center justify-center gap-3 bg-amber py-4 font-hud text-sm font-semibold tracking-[0.3em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_30px_rgba(255,178,30,0.5)] hover:brightness-110 disabled:cursor-wait disabled:opacity-80"
                      >
                        {busy ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ESTABLISHING UPLINK
                          </>
                        ) : (
                          "ESTABLISH UPLINK"
                        )}
                      </button>
                    </>
                  ) : (
                    <>
                      <HudField
                        label="CALLSIGN"
                        icon={User}
                        error={errors.cs}
                        type="text"
                        name="username"
                        autoComplete="username"
                        placeholder="e.g. IRONHIDE_77"
                        value={fields.cs}
                        onChange={set("cs")}
                        disabled={busy}
                      />
                      <HudField
                        label="EMAIL"
                        icon={Mail}
                        error={errors.email}
                        type="email"
                        name="email"
                        autoComplete="email"
                        placeholder="captain@armoredarena.game"
                        value={fields.email}
                        onChange={set("email")}
                        disabled={busy}
                      />
                      <div>
                        <HudField
                          label="PASSCODE"
                          icon={Lock}
                          error={errors.pw}
                          type={showPw ? "text" : "password"}
                          name="new-password"
                          autoComplete="new-password"
                          placeholder="MIN 8 CHARS · LETTERS + NUMBERS"
                          value={fields.pw}
                          onChange={set("pw")}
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
                        {fields.pw.length > 0 && (
                          <div className="mt-2 flex items-center gap-3" aria-live="polite">
                            <div className="flex flex-1 gap-1.5" aria-hidden="true">
                              {[1, 2, 3, 4].map((seg) => (
                                <span
                                  key={seg}
                                  className={`h-1 flex-1 transition-colors duration-300 ${
                                    score >= seg ? STRENGTH_BAR[score] : "bg-white/10"
                                  }`}
                                />
                              ))}
                            </div>
                            <span className={`font-hud text-[9px] tracking-[0.3em] ${STRENGTH_TEXT[score]}`}>
                              {STRENGTH_LABEL[score]}
                            </span>
                          </div>
                        )}
                      </div>
                      <HudField
                        label="CONFIRM PASSCODE"
                        icon={ShieldCheck}
                        error={errors.pw2}
                        type={showPw ? "text" : "password"}
                        name="confirm-password"
                        autoComplete="new-password"
                        placeholder="REPEAT YOUR PASSCODE"
                        value={fields.pw2}
                        onChange={set("pw2")}
                        disabled={busy}
                      />

                      <div>
                        <HudCheck
                          checked={fields.terms}
                          onChange={() => setFields((f) => ({ ...f, terms: !f.terms }))}
                          error={Boolean(errors.terms)}
                        >
                          I ACCEPT THE RULES OF ENGAGEMENT
                        </HudCheck>
                        {errors.terms && (
                          <p className="mt-1.5 font-hud text-[9px] tracking-[0.25em] text-alert">
                            YOU MUST ACCEPT BEFORE DEPLOYING
                          </p>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={busy}
                        onMouseEnter={sfxHover}
                        className="group relative inline-flex w-full items-center justify-center gap-3 bg-amber py-4 font-hud text-sm font-semibold tracking-[0.3em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_30px_rgba(255,178,30,0.5)] hover:brightness-110 disabled:cursor-wait disabled:opacity-80"
                      >
                        {busy ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            REGISTERING CALLSIGN
                          </>
                        ) : (
                          "ENLIST NOW — IT'S FREE"
                        )}
                      </button>
                    </>
                  )}
                </form>
              </div>

              {/* divider + discord (community link) */}
              <div className="mt-7">
                <div className="flex items-center gap-4" aria-hidden="true">
                  <span className="h-px flex-1 bg-white/10" />
                  <span className="font-hud text-[9px] tracking-[0.35em] text-steel/70">JOIN THE FLEET</span>
                  <span className="h-px flex-1 bg-white/10" />
                </div>
                <a
                  href={SOCIAL_LINKS.discord}
                  target="_blank"
                  rel="noopener noreferrer"
                  onMouseEnter={sfxHover}
                  onClick={sfxClick}
                  className="mt-4 flex h-12 w-full items-center justify-center gap-3 border border-white/15 bg-white/5 font-hud text-xs font-semibold tracking-[0.25em] text-white transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan hover:shadow-[0_0_24px_rgba(63,227,255,0.25)]"
                >
                  <DiscordIcon className="h-5 w-5" aria-hidden="true" />
                  JOIN THE DISCORD
                </a>
              </div>

              {/* success / state overlay */}
              {overlay && (
                <div
                  role="status"
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-gunmetal/95 px-8 py-8 text-center backdrop-blur-md"
                >
                  <span className="relative flex h-3 w-3 shrink-0" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                    <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400" />
                  </span>

                  {overlay.kind === "granted" && (
                    <>
                      <h2
                        className="glitch font-display text-4xl font-bold tracking-[0.12em] text-amber glow-amber"
                        data-text={overlay.title}
                      >
                        {overlay.title}
                      </h2>
                      <p className="max-w-xs font-hud text-[11px] leading-relaxed tracking-[0.18em] text-steel">
                        {overlay.sub}
                      </p>
                      <p className="font-hud text-xs tracking-[0.3em] text-cyan">
                        “WELCOME BACK, CAPTAIN~” — NORA
                      </p>
                      <div className="mt-2 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
                        <Link
                          href={DOWNLOAD_URL}
                          onClick={sfxClick}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-12 items-center justify-center gap-2 bg-amber px-6 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_28px_rgba(255,178,30,0.5)]"
                        >
                          GO TO DOWNLOAD
                        </Link>
                        <Link
                          href={ACCOUNT_URL}
                          onClick={sfxClick}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-12 items-center justify-center border border-white/20 bg-white/5 px-6 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan"
                        >
                          ACCOUNT CONSOLE
                        </Link>
                      </div>
                    </>
                  )}

                  {overlay.kind === "session" && (
                    <>
                      <h2
                        className="glitch font-display text-4xl font-bold tracking-[0.12em] text-amber glow-amber"
                        data-text="UPLINK ACTIVE"
                      >
                        UPLINK ACTIVE
                      </h2>
                      <p className="max-w-xs font-hud text-[11px] leading-relaxed tracking-[0.18em] text-steel">
                        LOGGED IN AS {overlay.displayName.toUpperCase()} — CALLSIGN @{overlay.username.toUpperCase()}.
                      </p>
                      <p className="font-hud text-xs tracking-[0.3em] text-cyan">
                        “GOOD TO SEE YOU AGAIN, CAPTAIN~” — NORA
                      </p>
                      <div className="mt-2 flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
                        <Link
                          href={DOWNLOAD_URL}
                          onClick={sfxClick}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-12 items-center justify-center gap-2 bg-amber px-6 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_28px_rgba(255,178,30,0.5)]"
                        >
                          GO TO DOWNLOAD
                        </Link>
                        <Link
                          href={ACCOUNT_URL}
                          onClick={sfxClick}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-12 items-center justify-center border border-cyan/50 bg-cyan/5 px-6 font-hud text-xs font-semibold tracking-[0.25em] text-cyan transition-all duration-300 clip-btn hover:border-cyan hover:shadow-[0_0_24px_rgba(63,227,255,0.25)]"
                        >
                          ACCOUNT CONSOLE
                        </Link>
                        <button
                          type="button"
                          onClick={handleLogout}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-12 items-center justify-center border border-white/20 bg-white/5 px-6 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-alert/60 hover:text-alert"
                        >
                          LOG OUT
                        </button>
                      </div>
                    </>
                  )}

                  {overlay.kind === "check-email" && (
                    <>
                      <h2
                        className="glitch font-display text-3xl font-bold tracking-[0.12em] text-amber glow-amber"
                        data-text="ENLISTMENT RECEIVED"
                      >
                        ENLISTMENT RECEIVED
                      </h2>
                      <p className="max-w-xs font-hud text-[11px] leading-relaxed tracking-[0.18em] text-steel">
                        ONE MORE TRANSMISSION, CAPTAIN — CONFIRM YOUR EMAIL TO ACTIVATE THE UPLINK.
                        DISPATCH SENT TO {overlay.email.toUpperCase()}.
                      </p>

                      {overlay.devLink && (
                        <a
                          href={overlay.devLink}
                          className="block w-full break-all border border-cyan/30 bg-cyan/5 px-3 py-2 text-left text-[10px] tracking-wider text-cyan/80"
                        >
                          [DEV] VERIFICATION LINK: {overlay.devLink}
                        </a>
                      )}

                      <div className="mt-1 w-full space-y-3">
                        <HudField
                          label="VERIFICATION CODE"
                          icon={ShieldCheck}
                          error={otpMsg && !/^\d{6}$/.test(otp.trim()) ? otpMsg : undefined}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          name="otp"
                          placeholder="6-DIGIT CODE"
                          value={otp}
                          onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          disabled={otpBusy}
                        />
                        {otpMsg && /^\d{6}$/.test(otp.trim()) && <HudBanner variant="alert">{otpMsg}</HudBanner>}
                        <button
                          type="button"
                          onClick={() => verifyCode(overlay.email)}
                          disabled={otpBusy}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 bg-amber font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_24px_rgba(255,178,30,0.5)] disabled:opacity-80"
                        >
                          {otpBusy ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              VERIFYING
                            </>
                          ) : (
                            "ACTIVATE UPLINK"
                          )}
                        </button>
                        {resendMsg && <HudBanner variant="info">{resendMsg}</HudBanner>}
                        <button
                          type="button"
                          onClick={() => resendVerification(overlay.email)}
                          disabled={resendBusy}
                          onMouseEnter={sfxHover}
                          className="inline-flex h-10 w-full items-center justify-center border border-white/15 bg-white/5 font-hud text-[10px] font-semibold tracking-[0.25em] text-steel transition-all duration-300 clip-btn hover:border-cyan/60 hover:text-cyan"
                        >
                          {resendBusy ? "RE-DISPATCHING…" : "RESEND CONFIRMATION EMAIL"}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setOverlay(null)}
                        className="mt-1 font-hud text-[10px] tracking-[0.3em] text-steel/70 transition-colors hover:text-amber"
                      >
                        BACK TO LOG IN
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <p className="auth-anim mt-6 text-center font-hud text-[9px] tracking-[0.3em] text-steel/60">
              {/*
                Truthful status only: this line used to read "LIVE" even on a
                build with no auth backend, which is a claim the page cannot
                support. It reports what is actually configured at build time —
                no fake network probe is issued just to look online.
              */}
              UPLINK STATUS:{" "}
              {isSupabaseConfigured && isAccountServiceConfigured ? "SYSTEM CONFIGURED" : "SETUP REQUIRED"} — ONE
              ACCOUNT · ONE IDENTITY · TWO PLATFORMS
            </p>
          </div>
        </div>
      </div>

      {/* global film effects */}
      <div className="scanlines pointer-events-none fixed inset-0 z-[60] opacity-40" aria-hidden="true" />
    </div>
  );
}

/** Login page wraps the experience in Suspense (search-param driven mode). */
export default function LoginExperience() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gunmetal" />}>
      <AuthExperience />
    </Suspense>
  );
}
