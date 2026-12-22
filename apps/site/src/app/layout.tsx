import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Motivera",
  description: "İzin, avans, talep ve onay süreçlerini kâğıttan kurtaran İK platformu.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>
        {children}
        <footer className="border-t border-border">
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-sm text-foreground-muted sm:flex-row sm:items-center sm:justify-between">
            <p>© 2026 Cera Bilgi ve İletişim Hizmetleri Ltd. Şti.</p>
            <nav aria-label="Yasal" className="flex flex-wrap gap-x-6 gap-y-2">
              <a href="/kullanim-kosullari" className="hover:text-foreground">
                Kullanım Koşulları
              </a>
              <a href="/kvkk-aydinlatma" className="hover:text-foreground">
                KVKK Aydınlatma Metni
              </a>
              <a href="/cerez-politikasi" className="hover:text-foreground">
                Çerez Politikası
              </a>
              <a href="/gizlilik-politikasi" className="hover:text-foreground">
                Gizlilik Politikası
              </a>
              <a href="/veri-isleme-sozlesmesi" className="hover:text-foreground">
                Veri İşleme Sözleşmesi
              </a>
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
