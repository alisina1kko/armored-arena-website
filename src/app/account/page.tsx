import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import AccountExperience from "@/components/arena/AccountExperience";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/account") },
  title: "Account Terminal",
  description:
    "Manage your Armored Arena identity: display name, callsign and passcode — one central account for the website and the game.",
};

export default function AccountPage() {
  return <AccountExperience />;
}
