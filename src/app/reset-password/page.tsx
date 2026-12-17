import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import ResetPasswordExperience from "@/components/arena/ResetPasswordExperience";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/reset-password") },
  title: "Reset Passcode",
  description: "Set a new passcode for your Armored Arena account after a recovery email.",
};

export default function ResetPasswordPage() {
  return <ResetPasswordExperience />;
}
