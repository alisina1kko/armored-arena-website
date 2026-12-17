"use client";

import { useRef, useEffect } from "react";
import { ArrowUp } from "lucide-react";
import { BrandMark, DiscordIcon, XIcon, GithubIcon, YoutubeIcon } from "./icons";
import { ACCOUNT_URL, DOWNLOAD_URL, LOGIN_URL } from "@/lib/links";
import { gsap } from "@/lib/gsap";
import { sfxClick, sfxHover } from "@/lib/sound";

/**
 * ⚠ REPLACE THESE WITH YOUR REAL COMMUNITY LINKS
 */
export const SOCIAL_LINKS = {
  discord: "https://discord.gg/your-invite",
  twitter: "https://twitter.com/your-handle",
  github: "https://github.com/your-repo",
  youtube: "https://youtube.com/@your-channel",
};

const COLS = [
  {
    title: "GAME",
    links: [
      { label: "Download for Windows", href: DOWNLOAD_URL },
      { label: "Log In / Enlist", href: LOGIN_URL },
      { label: "The Arsenal", href: "#arsenal" },
      { label: "The Hangar", href: "#hangar" },
      { label: "Nora — Tactical AI", href: "#nora" },
    ],
  },
  {
    title: "COMMUNITY",
    links: [
      { label: "Discord Server", href: SOCIAL_LINKS.discord },
      { label: "X / Twitter", href: SOCIAL_LINKS.twitter },
      { label: "GitHub", href: SOCIAL_LINKS.github },
      { label: "YouTube", href: SOCIAL_LINKS.youtube },
    ],
  },
  {
    title: "SUPPORT",
    links: [
      { label: "Account Console", href: ACCOUNT_URL },
      { label: "Report a Bug", href: SOCIAL_LINKS.discord },
      { label: "Contact HQ", href: SOCIAL_LINKS.twitter },
    ],
  },
];

export default function Footer() {
  const rootRef = useRef<HTMLElement>(null);

  /* glitch pulse on the big footer logo */
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const ctx = gsap.context(() => {
      gsap.to(".footer-logo", {
        keyframes: [
          { skewX: 0, duration: 2.2 },
          { skewX: 6, duration: 0.06 },
          { skewX: -5, duration: 0.06 },
          { skewX: 0, duration: 0.06 },
        ],
        repeat: -1,
        repeatDelay: 3.5,
        ease: "none",
      });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  return (
    <footer ref={rootRef} className="mt-auto border-t border-white/10 bg-panel/40" aria-label="Footer">
      <div className="mx-auto max-w-7xl px-5 py-16 md:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          {/* brand block */}
          <div>
            <a href="#top" className="footer-logo inline-flex items-center gap-3" aria-label="Back to top">
              <BrandMark className="h-10 w-10" />
              <span className="font-display text-2xl font-bold tracking-[0.15em] text-white">
                ARMORED<span className="text-amber glow-amber">ARENA</span>
              </span>
            </a>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-steel">
              Next-gen tank combat in one Windows installer. Custom physics, air support and
              Nora — your tactical AI officer. Download once, deploy forever.
            </p>
            <div className="mt-6 flex gap-3">
              {[
                { icon: DiscordIcon, href: SOCIAL_LINKS.discord, label: "Discord" },
                { icon: XIcon, href: SOCIAL_LINKS.twitter, label: "X (Twitter)" },
                { icon: GithubIcon, href: SOCIAL_LINKS.github, label: "GitHub" },
                { icon: YoutubeIcon, href: SOCIAL_LINKS.youtube, label: "YouTube" },
              ].map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onMouseEnter={sfxHover}
                  onClick={sfxClick}
                  aria-label={s.label}
                  className="hud-frame flex h-11 w-11 items-center justify-center border border-white/10 text-steel transition-all hover:border-amber/60 hover:text-amber hover:shadow-[0_0_18px_rgba(255,178,30,0.3)] clip-notch-sm"
                >
                  <s.icon className="h-5 w-5" />
                </a>
              ))}
            </div>
          </div>

          {/* link columns */}
          {COLS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h3 className="font-hud text-xs font-semibold tracking-[0.4em] text-white/90">{col.title}</h3>
              <span className="mt-3 block h-px w-8 bg-amber/70" aria-hidden="true" />
              <ul className="mt-4 space-y-3">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      onMouseEnter={sfxHover}
                      onClick={sfxClick}
                      className="group inline-flex items-center gap-2 text-sm text-steel transition-colors hover:text-amber"
                      {...(l.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    >
                      <span className="h-px w-0 bg-amber transition-all duration-300 group-hover:w-3" aria-hidden="true" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      {/* bottom bar */}
      <div className="border-t border-white/8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 py-6 md:flex-row md:px-8">
          <p className="font-hud text-[10px] tracking-[0.3em] text-steel/70">
            © 2026 ARMORED ARENA · ALL SYSTEMS NOMINAL · CREATED BY <span className="text-amber">ARMORED ARENA STUDIO</span>
          </p>
          <p className="font-hud text-[10px] tracking-[0.3em] text-steel/50">
            POWERED BY THREE.JS · GSAP · WEBGL
          </p>
          <a
            href="#top"
            onMouseEnter={sfxHover}
            onClick={sfxClick}
            aria-label="Back to top"
            className="flex h-10 w-10 items-center justify-center border border-white/10 text-steel transition-all hover:border-amber hover:text-amber clip-notch-sm"
          >
            <ArrowUp className="h-4 w-4" />
          </a>
        </div>
      </div>
    </footer>
  );
}
