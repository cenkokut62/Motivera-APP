// What the setup wizard reads and writes. Every step saves through the same tables and rules as
// the page that owns it, and can be run again without making duplicates.
import {
  type TenantProfileFields,
  legalDefaults,
  legalTemplate,
  offeredTemplate,
  templateFeature,
} from "@motivera/shared";
import { t } from "@motivera/ui/i18n";
import { formatPhone } from "@motivera/ui";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ACCOUNT_ERRORS, accountPost } from "./account-notice";
import { type WeekForm, formToWeek, weekError, weekToForm } from "./calendar-week";
import { fitLogo, saveLogo } from "./company-page";
import { loadEmployees } from "./employees";
import { fillPlaceholders, placeholders } from "./legal-fill";
import { COMMON_DEPARTMENTS } from "./org-dialogs";
import { dropOptional, newWeek, same } from "./setup-wizard-steps";

export interface Template {
  key: string;
  name: string;
  policy_template_key: string | null;
  definition: unknown;
}

export interface WizardData {
  logoPath: string | null;
  owner: { id: string; hired: string; verified: boolean } | null;
  org: Awaited<ReturnType<typeof loadEmployees>>["org"];
  rows: Awaited<ReturnType<typeof loadEmployees>>["rows"];
  suggested: readonly string[];
  calendar: { id: string; week: WeekForm } | null;
  unnotified: number;
  legal: { version: number; body: string } | null;
  company: Partial<TenantProfileFields>;
  templates: Template[];
  policies: ReadonlySet<string>;
  flows: { id: string; name: string; published: boolean }[];
}

/** A failed read or write, said in the screen's words; RLS refusals change no row and no error. */
function must<T>(r: { data: T | null; error: unknown }): T {
  if (r.error || r.data === null || (Array.isArray(r.data) && !r.data.length))
    throw new Error(t("Kaydedilemedi. Bilgileri ve yetkinizi kontrol edip tekrar deneyin."));
  return r.data;
}

function read<T>(r: { data: T | null; error: unknown }): T {
  if (r.error) throw r.error;
  return r.data as T;
}

const withPhone = (c?: Partial<TenantProfileFields>) =>
  c ? { ...c, phone: formatPhone(c.phone) || null } : {};

export async function loadWizard(panel: PanelState): Promise<WizardData> {
  const id = panel.tenantId;
  const [profile, owner, people, calendars, unnotified, legal, templates, policies, versions] =
    await Promise.all([
      supabase.from("tenant_profiles").select("*").eq("tenant_id", id),
      supabase
        .from("employees")
        .select("id, hire_date, hire_date_verified")
        .eq("tenant_id", id)
        .eq("user_id", panel.userId),
      loadEmployees(id, false),
      supabase.from("work_calendars").select("id, week").eq("tenant_id", id).eq("is_default", true),
      supabase.rpc("unnotified_account_count", { p_tenant_id: id }),
      supabase
        .from("tenant_legal_texts")
        .select("version, body")
        .eq("tenant_id", id)
        .eq("kind", "privacy_notice")
        .order("version", { ascending: false })
        .limit(1),
      supabase
        .from("flow_templates")
        .select("key, name, policy_template_key, definition, hidden, sectors")
        .order("sort"),
      supabase
        .from("policies")
        .select("template_key, policy_versions!inner(status)")
        .eq("tenant_id", id)
        .eq("policy_versions.status", "published"),
      supabase
        .from("flows")
        .select("id, name, flow_versions(status)")
        .eq("tenant_id", id)
        .is("archived_at", null),
    ]);
  const sector = read(profile)?.[0]?.sector as string | null | undefined;
  const list = sector
    ? read(await supabase.from("sector_departments").select("names").eq("sector", sector))
    : null;
  const me = read(owner)?.[0];
  const calendar = read(calendars)?.[0];
  return {
    logoPath: (read(profile)?.[0]?.logo_path as string | null) ?? null,
    owner: me
      ? { id: me.id, hired: me.hire_date as string, verified: me.hire_date_verified as boolean }
      : null,
    org: people.org,
    rows: people.rows,
    suggested: (list?.[0]?.names as string[] | undefined) ?? COMMON_DEPARTMENTS,
    calendar: calendar ? { id: calendar.id, week: weekToForm(calendar.week as never) } : null,
    unnotified: (unnotified.data as number | null) ?? 0,
    legal: (read(legal)?.[0] as WizardData["legal"]) ?? null,
    company: withPhone(read(profile)?.[0] as Partial<TenantProfileFields> | undefined),
    templates: (read(templates) ?? []).filter(
      (x) =>
        offeredTemplate(x, sector) &&
        panel.features.has(templateFeature(x.policy_template_key as string | null)),
    ) as Template[],
    policies: new Set((read(policies) ?? []).map((p) => p.template_key as string)),
    flows: (read(versions) ?? []).map((f) => ({
      id: f.id as string,
      name: f.name as string,
      published: (f.flow_versions as { status: string }[]).some((v) => v.status === "published"),
    })),
  };
}

export async function saveFirm(
  panel: PanelState,
  data: WizardData,
  draft: { name: string; hired: string; logo: File | null },
) {
  const name = draft.name.trim();
  if (!name || name.length > 100) throw new Error(t("Firmanızın adını yazın"));
  if (name !== panel.tenantName) {
    must(await supabase.from("tenants").update({ name }).eq("id", panel.tenantId).select("id"));
    panel.refresh();
  }
  if (draft.logo)
    try {
      await saveLogo(panel.tenantId, await fitLogo(draft.logo), data.logoPath);
    } catch {
      throw new Error(t("Logo yüklenemedi. Başka bir görsel deneyin."));
    }
  const me = data.owner;
  if (me && draft.hired && (draft.hired !== me.hired || !me.verified))
    must(
      await supabase
        .from("employees")
        .update({ hire_date: draft.hired, hire_date_verified: true })
        .eq("id", me.id)
        .select("id"),
    );
}

/** Adds the picked departments that are missing; a card needs a position, so each gets one. */
export async function saveDepartments(panel: PanelState, data: WizardData, picked: string[]) {
  if (!picked.length && !data.org.departments.length)
    throw new Error(t("En az bir departman seçin ya da yazın"));
  // With no position anywhere no card can be made, so the departments already there get one too.
  const none = !data.org.positions.length;
  if (!picked.length && !none) return;
  let organizationId = data.org.organizations[0]?.id;
  organizationId ??= must<{ id: string }>(
    await supabase
      .from("organizations")
      .insert({ tenant_id: panel.tenantId, name: panel.tenantName })
      .select("id")
      .single(),
  ).id;
  const existing = data.org.departments.filter((d) => none || picked.some((p) => same(p, d.name)));
  const missing = picked.filter((p) => !data.org.departments.some((d) => same(p, d.name)));
  const made = missing.length
    ? must(
        await supabase
          .from("departments")
          .insert(missing.map((name) => ({ name, organization_id: organizationId })))
          .select("id"),
      )
    : [];
  // Also the ones a failed earlier try left without a position.
  const bare = [...existing, ...made].filter(
    (d) => !data.org.positions.some((p) => p.department_id === d.id),
  );
  if (bare.length)
    must(
      await supabase
        .from("positions")
        .insert(bare.map((d) => ({ department_id: d.id, name: "Çalışan" }))) // i18n-stored
        .select("id"),
    );
}

export async function saveCalendar(
  panel: PanelState,
  data: WizardData,
  form: WeekForm,
  touched: boolean,
) {
  if (data.calendar && !touched) return;
  const bad = weekError(form);
  if (bad) throw new Error(bad);
  const week = formToWeek(form);
  must(
    data.calendar
      ? await supabase
          .from("work_calendars")
          .update({ week })
          .eq("id", data.calendar.id)
          .select("id")
      : await supabase
          .from("work_calendars")
          .insert({ tenant_id: panel.tenantId, name: "Genel takvim", week, is_default: true }) // i18n-stored
          .select("id"),
  );
}

export async function sendNotices(panel: PanelState) {
  const { status, data } = await accountPost<{ sent?: number; send_failed?: number }>(
    `/v1/tenants/${encodeURIComponent(panel.slug)}/account-notices`,
  );
  if (data.sent === undefined || data.send_failed)
    throw new Error(ACCOUNT_ERRORS[String(status)] ?? t("Bildirimler gönderilemedi"));
}

export const legalDraft = (
  tenantName: string,
  company: Partial<TenantProfileFields>,
  values: Record<string, string>,
) => {
  const base = legalTemplate("privacy_notice", tenantName, company);
  const filled = { ...legalDefaults(company), ...values };
  return { fields: placeholders(base), body: dropOptional(fillPlaceholders(base, filled)) };
};

/** Publishes only a first text: each publish is a new version the staff must accept again. */
export async function saveLegal(
  panel: PanelState,
  data: WizardData,
  values: Record<string, string>,
  accepted: boolean,
) {
  if (data.legal) return;
  const { body } = legalDraft(panel.tenantName, data.company, values);
  if (placeholders(body).length) throw new Error(t("Metindeki boş alanları doldurun"));
  if (!accepted) throw new Error(t("Yayınlamak için metni okuduğunuzu işaretleyin ya da atlayın"));
  const { error } = await supabase.rpc("publish_legal_text", {
    p_tenant_id: panel.tenantId,
    p_kind: "privacy_notice",
    p_body: body,
  });
  if (error) throw new Error(t("Yayınlanamadı. Tekrar deneyin."));
}

export async function publishTemplate(panel: PanelState, data: WizardData, key: string) {
  const template = data.templates.find((x) => x.key === key);
  if (!template) {
    if (data.flows.some((f) => f.published)) return;
    throw new Error(t("Bir akış seçin ya da atlayın"));
  }
  // A flow left as a draft by an earlier try is published, not made twice.
  const named = await supabase
    .from("flows")
    .select("id")
    .eq("tenant_id", panel.tenantId)
    .eq("name", template.name);
  let flowId = read(named)?.[0]?.id as string | undefined;
  if (!flowId) {
    const made = await supabase.rpc("create_flow_from_template", {
      p_tenant_id: panel.tenantId,
      p_template: template.key,
      p_name: template.name,
    });
    if (made.error) throw new Error(made.error.message);
    flowId = made.data as string;
  }
  const versions = read(
    await supabase.from("flow_versions").select("id, status").eq("flow_id", flowId),
  );
  if (versions?.some((v) => v.status === "published")) return;
  const draft = versions?.find((v) => v.status === "draft");
  if (!draft) throw new Error(t("Yayınlanamadı. Tekrar deneyin."));
  const { error } = await supabase.rpc("publish_flow_version", { p_version_id: draft.id });
  if (error) throw new Error(error.message);
}

export const startWeek = (data: WizardData) => data.calendar?.week ?? newWeek();
