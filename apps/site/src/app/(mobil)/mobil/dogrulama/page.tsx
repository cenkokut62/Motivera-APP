import type { Metadata } from "next";
import { MobileTurnstile } from "./turnstile";

export const metadata: Metadata = {
  title: "Güvenlik doğrulaması · Motivera",
  robots: { index: false, follow: false },
};

/**
 * Turnstile for the mobile app (docs/mobile/README.md): the app opens this page in a WebView,
 * because the site key accepts only Motivera hostnames. The token goes back by postMessage.
 */
export default function MobileVerifyPage() {
  return <MobileTurnstile />;
}
