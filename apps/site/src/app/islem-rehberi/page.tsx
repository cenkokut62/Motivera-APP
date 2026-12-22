import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "İşlem Rehberi · Motivera" };

export default function Page() {
  return <LegalDocument slug="islem-rehberi" />;
}
