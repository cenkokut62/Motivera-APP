import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Mesafeli Satış Sözleşmesi · Motivera" };

export default function Page() {
  return <LegalDocument slug="mesafeli-satis-sozlesmesi" />;
}
