import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const DESCRIPTION = "İzin, avans, talep ve onay süreçlerini kâğıttan kurtaran İK platformu.";

export const metadata: Metadata = {
  metadataBase: new URL("https://motivera.app"),
  title: "Motivera",
  description: DESCRIPTION,
  // Search Console ownership of https://motivera.app/ (public by design).
  verification: { google: "hUCJPcw0e8XleIGrCMYm5VY0fpAQvDK2ZxAsIewNlnM" },
  // "./" is each page's own address.
  alternates: { canonical: "./" },
  openGraph: {
    type: "website",
    locale: "tr_TR",
    siteName: "Motivera",
    url: "./",
    description: DESCRIPTION,
  },
};

// "İletişim" and "İşlem rehberi" must stay reachable from the home page under these exact names
// (e-commerce regulation of 29.12.2022, art. 5 and 7).
const FOOTER: { title: string; links: [href: string, label: string][] }[] = [
  {
    title: "Kişisel veriler",
    links: [
      ["/kvkk-aydinlatma", "KVKK Aydınlatma Metni"],
      ["/gizlilik-politikasi", "Gizlilik Politikası"],
      ["/cerez-politikasi", "Çerez Politikası"],
      ["/veri-isleme-sozlesmesi", "Veri İşleme Sözleşmesi"],
      ["/hesap-silme", "Hesap Silme"],
    ],
  },
  {
    title: "Koşullar",
    links: [
      ["/kullanim-kosullari", "Kullanım Koşulları"],
      ["/mesafeli-satis-sozlesmesi", "Mesafeli Satış Sözleşmesi"],
      ["/teslimat-iade", "Teslimat ve İade"],
      ["/islem-rehberi", "İşlem Rehberi"],
    ],
  },
  {
    title: "Şirket ve güven",
    links: [
      ["/iletisim", "İletişim"],
      ["/guven-merkezi", "Güven Merkezi"],
      ["/guvenlik", "Güvenlik Açığı Bildirimi"],
    ],
  },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>
        {children}
        <footer className="border-t border-border">
          <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 text-sm text-foreground-muted sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
            <p>© 2026 Cera Bilgi ve İletişim Hizmetleri Ltd. Şti.</p>
            {FOOTER.map((group) => (
              <nav key={group.title} aria-label={group.title} className="flex flex-col gap-1">
                <p className="mb-1 font-semibold text-foreground">{group.title}</p>
                {group.links.map(([href, label]) => (
                  <a key={href} href={href} className="py-1 hover:text-foreground">
                    {label}
                  </a>
                ))}
              </nav>
            ))}
          </div>
        </footer>
      </body>
    </html>
  );
}
