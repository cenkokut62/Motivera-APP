import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Güvenlik Açığı Bildirimi · Motivera" };

export default function Page() {
  return <LegalDocument slug="guvenlik" />;
}
