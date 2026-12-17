/**
 * ARMORED ARENA — central content data.
 * Edit this file to change tanks and turrets.
 */

export type Rarity = "common" | "rare" | "epic" | "legendary" | "mythic";

/* ------------------------------ Tanks ------------------------------ */
export interface TankSpec {
  id: string;
  name: string;
  role: string;
  desc: string;
  /** 0–100 */
  stats: { speed: number; armor: number; firepower: number; energy: number };
  /** blueprint silhouette tuning (SVG viewBox units) */
  shape: { hullH: number; turretW: number; barrel: number; wheels: number; low: boolean };
  accent: "amber" | "cyan";
}

export const TANKS: TankSpec[] = [
  {
    id: "wasp",
    name: "WASP",
    role: "LIGHT RECON",
    desc: "Featherweight scout with hover-assist steering. First to flare, first to strike.",
    stats: { speed: 95, armor: 30, firepower: 45, energy: 70 },
    shape: { hullH: 14, turretW: 46, barrel: 52, wheels: 4, low: true },
    accent: "cyan",
  },
  {
    id: "centurion",
    name: "CENTURION",
    role: "MAIN BATTLE",
    desc: "The all-rounder. Balanced armor, reliable autoloaders, zero bad matchups.",
    stats: { speed: 62, armor: 62, firepower: 66, energy: 58 },
    shape: { hullH: 20, turretW: 60, barrel: 58, wheels: 5, low: false },
    accent: "amber",
  },
  {
    id: "bastion",
    name: "BASTION",
    role: "HEAVY DEFENDER",
    desc: "A walking bunker. Deploys energy shields that soak an entire airstrike.",
    stats: { speed: 34, armor: 94, firepower: 58, energy: 82 },
    shape: { hullH: 26, turretW: 72, barrel: 46, wheels: 6, low: false },
    accent: "cyan",
  },
  {
    id: "abrams",
    name: "ABRAMS-X",
    role: "ASSAULT PROTOTYPE",
    desc: "Experimental railgun chassis. Overkills anything standing still for too long.",
    stats: { speed: 58, armor: 70, firepower: 96, energy: 64 },
    shape: { hullH: 22, turretW: 56, barrel: 74, wheels: 5, low: false },
    accent: "amber",
  },
];

/* ----------------------------- Turrets ----------------------------- */
export interface TurretSpec {
  name: string;
  tag: string;
  color: "amber" | "cyan" | "alert";
  desc: string;
}

export const TURRETS: TurretSpec[] = [
  { name: "TESLA", tag: "ARC / CHAIN", color: "cyan", desc: "Chains lightning between clustered targets." },
  { name: "MINIGUN", tag: "SPIN / DPS", color: "amber", desc: "6,000 RPM shredder. Melts light armor." },
  { name: "CRYO", tag: "FROST / SLOW", color: "cyan", desc: "Freezes treads and slows engine output." },
  { name: "PLASMA", tag: "BOLT / BURN", color: "alert", desc: "Superheated bolts with splash damage." },
  { name: "RAILGUN", tag: "PIERCE / SNIPER", color: "amber", desc: "Hyper-velocity slug. Pierces two hulls." },
  { name: "MORTAR", tag: "ARC / SIEGE", color: "alert", desc: "Lobs shells over cover and walls." },
  { name: "VULCAN", tag: "BURST / MID", color: "amber", desc: "Charged bursts with tight spread." },
  { name: "FLAME", tag: "HEAT / CQB", color: "alert", desc: "Close-range inferno. Denies flanks." },
];

/* -------------------------------------------------------------------------
 * NOTE: the public website intentionally contains NO shop, currency, season
 * pass or premium-store data. Armored Arena is in DEMO preparation; the game's
 * internal economy (Acoin / Gemora / shop) lives only inside the game and must
 * never be advertised here.
 * ---------------------------------------------------------------------- */
