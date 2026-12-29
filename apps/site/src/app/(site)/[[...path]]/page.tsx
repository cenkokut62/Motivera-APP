import type { PublicPlan } from "@motivera/shared";
import type { Metadata } from "next";
import { loadPlans } from "../../../plans";
import { loadLegal } from "../../../legal/load";
import Site from "../../../mk/app";
import { LANGS, ROUTES, parse, path } from "../../../mk/i18n/core";
import { descriptionOf, titleOf } from "../../../mk/titles";

// Section pages of the home page: same content, so they point search engines at home.
const SECTIONS = ["ozellikler", "yolculuk", "roller"];

// Who the site belongs to, for search engines. No ratings until there are real ones.
const ORGANIZATION = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Motivera",
  legalName: "Cera Bilgi ve İletişim Hizmetleri Limited Şirketi",
  url: "https://motivera.app",
  logo: "https://motivera.app/motivera-logo-on-light.svg",
  email: "hello@motivera.app",
  telephone: "+908504500712",
  sameAs: [
    "https://www.linkedin.com/company/motiverapp/",
    "https://www.instagram.com/motiverapp/",
    "https://x.com/motiverapp",
  ],
};

export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.flatMap(([lang]) =>
    ["home", ...ROUTES].map((id) => ({ path: path(id, lang).split("/").filter(Boolean) })),
  );
}

type Props = { params: Promise<{ path?: string[] }> };
const at = async (params: Props["params"]) => parse(`/${((await params).path ?? []).join("/")}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await at(params);
  const canon = SECTIONS.includes(id) ? "home" : id;
  const description = descriptionOf(id, lang);
  return {
    title: titleOf(id, lang),
    description,
    alternates: {
      canonical: path(canon, lang),
      languages: Object.fromEntries(LANGS.map(([l]) => [l, path(canon, l)])),
    },
    openGraph: {
      type: "website",
      siteName: "Motivera",
      url: path(canon, lang),
      title: titleOf(id, lang),
      description,
    },
  };
}

export default async function Page({ params }: Props) {
  const { lang, id } = await at(params);
  const plans: PublicPlan[] = await loadPlans();
  return (
    <>
      {id === "home" && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(ORGANIZATION) }}
        />
      )}
      <Site
        lang={lang}
        id={id}
        plans={plans}
        legal={id.startsWith("y/") ? loadLegal(id.slice(2), lang) : undefined}
      />
    </>
  );
}
