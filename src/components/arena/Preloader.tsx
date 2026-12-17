"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";

const BOOT_LINES = [
  "> INITIALIZING WEBGL RENDERER ......... OK",
  "> LOADING ASSET CACHE ................ OK",
  "> CALIBRATING TURRET SYSTEMS ......... OK",
  "> NORA TACTICAL AI ................... ONLINE",
];

declare global {
  interface Window {
    __aaBooted?: boolean;
  }
}

/** Boot-sequence preloader — plays once per page load, then lifts away. */
export default function Preloader() {
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.body.style.overflow = "hidden";

    const finish = () => {
      window.__aaBooted = true;
      window.dispatchEvent(new CustomEvent("aa:booted"));
      document.body.style.overflow = "";
      setGone(true);
    };

    if (reduced) {
      finish();
      return;
    }

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ onComplete: finish });

      // logo punch-in
      tl.fromTo(
        ".pre-logo",
        { opacity: 0, y: 24, letterSpacing: "0.6em" },
        { opacity: 1, y: 0, letterSpacing: "0.12em", duration: 0.7, ease: "power3.out" }
      )
        // boot lines stagger
        .fromTo(
          ".pre-line",
          { opacity: 0, x: -12 },
          { opacity: 1, x: 0, duration: 0.22, stagger: 0.28, ease: "none" },
          "-=0.2"
        )
        // progress bar 0 → 100 (plain object target — .to(target, vars, position))
        .to(
          { p: 0 },
          {
            p: 100,
            duration: 1.5,
            ease: "power2.inOut",
            onUpdate: function () {
              const p = Math.round((this.targets()[0] as { p: number }).p);
              if (barRef.current) barRef.current.style.width = `${p}%`;
              const pct = document.querySelector<HTMLElement>(".pre-pct");
              if (pct) pct.textContent = `${String(p).padStart(3, "0")}%`;
            },
          },
          "<"
        )
        .to(".pre-inner", { opacity: 0, y: -18, duration: 0.35, ease: "power2.in" }, "+=0.1")
        .to(rootRef.current, { yPercent: -100, duration: 0.7, ease: "power4.inOut" }, "-=0.05");
    }, rootRef);

    return () => {
      ctx.revert();
      document.body.style.overflow = "";
    };
  }, []);

  if (gone) return null;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-gunmetal"
      role="status"
      aria-label="Loading Armored Arena"
    >
      {/* HUD corners */}
      <span className="absolute left-5 top-5 h-8 w-8 border-l-2 border-t-2 border-amber/70" />
      <span className="absolute right-5 top-5 h-8 w-8 border-r-2 border-t-2 border-amber/70" />
      <span className="absolute bottom-5 left-5 h-8 w-8 border-b-2 border-l-2 border-amber/70" />
      <span className="absolute bottom-5 right-5 h-8 w-8 border-b-2 border-r-2 border-amber/70" />

      <div className="pre-inner w-[min(92vw,520px)]">
        <div className="text-center">
          <p className="pre-logo font-display text-4xl font-bold tracking-[0.12em] text-white md:text-5xl">
            ARMORED <span className="text-amber glow-amber">ARENA</span>
          </p>
          <p className="mt-2 font-hud text-[10px] tracking-[0.5em] text-cyan/80">BOOT SEQUENCE // v2.4.0</p>
        </div>

        <div className="mt-8 space-y-1.5 font-hud text-[11px] leading-relaxed text-steel md:text-xs">
          {BOOT_LINES.map((l) => (
            <p key={l} className="pre-line">
              {l}
            </p>
          ))}
        </div>

        <div className="mt-7 flex items-center gap-4">
          <div className="h-[3px] flex-1 bg-white/10">
            <div ref={barRef} className="h-full w-0 bg-amber shadow-[0_0_12px_rgba(255,178,30,0.8)]" />
          </div>
          <span className="pre-pct w-12 text-right font-hud text-xs text-amber">000%</span>
        </div>
      </div>

      <p className="absolute bottom-8 font-hud text-[10px] tracking-[0.4em] text-steel/60">
        DEPLOYMENT IMMINENT — STAND BY
      </p>
    </div>
  );
}
