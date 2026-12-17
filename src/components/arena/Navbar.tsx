"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X, Volume2, VolumeX } from "lucide-react";
import { BrandMark } from "./icons";
import { ACCOUNT_URL, DOWNLOAD_URL, LOGIN_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { initSfx, isSfxEnabled, toggleSfx, sfxClick, sfxHover, sfxOpen } from "@/lib/sound";
import { useAccount } from "@/hooks/use-account";

const LINKS = [
  { href: "#arsenal", label: "ABOUT" },
  { href: "#hangar", label: "HANGAR" },
  { href: "#nora", label: "NORA" },
];

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [sfx, setSfx] = useState(true);
  const menuRef = useRef<HTMLDivElement>(null);
  const account = useAccount();

  useEffect(() => {
    initSfx();
    // sync stored sfx preference asynchronously to avoid cascading renders
    const id = window.setTimeout(() => setSfx(isSfxEnabled()), 0);
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.setTimeout(() => setScrolled(window.scrollY > 40), 0);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  /* mobile menu pop */
  useEffect(() => {
    if (!open) return;
    sfxOpen();
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".mobile-link",
        { opacity: 0, x: -24 },
        { opacity: 1, x: 0, duration: 0.4, stagger: 0.07, ease: "power3.out" }
      );
    }, menuRef);
    return () => ctx.revert();
  }, [open]);

  const onSfxToggle = () => {
    const next = toggleSfx();
    setSfx(next);
    if (next) sfxClick();
  };

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-[80] transition-all duration-500 ${
          scrolled
            ? "border-b border-white/10 bg-gunmetal/85 backdrop-blur-md"
            : "border-b border-transparent bg-transparent"
        }`}
      >
        <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 md:h-[72px] md:px-8" aria-label="Main">
          {/* brand */}
          <a href="#top" className="group flex items-center gap-3" onClick={sfxClick} aria-label="Armored Arena — back to top">
            <BrandMark className="h-8 w-8 transition-transform duration-500 group-hover:rotate-[30deg]" />
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
          </a>

          {/* desktop links */}
          <ul className="hidden items-center gap-8 lg:flex">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onMouseEnter={sfxHover}
                  onClick={sfxClick}
                  className="group relative font-hud text-xs font-medium tracking-[0.28em] text-steel transition-colors hover:text-white"
                >
                  {l.label}
                  <span className="absolute -bottom-1.5 left-0 h-px w-0 bg-amber transition-all duration-300 group-hover:w-full" />
                </a>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-3">
            {/* sfx toggle */}
            <button
              type="button"
              onClick={onSfxToggle}
              aria-label={sfx ? "Mute interface sounds" : "Enable interface sounds"}
              className="hidden h-10 w-10 items-center justify-center border border-white/10 text-steel transition-colors hover:border-amber/60 hover:text-amber sm:flex clip-notch-sm"
            >
              {sfx ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            {/* login / account state */}
            {account.authenticated && account.profile ? (
              <a
                href={ACCOUNT_URL}
                onMouseEnter={sfxHover}
                onClick={sfxClick}
                className="hidden h-10 items-center border border-cyan/50 bg-cyan/5 px-5 font-hud text-xs font-semibold tracking-[0.25em] text-cyan transition-all duration-300 hover:border-cyan hover:shadow-[0_0_20px_rgba(63,227,255,0.25)] sm:flex clip-notch-sm"
              >
                {account.profile.display_name.toUpperCase().slice(0, 12)}
              </a>
            ) : (
              <a
                href={LOGIN_URL}
                onMouseEnter={sfxHover}
                onClick={sfxClick}
                className="hidden h-10 items-center border border-white/15 px-5 font-hud text-xs font-semibold tracking-[0.25em] text-steel transition-all duration-300 hover:border-cyan/60 hover:text-cyan sm:flex clip-notch-sm"
              >
                LOG IN
              </a>
            )}

            {/* download */}
            <a
              href={DOWNLOAD_URL}
              onMouseEnter={sfxHover}
              onClick={sfxClick}
              className="hidden h-10 items-center bg-amber px-5 font-hud text-xs font-semibold tracking-[0.25em] text-gunmetal transition-all duration-300 hover:shadow-[0_0_24px_rgba(255,178,30,0.5)] hover:brightness-110 sm:flex clip-btn"
            >
              DOWNLOAD
            </a>

            {/* burger */}
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              className="flex h-10 w-10 items-center justify-center border border-white/10 text-white transition-colors hover:border-amber/60 hover:text-amber lg:hidden clip-notch-sm"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </nav>
      </header>

      {/* mobile overlay menu */}
      {open && (
        <div ref={menuRef} className="fixed inset-0 z-[95] flex flex-col bg-gunmetal/97 backdrop-blur-xl" role="dialog" aria-modal="true" aria-label="Mobile menu">
          <div className="flex h-16 items-center justify-between px-5">
            <span className="font-display text-lg font-bold tracking-[0.18em] text-white">
              ARMORED<span className="text-amber">ARENA</span>
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="flex h-10 w-10 items-center justify-center border border-white/10 text-white hover:border-amber/60 hover:text-amber clip-notch-sm"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <nav className="flex flex-1 flex-col justify-center gap-2 px-8" aria-label="Mobile">
            {LINKS.map((l, i) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => {
                  sfxClick();
                  setOpen(false);
                }}
                className="mobile-link group flex items-baseline gap-4 border-b border-white/5 py-4"
              >
                <span className="font-hud text-[10px] text-amber/70">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-display text-3xl font-bold tracking-[0.12em] text-white transition-colors group-hover:text-amber">
                  {l.label}
                </span>
              </a>
            ))}
            <a
              href={DOWNLOAD_URL}
              onClick={() => {
                sfxClick();
                setOpen(false);
              }}
              className="mobile-link mt-8 flex h-14 items-center justify-center bg-amber font-hud text-sm font-semibold tracking-[0.3em] text-gunmetal clip-btn"
            >
              DOWNLOAD GAME
            </a>
            <a
              href={account.authenticated ? ACCOUNT_URL : LOGIN_URL}
              onClick={() => {
                sfxClick();
                setOpen(false);
              }}
              className="mobile-link mt-3 flex h-14 items-center justify-center border border-cyan/60 bg-cyan/5 font-hud text-sm font-semibold tracking-[0.3em] text-cyan clip-btn"
            >
              {account.authenticated ? "COMMAND CONSOLE" : "LOG IN / ENLIST"}
            </a>
          </nav>
          <p className="pb-10 text-center font-hud text-[10px] tracking-[0.4em] text-steel/60">
            ARMORED ARENA // DEMO
          </p>
        </div>
      )}
    </>
  );
}
