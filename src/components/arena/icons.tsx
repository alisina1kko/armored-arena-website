import type { ReactNode } from "react";
import type { TankSpec } from "@/lib/data";

/* ------------------------------------------------------------------ */
/*  Brand mark — hexagon + tank silhouette (matches the key art logo)  */
/* ------------------------------------------------------------------ */
export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        d="M24 2 43 13v22L24 46 5 35V13Z"
        fill="none"
        stroke="#ffb21e"
        strokeWidth="2"
      />
      <path
        d="M14 28v-4l6-1v-4h9v4h5v5h2v3H12v-3Z"
        fill="#ffb21e"
      />
      <rect x="30" y="21.4" width="7" height="2.2" fill="#ffb21e" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Windows glyph for the download CTA                                 */
/* ------------------------------------------------------------------ */
export function WindowsLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm0 13 7.5 1.1v-7H3v5.9Zm8.6 1.2L21 21V12.5h-9.4v7.2Zm0-15.4v7.2H21V3l-9.4 1.3Z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Community brand icons (lucide has no brand set)                    */
/* ------------------------------------------------------------------ */
export function DiscordIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M20.32 4.37a19.8 19.8 0 0 0-4.93-1.51 13.8 13.8 0 0 0-.64 1.28 18.3 18.3 0 0 0-5.5 0 13 13 0 0 0-.64-1.28c-1.71.29-3.37.8-4.93 1.51A20.3 20.3 0 0 0 .1 18.06a19.9 19.9 0 0 0 6.07 3.03c.49-.66.93-1.37 1.3-2.1a12.9 12.9 0 0 1-2.05-.98c.17-.12.34-.25.5-.38a14.2 14.2 0 0 0 12.16 0c.17.13.33.26.5.38-.65.38-1.34.71-2.05.98.37.73.81 1.44 1.3 2.1a19.8 19.8 0 0 0 6.07-3.03 20.2 20.2 0 0 0-1.58-13.69ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.41s.95-2.42 2.16-2.42c1.21 0 2.18 1.09 2.16 2.42 0 1.33-.95 2.41-2.16 2.41Zm7.96 0c-1.18 0-2.16-1.08-2.16-2.41s.95-2.42 2.16-2.42c1.21 0 2.18 1.09 2.16 2.42 0 1.33-.95 2.41-2.16 2.41Z" />
    </svg>
  );
}

export function XIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.41l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93Zm-1.29 19.5h2.04L6.49 3.24H4.3l13.31 17.41Z" />
    </svg>
  );
}

export function GithubIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 .3a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.49 5.92.43.38.82 1.11.82 2.24v3.32c0 .32.21.7.83.58A12 12 0 0 0 12 .3Z" />
    </svg>
  );
}

export function YoutubeIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81ZM9.55 15.57V8.43L15.82 12l-6.27 3.57Z" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Hex icon frame for feature cards                                   */
/* ------------------------------------------------------------------ */
export function HexFrame({
  children,
  className = "",
  stroke = "#ffb21e",
}: {
  children: React.ReactNode;
  className?: string;
  stroke?: string;
}) {
  return (
    <span className={`relative inline-flex h-14 w-14 items-center justify-center ${className}`}>
      <svg viewBox="0 0 56 56" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path d="M28 3 51 16.5v23L28 53 5 39.5v-23Z" fill="rgba(255,178,30,0.05)" stroke={stroke} strokeWidth="1.5" />
      </svg>
      <span className="relative z-10">{children}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  Tank blueprint — parametric schematic used on Hangar cards         */
/* ------------------------------------------------------------------ */
const ACCENTS = {
  amber: "#ffb21e",
  cyan: "#3fe3ff",
} as const;

export function TankBlueprint({ tank, className = "" }: { tank: TankSpec; className?: string }) {
  const { hullH, turretW, barrel, wheels, low } = tank.shape;
  const stroke = ACCENTS[tank.accent];
  const groundY = 82;
  const trackTop = groundY - 16;
  const hullTop = trackTop - hullH;
  const cx = 104;
  const turretBaseY = hullTop + 2;
  const turretTopY = turretBaseY - (low ? 11 : 14);
  const barrelY = (turretBaseY + turretTopY) / 2;
  const barrelEnd = cx + turretW / 2 + barrel;
  const wheelY = groundY - 9;

  const wheelsEls: ReactNode[] = [];
  const startX = 46;
  const endX = 172;
  const step = wheels > 1 ? (endX - startX) / (wheels - 1) : 0;
  for (let i = 0; i < wheels; i++) {
    wheelsEls.push(
      <circle key={i} cx={startX + i * step} cy={wheelY} r="6.5" fill="#0d1117" stroke={stroke} strokeWidth="1.4" />
    );
  }

  const hullLen =
    tank.id === "wasp" ? "6.2" : tank.id === "centurion" ? "7.4" : tank.id === "bastion" ? "8.1" : "9.6";

  return (
    <svg
      viewBox="0 0 220 100"
      className={className}
      role="img"
      aria-label={`Blueprint schematic of the ${tank.name} tank`}
      style={{ color: stroke }}
    >
      {/* corner registration marks */}
      <g stroke="currentColor" strokeWidth="1" opacity="0.5">
        <path d="M10 16v-6h6" fill="none" />
        <path d="M210 16v-6h-6" fill="none" />
      </g>

      {/* dimension line */}
      <g stroke="currentColor" strokeWidth="1" opacity="0.55">
        <line x1="30" y1="24" x2={barrelEnd + 6} y2="24" strokeDasharray="3 3" />
        <line x1="30" y1="20" x2="30" y2="28" />
        <line x1={barrelEnd + 6} y1="20" x2={barrelEnd + 6} y2="28" />
      </g>
      <text
        x={(30 + barrelEnd + 6) / 2}
        y="19"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.5"
        letterSpacing="2"
        style={{ fontFamily: "var(--font-chakra), monospace" }}
      >
        {`L ${hullLen}M`}
      </text>

      {/* hull */}
      <path
        d={`M34 ${trackTop} L46 ${hullTop} H172 L188 ${hullTop + 4} L192 ${trackTop} Z`}
        fill="rgba(255,255,255,0.03)"
        stroke={stroke}
        strokeWidth="1.6"
      />
      {/* stripe accents on hull */}
      <line x1="150" y1={hullTop + 7} x2="162" y2={hullTop + 7} stroke={stroke} strokeWidth="2" opacity="0.8" />
      <line x1="152" y1={hullTop + 11} x2="164" y2={hullTop + 11} stroke={stroke} strokeWidth="2" opacity="0.45" />

      {/* turret + barrel */}
      <path
        d={`M${cx - turretW / 2} ${turretBaseY} L${cx - turretW / 2 + 7} ${turretTopY} H${cx + turretW / 2 - 7} L${cx + turretW / 2} ${turretBaseY} Z`}
        fill="rgba(255,255,255,0.05)"
        stroke={stroke}
        strokeWidth="1.6"
      />
      <line x1={cx + turretW / 2 - 2} y1={barrelY} x2={barrelEnd} y2={barrelY} stroke={stroke} strokeWidth="2.4" />
      <line x1={barrelEnd} y1={barrelY - 3} x2={barrelEnd} y2={barrelY + 3} stroke={stroke} strokeWidth="1.4" />
      {/* antenna */}
      <path d={`M${cx - turretW / 2 + 4} ${turretTopY} l-3 -9`} stroke={stroke} strokeWidth="1" opacity="0.7" />

      {/* tracks */}
      <rect x="32" y={trackTop} width="162" height="16" rx="8" fill="none" stroke={stroke} strokeWidth="1.6" />
      {wheelsEls}
      <line
        x1="24"
        y1={groundY + 1.5}
        x2="200"
        y2={groundY + 1.5}
        strokeDasharray="6 5"
        stroke="currentColor"
        strokeWidth="1"
        opacity="0.5"
      />
    </svg>
  );
}
