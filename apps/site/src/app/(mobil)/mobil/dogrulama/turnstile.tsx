"use client";

import { useEffect, useRef } from "react";
// Types `window.turnstile`.
import type {} from "@motivera/ui";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

/** Messages: {type:"token", token} · {type:"expired"} · {type:"error", code}. */
function send(message: object) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

export function MobileTurnstile() {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let id: string | undefined;
    const render = () => {
      if (!window.turnstile || !box.current || id) return;
      const params = new URLSearchParams(location.search);
      const theme = params.get("tema") === "koyu" ? "dark" : "light";
      const dil = params.get("dil") ?? "";
      document.documentElement.dataset.theme = theme;
      id = window.turnstile.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY,
        language: ["en", "de", "fr", "es"].includes(dil) ? dil : "tr",
        theme,
        callback: (token: string) => send({ type: "token", token }),
        "expired-callback": () => send({ type: "expired" }),
        "error-callback": (code: string) => send({ type: "error", code }),
      });
    };
    if (window.turnstile) return render();
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = render;
    document.head.appendChild(script);
  }, []);

  // Covers the site footer: the WebView shows only the widget.
  return (
    <main className="fixed inset-0 z-50 grid place-items-center bg-background">
      <div ref={box} aria-label="Güvenlik doğrulaması" />
    </main>
  );
}
