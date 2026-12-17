"use client";

import { Check } from "lucide-react";

/**
 * Shared HUD-styled form primitives, extracted from the Command Center
 * (LoginExperience) so the account console and reset flows reuse the exact
 * same military input styling.
 */

export function HudField({
  label,
  icon: Icon,
  error,
  trailing,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  error?: string;
  trailing?: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between font-hud text-[10px] tracking-[0.3em] text-steel">
        <span>{label}</span>
        {error && <span className="tracking-[0.2em] text-alert">{error}</span>}
      </span>
      <span className="relative block">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-steel/70" aria-hidden="true" />
        <input
          {...props}
          className={`h-12 w-full border bg-black/45 pl-11 pr-11 font-hud text-sm tracking-[0.08em] text-white placeholder:text-steel/40 transition-colors focus:outline-none ${
            error ? "border-alert/70 shake" : "border-white/12 focus:border-amber/80 focus:bg-black/60"
          }`}
        />
        {trailing && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2">{trailing}</span>
        )}
      </span>
    </label>
  );
}

/** Square military checkbox. */
export function HudCheck({
  checked,
  onChange,
  error,
  children,
}: {
  checked: boolean;
  onChange: () => void;
  error?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onChange}
      className="group flex items-start gap-3 text-left"
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border transition-colors ${
          checked
            ? "border-amber bg-amber/25"
            : error
              ? "border-alert/70 bg-black/40"
              : "border-white/25 bg-black/40 group-hover:border-white/60"
        }`}
        aria-hidden="true"
      >
        {checked && <Check className="h-3.5 w-3.5 text-amber" />}
      </span>
      <span className={`font-hud text-[10px] leading-relaxed tracking-[0.22em] transition-colors ${error ? "text-alert" : "text-steel group-hover:text-white/90"}`}>
        {children}
      </span>
    </button>
  );
}

/** HUD status transmission banner (error / info / success). */
export function HudBanner({
  variant = "info",
  children,
}: {
  variant?: "alert" | "info" | "success";
  children: React.ReactNode;
}) {
  const styles = {
    alert: "border-alert/50 bg-alert/10 text-alert",
    info: "border-cyan/30 bg-cyan/5 text-cyan/90",
    success: "border-emerald-400/50 bg-emerald-400/10 text-emerald-400",
  } as const;
  return (
    <p className={`border px-4 py-3 font-hud text-[10px] leading-relaxed tracking-[0.18em] clip-notch-sm ${styles[variant]}`}>
      {children}
    </p>
  );
}
