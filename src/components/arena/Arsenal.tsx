"use client";

import { useEffect, useRef } from "react";
import { Crosshair, Rocket, Atom, Users, BrainCircuit, MonitorDown } from "lucide-react";
import SectionHeading from "./SectionHeading";
import { HexFrame } from "./icons";
import { useReveal } from "@/lib/useReveal";
import { gsap } from "@/lib/gsap";

const FEATURES = [
  {
    id: "SYS.01",
    icon: Crosshair,
    title: "10+ FUTURISTIC TURRETS",
    desc: "Tesla arcs, Minigun hails, Cryo streams, Railgun slugs and more. Every turret rewrites your playstyle mid-battle.",
    tag: "TESLA · MINIGUN · CRYO +7",
    accent: "#ffb21e" as const,
  },
  {
    id: "SYS.02",
    icon: Rocket,
    title: "AIR SUPPORT COMMAND",
    desc: "Call recon drones, vector an Airstrike, or paint a target for a Cruise Missile. The sky is part of your loadout.",
    tag: "DRONES · AIRSTRIKE · MISSILE",
    accent: "#3fe3ff" as const,
  },
  {
    id: "SYS.03",
    icon: Atom,
    title: "CUSTOM PHYSICS ENGINE",
    desc: "Hand-tuned armor angles, ricochets, track damage and destructible cover — every collision is simulated in real time.",
    tag: "REAL-TIME SIMULATION",
    accent: "#ffb21e" as const,
  },
  {
    id: "SYS.04",
    icon: Users,
    title: "ONLINE SQUAD BATTLES",
    desc: "Deploy with your squad in fast online matches. Coordinate pushes, share battlefield intel and hold the line together.",
    tag: "ONLINE · SQUADS · CO-OP",
    accent: "#3fe3ff" as const,
  },
  {
    id: "SYS.05",
    icon: BrainCircuit,
    title: "NORA — TACTICAL AI",
    desc: "Your anime AI officer reads the battlefield live: threat callouts, flanking alerts and a bit of banter when you win.",
    tag: "LIVE BATTLE ANALYSIS",
    accent: "#ffb21e" as const,
  },
  {
    id: "SYS.06",
    icon: MonitorDown,
    title: "NATIVE WINDOWS CLIENT",
    desc: "One installer, zero browser overhead. Built natively for Windows — download once and you are deploying.",
    tag: "WINDOWS 10 / 11 · NATIVE CLIENT",
    accent: "#3fe3ff" as const,
  },
];

/** The Arsenal — feature grid with 3D tilt + cursor-follow glow cards. */
export default function Arsenal() {
  const rootRef = useRef<HTMLElement>(null);
  useReveal(rootRef);

  /* card tilt + glow follow */
  useEffect(() => {
    const cards = rootRef.current?.querySelectorAll<HTMLElement>("[data-tilt]");
    if (!cards || window.matchMedia("(pointer: coarse)").matches) return;
    const cleanups: Array<() => void> = [];
    cards.forEach((card) => {
      const rx = gsap.quickTo(card, "rotationX", { duration: 0.5, ease: "power3.out" });
      const ry = gsap.quickTo(card, "rotationY", { duration: 0.5, ease: "power3.out" });
      gsap.set(card, { transformPerspective: 900 });

      const onMove = (e: MouseEvent) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        ry(px * 7);
        rx(-py * 7);
        card.style.setProperty("--mx", `${(px + 0.5) * 100}%`);
        card.style.setProperty("--my", `${(py + 0.5) * 100}%`);
      };
      const onLeave = () => {
        rx(0);
        ry(0);
      };
      card.addEventListener("mousemove", onMove, { passive: true });
      card.addEventListener("mouseleave", onLeave);
      cleanups.push(() => {
        card.removeEventListener("mousemove", onMove);
        card.removeEventListener("mouseleave", onLeave);
      });
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  return (
    <section id="arsenal" ref={rootRef} className="relative scroll-mt-20 py-24 md:py-32" aria-label="Game features">
      <div className="absolute inset-0 bg-hex opacity-60 pointer-events-none" aria-hidden="true" />
      <div className="relative mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          kicker="// 01 — THE ARSENAL"
          title="SYSTEMS OF DOMINANCE"
          sub="Every mechanic in Armored Arena is engineered for fast, readable, explosive 3-minute battles. This is the kit you deploy with."
        />

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {FEATURES.map((f, i) => (
            <article
              key={f.id}
              data-reveal
              data-delay={(i % 3) * 0.08}
              data-tilt
              className="group relative border border-white/8 bg-panel/70 p-6 backdrop-blur-sm transition-colors duration-300 hover:border-white/20 clip-notch md:p-7"
              style={{ transformStyle: "preserve-3d" }}
            >
              {/* cursor-follow glow */}
              <span
                className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                style={{
                  background: `radial-gradient(320px circle at var(--mx,50%) var(--my,50%), ${f.accent}14, transparent 65%)`,
                }}
                aria-hidden="true"
              />
              <span className="pointer-events-none absolute right-4 top-4 font-hud text-[10px] tracking-[0.3em] text-steel/50">
                {f.id}
              </span>

              <HexFrame stroke={f.accent}>
                <f.icon className="h-6 w-6" style={{ color: f.accent }} aria-hidden="true" />
              </HexFrame>

              <h3 className="mt-5 font-display text-xl font-bold tracking-[0.08em] text-white transition-colors group-hover:text-amber md:text-2xl">
                {f.title}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-steel">{f.desc}</p>
              <p className="mt-5 inline-block border border-white/10 bg-black/30 px-3 py-1.5 font-hud text-[10px] tracking-[0.25em] text-steel/80">
                {f.tag}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
