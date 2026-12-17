import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import { Suspense } from "react";

import AuthLinkLanding from "@/components/arena/AuthLinkLanding";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/auth/confirm") },
  title: "Email Verification",
  description: "Confirm your Armored Arena enlistment.",
  robots: { index: false, follow: false },
};

export default function ConfirmEmailPage() {
  return (
    <Suspense
      fallback={<div className="min-h-screen bg-gunmetal" aria-hidden="true" />}
    >
      <AuthLinkLanding flow="verify" />
    </Suspense>
  );
}
