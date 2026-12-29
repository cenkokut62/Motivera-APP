import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../shadcn.css";
import "../../../mk/style.css";
import "../../../mk/scenes/scene.css";
import { parse } from "../../../mk/i18n/core";

export const metadata: Metadata = {
  metadataBase: new URL("https://motivera.app"),
  // Search Console ownership of https://motivera.app/ (public by design).
  verification: { google: "hUCJPcw0e8XleIGrCMYm5VY0fpAQvDK2ZxAsIewNlnM" },
  icons: { icon: "/assets/motivera-emblem.svg" },
};

// Before first paint, so a dark reader never sees a light flash.
const THEME = `document.documentElement.classList.toggle("dark",(localStorage.getItem("motivera-theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"))==="dark")`;

export default async function SiteLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ path?: string[] }>;
}) {
  const { lang } = parse(`/${((await params).path ?? []).join("/")}`);
  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
