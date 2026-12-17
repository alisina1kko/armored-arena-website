"use client";

/**
 * Tiny WebAudio "HUD" sound engine — no external audio files needed.
 * Sounds are synthesized on the fly. The AudioContext is created lazily
 * on the first user gesture (browser autoplay policy friendly).
 */

let ctx: AudioContext | null = null;
let enabled = true;

const LS_KEY = "aa_sfx_enabled";

export function initSfx() {
  if (typeof window === "undefined") return;
  const stored = window.localStorage.getItem(LS_KEY);
  if (stored !== null) enabled = stored === "1";

  const unlock = () => {
    if (!ctx) {
      try {
        ctx = new (window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext)();
      } catch {
        return;
      }
    }
    if (ctx.state === "suspended") void ctx.resume();
  };
  window.addEventListener("pointerdown", unlock, { once: true, passive: true });
}

export function isSfxEnabled() {
  return enabled;
}

export function toggleSfx() {
  enabled = !enabled;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(LS_KEY, enabled ? "1" : "0");
  }
  return enabled;
}

function blip(
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType,
  volume: number
) {
  if (!enabled || !ctx) return;
  try {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  } catch {
    /* audio is best-effort */
  }
}

/** Short targeting blip — used on CTA hover */
export const sfxHover = () => blip(920, 640, 0.09, "sine", 0.035);

/** Confirm thunk — used on CTA click */
export const sfxClick = () => blip(240, 120, 0.12, "square", 0.04);

/** Menu open sweep */
export const sfxOpen = () => blip(420, 880, 0.14, "triangle", 0.03);
