import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Veri İşleme Sözleşmesi · Motivera" };

export default function Page() {
  return <LegalDocument slug="veri-isleme-sozlesmesi" />;
}
