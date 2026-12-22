import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Teslimat ve İade Koşulları · Motivera" };

export default function Page() {
  return <LegalDocument slug="teslimat-iade" />;
}
