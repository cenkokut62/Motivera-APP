import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Çerez Politikası · Motivera" };

export default function Page() {
  return <LegalDocument slug="cerez-politikasi" />;
}
