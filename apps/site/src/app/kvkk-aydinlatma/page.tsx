import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "KVKK Aydınlatma Metni · Motivera" };

export default function Page() {
  return <LegalDocument slug="kvkk-aydinlatma" />;
}
