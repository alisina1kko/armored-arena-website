"use client";

/**
 * Infinite horizontal marquee strip — the classic AAA hype ticker.
 * Content is duplicated once for a seamless -50% translate loop.
 */
const ITEMS = [
  "10+ FUTURISTIC TURRETS",
  "AIR SUPPORT — DRONES · AIRSTRIKES · CRUISE MISSILES",
  "CUSTOM PHYSICS ENGINE",
  "ONLINE SQUAD BATTLES",
  "TACTICAL AI OFFICER — NORA",
  "WINDOWS INSTALLER — 60 FPS NATIVE",
  "FREE DEMO — ENLIST TODAY",
];

export default function Marquee() {
  const row = (ariaHidden: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={ariaHidden}>
      {ITEMS.map((item) => (
        <span key={item} className="flex items-center">
          <span className="px-6 font-hud text-xs font-medium tracking-[0.3em] text-steel md:text-sm">
            {item}
          </span>
          <span className="text-amber" aria-hidden="true">
            ◆
          </span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="relative overflow-hidden border-y border-white/8 bg-panel/80 py-4" role="presentation">
      <div className="marquee-track flex w-max">
        {row(false)}
        {row(true)}
      </div>
      {/* edge fades */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-gunmetal to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-gunmetal to-transparent" />
    </div>
  );
}
