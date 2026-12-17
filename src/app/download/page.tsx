import type { Metadata } from "next";

import { canonical } from "@/lib/seo";
import DownloadExperience from "@/components/arena/DownloadExperience";

export const metadata: Metadata = {
  alternates: { canonical: canonical("/download") },
  title: "Download DEMO — Windows Installer",
  description:
    "Armored Arena DEMO — download the free Windows installer. A verified Armored Arena account is required to deploy.",
};

export default function DownloadPage() {
  return <DownloadExperience />;
}
