"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Radio, ScanSearch, ShieldAlert, Quote } from "lucide-react";
import { gsap } from "@/lib/gsap";
import { useReveal } from "@/lib/useReveal";
import { asset } from "@/lib/asset";

const SKILLS = [
  { icon: ScanSearch, label: "THREAT SCAN" },
  { icon: ShieldAlert, label: "FLANK ALERTS" },
  { icon: Radio, label: "SQUAD COMMS" },
];

/** Nora — the game's anime AI officer. Mascot poster built from the key art. */
export default function NoraSection() {
  const rootRef = useRef<HTMLElement>(null);
  const imgRef = useRef<HTMLDivElement>(null);
  useReveal(rootRef);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.to(imgRef.current, {
        yPercent: 10,
        ease: "none",
        scrollTrigger: {
          trigger: rootRef.current,
          start: "top bottom",
          end: "bottom top",
          scrub: true,
        },
      });
      // voice waveform bars
      rootRef.current?.querySelectorAll<HTMLElement>("[data-wave]").forEach((bar, i) => {
        gsap.to(bar, {
          scaleY: () => 0.3 + ((i * 7) % 10) / 10,
          repeat: -1,
          yoyo: true,
          duration: 0.45 + (i % 5) * 0.08,
          ease: "sine.inOut",
        });
      });
    });
    return () => ctx.revert();
  }, []);

  return (
    <section id="nora" ref={rootRef} className="relative scroll-mt-20 py-10 md:py-14" aria-label="Nora, tactical AI officer">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div
          data-reveal
          className="hud-frame hud-frame-cyan relative overflow-hidden border border-white/10 bg-panel clip-notch"
        >
          {/* key art backdrop */}
          <div ref={imgRef} className="absolute inset-0 scale-[1.12] will-change-transform">
            <Image
              src={asset("/images/nora-promo.webp")}
              alt="Nora, the Armored Arena tactical AI officer, sitting in front of her teal battle tank at Ironport docks"
              fill
              priority={false}
              sizes="(max-width: 768px) 100vw, 1600px"
              className="object-cover object-[68%_center] md:object-[75%_center]"
            />
          </div>
          {/* readability gradients */}
          <div className="absolute inset-0 bg-gradient-to-r from-gunmetal via-gunmetal/80 to-transparent md:from-gunmetal/90" />
          <div className="absolute inset-0 bg-gradient-to-t from-gunmetal via-transparent to-gunmetal/40" />
          <div className="scanlines absolute inset-0 opacity-40" aria-hidden="true" />

          {/* content */}
          <div className="relative z-10 flex max-w-xl flex-col justify-center px-6 py-14 md:min-h-[520px] md:px-12 md:py-16">
            <p className="font-hud text-xs font-semibold tracking-[0.45em] text-cyan glow-cyan">
              AI OFFICER // NORA
            </p>

            <blockquote className="mt-5">
              <Quote className="mb-2 h-6 w-6 text-amber/80" aria-hidden="true" />
              <p className="font-display text-3xl font-bold leading-tight tracking-[0.04em] text-white md:text-5xl">
                “Welcome back,
                <br />
                <span className="text-amber glow-amber">Captain~!”</span>
              </p>
            </blockquote>

            <p className="mt-5 text-sm leading-relaxed text-steel md:text-base">
              Nora rides shotgun in every battle — an anime-style tactical AI who scans threats,
              warns you about flanking armor, tracks your loot ladder and talks back.
              She remembers your favorite turret. She also never lets you forget a defeat.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              {SKILLS.map((s) => (
                <span
                  key={s.label}
                  className="inline-flex items-center gap-2 border border-cyan/30 bg-cyan/5 px-3.5 py-2 font-hud text-[10px] tracking-[0.25em] text-cyan"
                >
                  <s.icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {s.label}
                </span>
              ))}
            </div>

            {/* voice-active waveform */}
            <div className="mt-8 flex items-center gap-3">
              <span className="flex h-6 items-end gap-[3px]" aria-hidden="true">
                {Array.from({ length: 14 }).map((_, i) => (
                  <span
                    key={i}
                    data-wave
                    className="w-[3px] origin-bottom bg-amber/90"
                    style={{ height: "100%", transform: "scaleY(0.4)" }}
                  />
                ))}
              </span>
              <span className="font-hud text-[10px] tracking-[0.3em] text-steel/80">
                VOICE LINK ACTIVE — CH.7
              </span>
            </div>
          </div>

          {/* name plate */}
          <div className="absolute bottom-0 right-0 z-10 hidden items-center gap-3 border-t border-l border-amber/40 bg-gunmetal/80 px-5 py-3 backdrop-blur-sm md:flex">
            <span className="h-2 w-2 rounded-full bg-emerald-400 blink" aria-hidden="true" />
            <span className="font-hud text-xs tracking-[0.35em] text-white">
              NORA <span className="text-steel/60">{"// UNIT-07"}</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
