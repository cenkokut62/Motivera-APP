import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Hesap Silme · Motivera" };

export default function Page() {
  return <LegalDocument slug="hesap-silme" />;
}
