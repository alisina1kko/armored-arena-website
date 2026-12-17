import type { Metadata } from "next";

import Preloader from "@/components/arena/Preloader";
import Cursor from "@/components/arena/Cursor";
import Navbar from "@/components/arena/Navbar";
import Hero from "@/components/arena/Hero";
import Marquee from "@/components/arena/Marquee";
import Arsenal from "@/components/arena/Arsenal";
import Hangar from "@/components/arena/Hangar";
import NoraSection from "@/components/arena/NoraSection";
import Footer from "@/components/arena/Footer";
import { absoluteAsset, canonical } from "@/lib/seo";

/** Canonical URL of the landing page (origin + repository base path). */
export const metadata: Metadata = {
  alternates: { canonical: canonical("/") },
};

/** SEO: structured data for the game */
const gameJsonLd = {
  "@context": "https://schema.org",
  "@type": "VideoGame",
  name: "Armored Arena",
  description:
    "Fast-paced 3D multiplayer tank combat for Windows PC. Futuristic turrets, air support, custom physics and Nora, your tactical AI officer. Free DEMO.",
  genre: ["Action", "Arcade", "Vehicle Combat"],
  gamePlatform: "Windows PC",
  applicationCategory: "GameApplication",
  operatingSystem: "Windows 10 / 11 (64-bit)",
  playMode: ["SinglePlayer", "MultiPlayer"],
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  image: absoluteAsset("/images/og-cover.jpg"),
};

export default function Home() {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-gunmetal">
      <Preloader />
      <Cursor />
      <Navbar />

      <main>
        <Hero />
        <Marquee />
        <Arsenal />
        <Hangar />
        <NoraSection />
      </main>

      <Footer />

      {/* global film effects */}
      <div className="scan-bar" aria-hidden="true" />
      <div className="scanlines pointer-events-none fixed inset-0 z-[60] opacity-50" aria-hidden="true" />

      {/* structured data */}
      <script
        type="application/ld+json"
        // Escape `<` so a future edit to the static data can never close this
        // <script> tag early (the only intended innerHTML sink on the site).
        dangerouslySetInnerHTML={{ __html: JSON.stringify(gameJsonLd).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}
