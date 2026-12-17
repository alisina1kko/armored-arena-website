import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import { Suspense } from "react";

import AuthLinkLanding from "@/components/arena/AuthLinkLanding";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/auth/recovery") },
  title: "Password Recovery",
  description: "Open a single-use recovery session for your Armored Arena account.",
  robots: { index: false, follow: false },
};

export default function RecoveryLinkPage() {
  return (
    <Suspense
      fallback={<div className="min-h-screen bg-gunmetal" aria-hidden="true" />}
    >
      <AuthLinkLanding flow="recovery" />
    </Suspense>
  );
}
