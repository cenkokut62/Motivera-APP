import type { ReactNode } from "react";
import "../globals.css";

/** Its own root: the mobile app opens these pages in a WebView, without the site's header or styles. */
export default function MobileLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
