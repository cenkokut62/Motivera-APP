import type { Metadata } from "next";
import { LegalDocument } from "../../legal/legal-document";

export const metadata: Metadata = { title: "Güven Merkezi · Motivera" };

export default function Page() {
  return <LegalDocument slug="guven-merkezi" />;
}
