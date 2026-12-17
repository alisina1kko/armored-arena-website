import type { Metadata, Viewport } from "next";
import { Rajdhani, Chakra_Petch, Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { asset } from "@/lib/asset";
import { SITE_ORIGIN, SITE_URL, absoluteAsset } from "@/lib/seo";

/* ---- Typography ---------------------------------------------------- */
const rajdhani = Rajdhani({
  variable: "--font-rajdhani",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const chakra = Chakra_Petch({
  variable: "--font-chakra",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

/* ---- SEO / Open Graph ---------------------------------------------- */
/**
 * `metadataBase` must be an ORIGIN, not an origin+sub-path.
 *
 * When it carried the Pages sub-path, `asset()` (which already prefixes the
 * base path) was appended to it and social images came out as
 * `…/armored-arena/armored-arena/images/og-cover.jpg` — a 404. `lib/seo.ts`
 * splits the origin out and builds absolute URLs exactly once, for both root
 * and sub-path deployments.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "ARMORED ARENA — Next-Gen Tank Combat · Free Windows Download",
    template: "%s | ARMORED ARENA",
  },
  description:
    "Armored Arena is a fast-paced 3D tank combat game for Windows PC. Futuristic turrets, air support, custom physics and Nora — your tactical AI officer. Download the free DEMO and deploy.",
  keywords: [
    "tank game",
    "tank game download",
    "windows tank game",
    "pc tank game",
    "3D tank combat",
    "armored arena",
    "free tank game",
    "tank battle game",
  ],
  authors: [{ name: "Armored Arena Studio" }],
  creator: "Armored Arena Studio",
  icons: {
    icon: [{ url: asset("/icon.svg"), type: "image/svg+xml" }],
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "ARMORED ARENA",
    title: "ARMORED ARENA — Next-Gen Tank Combat",
    description:
      "Fast-paced 3D tank combat for Windows PC. 10+ futuristic turrets, air support, custom physics and Nora, your tactical AI. Download the free installer and deploy.",
    images: [
      {
        url: absoluteAsset("/images/og-cover.jpg"),
        width: 1200,
        height: 630,
        alt: "Armored Arena key art — Nora and her teal battle tank at the industrial docks",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ARMORED ARENA — Next-Gen Tank Combat",
    description:
      "Fast-paced 3D tank combat for Windows PC. Download the free installer and deploy with Nora, your tactical AI officer.",
    images: [absoluteAsset("/images/og-cover.jpg")],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${rajdhani.variable} ${chakra.variable} ${inter.variable} antialiased bg-gunmetal text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
