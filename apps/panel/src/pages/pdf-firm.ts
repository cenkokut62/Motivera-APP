import { logoUrl } from "../lib/tenant";
import { supabase } from "../lib/supabase";
import { pictureDataUrl } from "./document-pdf";
import { DEFAULT_STYLE, type DocStyle, type Frame } from "./pdf-frame";

const COLUMNS = Object.keys(DEFAULT_STYLE).join(", ");

/** The firm's style, details and logo, as a PDF needs them. */
export async function loadFrame(tenantId: string, firm: string): Promise<Frame> {
  const [style, profile] = await Promise.all([
    supabase
      .from("tenant_document_styles")
      .select(COLUMNS)
      .eq("tenant_id", tenantId)
      .maybeSingle<DocStyle>(),
    supabase
      .from("tenant_profiles")
      .select(
        "logo_path, legal_name, address, district, province, phone, email, website, tax_office, tax_no, mersis_no",
      )
      .eq("tenant_id", tenantId)
      .maybeSingle(),
  ]);
  // A missing style is the default one; a failed read must not quietly print without the firm's choices.
  if (style.error) throw style.error;
  if (profile.error) throw profile.error;
  const p = profile.data;
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

  let logo: string | undefined;
  try {
    const url = await logoUrl(p?.logo_path);
    if (url) logo = await pictureDataUrl(await (await fetch(url)).blob(), 512);
  } catch {
    // Without the logo the letterhead shows the firm's name.
  }

  return {
    style: style.data ?? DEFAULT_STYLE,
    firm,
    legalName: p?.legal_name ?? undefined,
    logo,
    details: [
      join(p?.address, [p?.district, p?.province].filter(Boolean).join(" / ")),
      join(p?.phone, p?.email, p?.website),
      join(
        p?.tax_no && `${p.tax_office ?? ""} V.D. ${p.tax_no}`.trim() /* i18n-stored */,
        p?.mersis_no && `MERSİS ${p.mersis_no}` /* i18n-stored */,
      ),
    ].filter(Boolean),
  };
}
