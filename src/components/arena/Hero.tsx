"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, UserPlus } from "lucide-react";
import ThreeScene from "./ThreeScene";
import { WindowsLogo } from "./icons";
import { DOWNLOAD_URL, SIGNUP_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, sfxClick, sfxHover } from "@/lib/sound";

const TAGLINES = [
  "NEXT-GEN TANK COMBAT",
  "DEMO INCOMING. ENLIST NOW.",
  "10+ TURRETS. ONE CAPTAIN.",
  "NORA IS WAITING, CAPTAIN~",
];

/** Cycling terminal-style typewriter */
function Typewriter() {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<"typing" | "hold" | "deleting">("typing");
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    const full = TAGLINES[idx];
    let t: ReturnType<typeof setTimeout>;
    if (phase === "typing") {
      if (text.length < full.length) {
        t = setTimeout(() => setText(full.slice(0, text.length + 1)), 42);
      } else {
        t = setTimeout(() => setPhase("hold"), 1600);
      }
    } else if (phase === "hold") {
      t = setTimeout(() => setPhase("deleting"), 400);
    } else {
      if (text.length > 0) {
        t = setTimeout(() => setText(full.slice(0, text.length - 1)), 16);
      } else {
        t = setTimeout(() => {
          setIdx((i) => (i + 1) % TAGLINES.length);
          setPhase("typing");
        }, 100);
      }
    }
    return () => clearTimeout(t);
  }, [text, phase, idx]);

  return (
    <p className="min-h-[1.6em] font-hud text-sm tracking-[0.35em] text-cyan md:text-base" aria-live="polite">
      {text}
      <span className="caret ml-1 inline-block h-[1.1em] w-[0.55ch] translate-y-[0.15em] bg-cyan/90" />
    </p>
  );
}

export default function Hero() {
  const rootRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  /* ------------------------- intro animation ------------------------- */
  useEffect(() => {
    initSfx();
    const root = rootRef.current;
    if (!root) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // capture elements ONCE — no selector resolution inside callbacks
    const els = {
      anim: root.querySelectorAll<HTMLElement>("[class*='hero-anim']"),
      kicker: root.querySelectorAll<HTMLElement>(".hero-kicker"),
      letters: root.querySelectorAll<HTMLElement>(".hero-letter"),
      sub: root.querySelectorAll<HTMLElement>(".hero-sub"),
      cta: root.querySelectorAll<HTMLElement>(".hero-cta"),
      hint: root.querySelectorAll<HTMLElement>(".hero-hint"),
      bracket: root.querySelectorAll<HTMLElement>(".hero-bracket"),
    };

    // Preloader covers the screen on mount, so we can safely hide hero content
    if (!reduced) gsap.set(els.anim, { opacity: 0, y: 34 });

    let played = false;
    const play = () => {
      if (played || reduced) return;
      played = true;
      const tl = gsap.timeline({ delay: 0.1 });
      tl.to(els.kicker, { opacity: 1, y: 0, duration: 0.5 })
        .to(els.letters, { opacity: 1, y: 0, scale: 1, duration: 0.7, stagger: 0.045, ease: "back.out(1.6)" }, "-=0.1")
        .to(els.sub, { opacity: 1, y: 0, duration: 0.6 }, "-=0.3")
        .to(els.cta, { opacity: 1, y: 0, duration: 0.55, stagger: 0.12 }, "-=0.25")
        .to(els.hint, { opacity: 1, duration: 0.8 }, "-=0.1")
        .fromTo(els.bracket, { opacity: 0, scale: 1.4 }, { opacity: 1, scale: 1, duration: 0.6, stagger: 0.05 }, "-=0.5");
    };

    // listen for the preloader boot event + a safety timeout fallback
    window.addEventListener("aa:booted", play, { once: true });
    const safety = window.setTimeout(play, 4000);
    if (window.__aaBooted) play();

    /* parallax on scroll */
    const ctx = gsap.context(() => {
      gsap.to(contentRef.current, {
        yPercent: -14,
        opacity: 0.15,
        ease: "none",
        scrollTrigger: {
          trigger: root,
          start: "top top",
          end: "bottom 40%",
          scrub: true,
        },
      });
    }, root);

    return () => {
      window.removeEventListener("aa:booted", play);
      window.clearTimeout(safety);
      ctx.revert();
    };
  }, []);

  return (
    <section
      ref={rootRef}
      id="top"
      className="relative flex min-h-[100svh] items-center justify-center overflow-hidden"
      aria-label="Armored Arena hero"
    >
      {/* 3D backdrop */}
      <ThreeScene />
      {/* vignette + gradients to blend into the page */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(10,11,15,0.55)_75%,rgba(10,11,15,0.95)_100%)]" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-gunmetal" />

      {/* HUD corner brackets */}
      <span className="hero-bracket pointer-events-none absolute left-5 top-24 h-9 w-9 border-l-2 border-t-2 border-cyan/50" />
      <span className="hero-bracket pointer-events-none absolute right-5 top-24 h-9 w-9 border-r-2 border-t-2 border-cyan/50" />
      <span className="hero-bracket pointer-events-none absolute bottom-10 left-5 hidden h-9 w-9 border-b-2 border-l-2 border-cyan/50 md:block" />
      <span className="hero-bracket pointer-events-none absolute bottom-10 right-5 hidden h-9 w-9 border-b-2 border-r-2 border-cyan/50 md:block" />
      <span className="hero-bracket pointer-events-none absolute right-8 top-1/2 hidden -translate-y-1/2 font-hud text-[10px] tracking-[0.3em] text-steel/50 [writing-mode:vertical-rl] lg:block">
        SECTOR 07 // IRONPORT — LIVE FIRE ZONE
      </span>

      {/* content */}
      <div ref={contentRef} className="relative z-10 mx-auto max-w-5xl px-6 pb-24 pt-28 text-center">
        {/* status chip */}
        <div className="hero-anim hero-kicker mx-auto mb-7 inline-flex items-center gap-3 border border-white/10 bg-black/40 px-4 py-2 font-hud text-[11px] tracking-[0.3em] text-steel backdrop-blur-sm clip-notch-sm">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          DEMO BUILD — ENLIST FOR EARLY ACCESS
        </div>

        {/* logo */}
        <h1 className="font-display font-bold leading-[0.9]">
          <span className="block text-[clamp(3rem,11vw,7.5rem)] tracking-[0.06em] text-white">
            {"ARMORED".split("").map((c, i) => (
              <span key={i} className="hero-anim hero-letter inline-block will-change-transform">
                {c}
              </span>
            ))}
          </span>
          <span className="block text-[clamp(3.4rem,12.5vw,8.5rem)] tracking-[0.04em]">
            {"ARENA".split("").map((c, i) => (
              <span
                key={i}
                className="hero-anim hero-letter inline-block bg-gradient-to-b from-amber-soft via-amber to-amber/70 bg-clip-text text-transparent drop-shadow-[0_0_25px_rgba(255,178,30,0.4)] will-change-transform"
              >
                {c}
              </span>
            ))}
          </span>
        </h1>

        {/* typed tagline */}
        <div className="hero-anim hero-sub mt-5">
          <Typewriter />
          <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-steel md:text-base">
            A fast-paced 3D tank combat sandbox running on a custom engine. Command experimental hulls,
            call in air support and let Nora — your tactical AI officer — guide every engagement.
            One Windows installer, no browser needed — built for mid-range PCs.
          </p>
        </div>

        {/* CTAs */}
        <div className="mt-9 flex flex-col items-center justify-center gap-4 sm:flex-row">
          <a
            href={DOWNLOAD_URL}
            onClick={sfxClick}
            onMouseEnter={sfxHover}
            className="hero-anim hero-cta group relative inline-flex h-14 items-center gap-3 bg-amber px-9 font-hud text-sm font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 clip-btn hover:shadow-[0_0_35px_rgba(255,178,30,0.55)] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <WindowsLogo />
            DOWNLOAD FOR WINDOWS
          </a>
          <a
            href={SIGNUP_URL}
            onClick={sfxClick}
            onMouseEnter={sfxHover}
            className="hero-anim hero-cta group inline-flex h-14 items-center gap-3 border border-cyan/60 bg-cyan/5 px-9 font-hud text-sm font-semibold tracking-[0.25em] text-cyan transition-all duration-300 clip-btn hover:bg-cyan/15 hover:shadow-[0_0_35px_rgba(63,227,255,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
          >
            <UserPlus className="h-4.5 w-4.5" aria-hidden="true" />
            CREATE FREE ACCOUNT
          </a>
        </div>

        {/* micro trust row */}
        <p className="hero-anim hero-cta mt-5 font-hud text-[10px] tracking-[0.3em] text-steel/70">
          FREE DEMO · WINDOWS INSTALLER · ACCOUNT REQUIRED
        </p>
      </div>

      {/* scroll hint */}
      <a
        href="#arsenal"
        className="hero-anim hero-hint absolute bottom-7 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1.5 font-hud text-[10px] tracking-[0.4em] text-steel/80 transition-colors hover:text-amber"
        aria-label="Scroll to the arsenal section"
      >
        SCROLL TO DEPLOY
        <ChevronDown className="scroll-hint h-5 w-5 text-amber" />
      </a>
    </section>
  );
}
