"use client";

import { useEffect, useRef } from "react";
import { Lock, Zap, Shield, Flame, BatteryCharging } from "lucide-react";
import SectionHeading from "./SectionHeading";
import { TankBlueprint } from "./icons";
import { TANKS, TURRETS, type TankSpec } from "@/lib/data";
import { useReveal } from "@/lib/useReveal";
import { gsap } from "@/lib/gsap";

const STAT_ICONS = { speed: Zap, armor: Shield, firepower: Flame, energy: BatteryCharging } as const;
const STAT_LABELS = { speed: "SPD", armor: "ARM", firepower: "FPW", energy: "NRG" } as const;

function TankCard({ tank, index }: { tank: TankSpec; index: number }) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return; // bars keep their inline width in reduced-motion mode
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cardRef.current?.querySelectorAll<HTMLElement>("[data-bar]") ?? [],
        { width: "0%" },
        {
          width: (i, el: HTMLElement) => `${el.dataset.pct}%`,
          duration: 1.1,
          ease: "power3.out",
          stagger: 0.1,
          scrollTrigger: { trigger: cardRef.current, start: "top 85%", once: true },
        }
      );
    }, cardRef);
    return () => ctx.revert();
  }, []);

  const accentText = tank.accent === "amber" ? "text-amber" : "text-cyan";
  const accentBar =
    tank.accent === "amber"
      ? "bg-gradient-to-r from-amber/60 to-amber shadow-[0_0_8px_rgba(255,178,30,0.5)]"
      : "bg-gradient-to-r from-cyan/60 to-cyan shadow-[0_0_8px_rgba(63,227,255,0.5)]";

  return (
    <article
      ref={cardRef}
      data-reveal
      data-delay={index * 0.08}
      className="group relative border border-white/8 bg-panel/70 p-5 backdrop-blur-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-white/20 clip-notch"
    >
      <div className="flex min-h-[46px] flex-wrap items-center justify-between gap-2">
        <h3 className={`font-display text-2xl font-bold tracking-[0.1em] ${accentText}`}>{tank.name}</h3>
        <span className="border border-white/10 bg-black/40 px-2.5 py-1 font-hud text-[10px] tracking-[0.25em] text-steel">
          {tank.role}
        </span>
      </div>

      <div data-bp className="mt-3 bg-blueprint border border-white/5 p-2">
        <TankBlueprint tank={tank} className="h-auto w-full" />
      </div>

      <p className="mt-3 min-h-[3em] text-[13px] leading-relaxed text-steel">{tank.desc}</p>

      <div className="mt-4 space-y-2.5" role="list" aria-label={`${tank.name} stats`}>
        {(Object.keys(tank.stats) as Array<keyof TankSpec["stats"]>).map((k) => {
          const Icon = STAT_ICONS[k];
          return (
            <div key={k} className="flex items-center gap-3" role="listitem">
              <Icon className="h-3.5 w-3.5 shrink-0 text-steel" aria-hidden="true" />
              <span className="w-9 font-hud text-[10px] tracking-[0.2em] text-steel">{STAT_LABELS[k]}</span>
              <div className="h-[5px] flex-1 bg-white/8">
                <div
                  data-bar
                  data-pct={tank.stats[k]}
                  className={`h-full ${accentBar}`}
                  style={{ width: `${tank.stats[k]}%` }}
                  aria-label={`${STAT_LABELS[k]} ${tank.stats[k]} out of 100`}
                />
              </div>
              <span className="w-8 text-right font-hud text-xs text-white/80">{tank.stats[k]}</span>
            </div>
          );
        })}
      </div>
    </article>
  );
}

/** The Hangar — tank divisions + turret racks. */
export default function Hangar() {
  const rootRef = useRef<HTMLElement>(null);
  useReveal(rootRef);

  const tagColor = (c: string) =>
    c === "amber" ? "text-amber border-amber/40" : c === "cyan" ? "text-cyan border-cyan/40" : "text-alert border-alert/40";

  return (
    <section id="hangar" ref={rootRef} className="relative scroll-mt-20 py-24 md:py-32" aria-label="Tank hangar">
      <div className="absolute inset-0 bg-blueprint opacity-50 pointer-events-none" aria-hidden="true" />
      <div className="relative mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          kicker="// 02 — THE HANGAR"
          title="CHOOSE YOUR HULL"
          sub="Four divisions, one doctrine. Every hull is a blueprint waiting for your turret, your paint and your tactics."
        />

        {/* tanks */}
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4 lg:gap-6">
          {TANKS.map((t, i) => (
            <TankCard key={t.id} tank={t} index={i} />
          ))}
        </div>

        {/* turret racks */}
        <div className="mt-20" data-reveal>
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-hud text-xs tracking-[0.4em] text-cyan glow-cyan">TURRET RACKS</p>
              <h3 className="mt-2 font-display text-2xl font-bold tracking-[0.1em] text-white md:text-3xl">
                SWAP FIREPOWER IN THE FIELD
              </h3>
            </div>
            <span className="border border-amber/40 bg-amber/10 px-3 py-1.5 font-hud text-[10px] tracking-[0.3em] text-amber">
              10+ SYSTEMS AVAILABLE
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4">
            {TURRETS.map((t, i) => (
              <div
                key={t.name}
                data-reveal
                data-delay={(i % 4) * 0.06}
                className="group relative border border-white/8 bg-panel/60 p-4 transition-all duration-300 hover:-translate-y-1 hover:bg-panel-2 clip-notch-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className={`font-display text-lg font-bold tracking-[0.12em] ${tagColor(t.color).split(" ")[0]}`}>
                    {t.name}
                  </h4>
                  <span className={`border px-2 py-0.5 font-hud text-[9px] tracking-[0.2em] ${tagColor(t.color)}`}>
                    {t.tag}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-steel/90">{t.desc}</p>
              </div>
            ))}
            <div
              data-reveal
              className="flex flex-col items-start justify-center border border-dashed border-white/15 bg-black/20 p-4 clip-notch-sm"
            >
              <div className="flex items-center gap-2 font-hud text-[10px] tracking-[0.3em] text-steel/70">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                CLASSIFIED
              </div>
              <p className="mt-2 text-xs text-steel/70">
                Gauss &amp; Shockwave unlock at Level 30. More prototypes are in development.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
