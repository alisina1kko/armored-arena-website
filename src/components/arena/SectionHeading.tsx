"use client";

import { useRef } from "react";
import { gsap } from "@/lib/gsap";

interface Props {
  kicker: string;
  title: string;
  sub?: string;
  align?: "center" | "left";
}

/** Standard section header with HUD kicker, glitch-capable title and reveal. */
export default function SectionHeading({ kicker, title, sub, align = "center" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  const reveal = (selector: string) => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    gsap.fromTo(
      rootRef.current?.querySelectorAll(selector) ?? [],
      { opacity: 0, y: 34 },
      {
        opacity: 1,
        y: 0,
        duration: 0.8,
        ease: "power3.out",
        stagger: 0.12,
        scrollTrigger: { trigger: rootRef.current, start: "top 85%", once: true },
      }
    );
  };

  return (
    <div
      ref={rootRef}
      className={`mb-12 md:mb-16 ${align === "center" ? "text-center" : "text-left"}`}
    >
      <p
        className={`font-hud text-xs font-semibold tracking-[0.45em] text-amber glow-amber md:text-sm ${
          align === "center" ? "mx-auto" : ""
        }`}
        data-sh
      >
        {kicker}
      </p>
      <h2
        className="mt-4 font-display text-4xl font-bold tracking-[0.08em] text-white md:text-6xl"
        data-sh
      >
        {title}
      </h2>
      {sub && (
        <p
          className={`mt-4 max-w-2xl text-sm leading-relaxed text-steel md:text-base ${
            align === "center" ? "mx-auto" : ""
          }`}
          data-sh
        >
          {sub}
        </p>
      )}
    </div>
  );
}
