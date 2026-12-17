import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import { Suspense } from "react";
import LoginExperience from "@/components/arena/LoginExperience";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/login") },
  title: "Command Center — Log In / Enlist",
  description:
    "Log in to sync your hangar and progress, or enlist a new callsign and join the Arena. Nora is keeping your seat warm, Captain.",
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-gunmetal" />}>
      <LoginExperience />
    </Suspense>
  );
}
