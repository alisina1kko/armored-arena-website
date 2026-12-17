import type { Metadata } from "next";
import { Suspense } from "react";

import { canonical } from "@/lib/seo";
import AuthorizeExperience from "@/components/arena/AuthorizeExperience";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/auth/authorize") },
  title: "Authorize Sign-In",
  description: "Authorize the Armored Arena desktop app to sign in to your account.",
  robots: { index: false, follow: false },
};

export default function AuthorizePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gunmetal" aria-hidden="true" />}>
      <AuthorizeExperience />
    </Suspense>
  );
}
