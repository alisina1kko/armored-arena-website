"use client";

import { useEffect, useRef } from "react";
import { gsap } from "@/lib/gsap";

/**
 * Tactical crosshair cursor.
 * - Desktop (pointer: fine) only — mobile keeps native touch behaviour.
 * - Ring follows the mouse with a smooth lag, dot is snappy.
 * - Scales + rotates over interactive elements (a, button, [data-cursor]).
 */
export default function Cursor() {
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)").matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || reduced) return;

    const root = rootRef.current;
    const ring = ringRef.current;
    const dot = dotRef.current;
    if (!root || !ring || !dot) return;

    document.body.classList.add("crosshair-on");
    root.style.opacity = "0";

    const ringX = gsap.quickTo(ring, "x", { duration: 0.4, ease: "power3.out" });
    const ringY = gsap.quickTo(ring, "y", { duration: 0.4, ease: "power3.out" });
    const dotX = gsap.quickTo(dot, "x", { duration: 0.12, ease: "power3.out" });
    const dotY = gsap.quickTo(dot, "y", { duration: 0.12, ease: "power3.out" });

    let shown = false;
    const onMove = (e: MouseEvent) => {
      if (!shown) {
        shown = true;
        gsap.to(root, { opacity: 1, duration: 0.3 });
      }
      ringX(e.clientX);
      ringY(e.clientY);
      dotX(e.clientX);
      dotY(e.clientY);
    };

    const interactive = "a, button, [role='button'], [data-cursor]";
    const onOver = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest(interactive)) {
        gsap.to(ring, { scale: 1.55, rotate: 45, borderColor: "rgba(255,178,30,0.9)", duration: 0.3 });
        gsap.to(dot, { scale: 0.5, backgroundColor: "#ffb21e", duration: 0.3 });
        ring.classList.add("locked");
      }
    };
    const onOut = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest(interactive)) {
        gsap.to(ring, { scale: 1, rotate: 0, borderColor: "rgba(63,227,255,0.75)", duration: 0.3 });
        gsap.to(dot, { scale: 1, backgroundColor: "#3fe3ff", duration: 0.3 });
        ring.classList.remove("locked");
      }
    };
    const onDown = () => gsap.to(ring, { scale: 0.8, duration: 0.12 });
    const onUp = () => gsap.to(ring, { scale: 1, duration: 0.2 });
    const onLeave = () => gsap.to(root, { opacity: 0, duration: 0.2 });
    const onEnter = () => gsap.to(root, { opacity: 1, duration: 0.2 });

    window.addEventListener("mousemove", onMove, { passive: true });
    document.addEventListener("mouseover", onOver, { passive: true });
    document.addEventListener("mouseout", onOut, { passive: true });
    window.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    document.documentElement.addEventListener("mouseleave", onLeave);
    document.documentElement.addEventListener("mouseenter", onEnter);

    return () => {
      document.body.classList.remove("crosshair-on");
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("mouseout", onOut);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      document.documentElement.removeEventListener("mouseenter", onEnter);
    };
  }, []);

  return (
    <div ref={rootRef} className="pointer-events-none fixed inset-0 z-[90] hidden md:block" aria-hidden="true">
      {/* crosshair ring */}
      <div
        ref={ringRef}
        className="absolute -left-5 -top-5 h-10 w-10 rounded-full border border-cyan/75 will-change-transform"
        style={{ boxShadow: "0 0 12px rgba(63,227,255,0.25), inset 0 0 8px rgba(63,227,255,0.15)" }}
      >
        {/* tick marks */}
        <span className="absolute left-1/2 top-[-6px] h-[7px] w-[1.5px] -translate-x-1/2 bg-cyan/80" />
        <span className="absolute left-1/2 bottom-[-6px] h-[7px] w-[1.5px] -translate-x-1/2 bg-cyan/80" />
        <span className="absolute top-1/2 left-[-6px] w-[7px] h-[1.5px] -translate-y-1/2 bg-cyan/80" />
        <span className="absolute top-1/2 right-[-6px] w-[7px] h-[1.5px] -translate-y-1/2 bg-cyan/80" />
        <span className="dashed-ring absolute left-1/2 top-1/2 h-full w-full -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-cyan/40 spin-slow" />
      </div>
      {/* center dot */}
      <div
        ref={dotRef}
        className="absolute -left-[3px] -top-[3px] h-[6px] w-[6px] rounded-full bg-cyan will-change-transform"
        style={{ boxShadow: "0 0 10px rgba(63,227,255,0.9)" }}
      />
    </div>
  );
}
