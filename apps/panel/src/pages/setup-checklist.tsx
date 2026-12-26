import { t } from "@motivera/ui/i18n";
import type { PermissionKey } from "@motivera/shared";
import { Button, SidebarPanel, buttonVariants, cn, toast } from "@motivera/ui";
import { ArrowRight, Check, ChevronRight } from "@motivera/ui/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

export type SetupStepKey =
  | "profile"
  | "organization"
  | "hire_date"
  | "calendar"
  | "roles"
  | "employees"
  | "legal_texts"
  | "policies"
  | "flows";

/** Each step's done flag comes from the firm's data (setup_steps, PR U3). */
export interface Setup {
  steps: { key: SetupStepKey; done: boolean }[];
  doneCount: number;
  /** The owner put the list away. */
  hidden: boolean;
  reload: () => Promise<void>;
  setHidden: (hidden: boolean) => Promise<void>;
}

const STEPS: {
  key: SetupStepKey;
  title: string;
  body: string;
  to: string;
  /** Who can do the step; others see who does it. */
  permission: PermissionKey;
}[] = [
  {
    key: "profile",
    title: t("Firma profilinizi doldurun"),
    body: t(
      "Logonuzu yükleyin; unvan, vergi ve iletişim bilgilerinizi girin. Unvan girilince adım tamamlanır.",
    ),
    to: "firma",
    permission: "settings.edit",
  },
  {
    key: "organization",
    title: t("Organizasyonu kurun"),
    body: t(
      "Şirketlerinizi, departmanları ve pozisyonları ekleyin. Her personel bir pozisyona bağlanır.",
    ),
    to: "organizasyon",
    permission: "org.edit",
  },
  {
    key: "hire_date",
    title: t("İşe giriş tarihinizi doğrulayın"),
    body: t("Kartınıza kayıt günü yazıldı. Kartınızı açıp doğru tarihi girin ya da doğrulayın."),
    to: "personel",
    permission: "employees.edit",
  },
  {
    key: "calendar",
    title: t("Çalışma takvimini belirleyin"),
    body: t(
      "Hafta içi çalışma saatlerini girin; izin günleri ve akış süreleri buna göre hesaplanır.",
    ),
    to: "takvim",
    permission: "calendars.manage",
  },
  {
    key: "roles",
    title: t("Rolleri belirleyin"),
    body: t(
      "İnsan Kaynakları, yönetici gibi roller oluşturup kimin neyi göreceğini ve yöneteceğini seçin.",
    ),
    to: "roller",
    permission: "roles.create",
  },
  {
    key: "employees",
    title: t("Personelinizi ekleyin"),
    body: t(
      "Tek tek ya da Excel'den toplu ekleyin. Her personel mobil uygulamaya kendi telefonuyla girer.",
    ),
    to: "personel",
    permission: "employees.create",
  },
  {
    key: "legal_texts",
    title: t("Aydınlatma metnini yayınlayın"),
    body: t(
      "Çalışanlarınız uygulamaya ilk girişte firmanızın KVKK aydınlatma metnini okur ve onaylar.",
    ),
    to: "yasal-metinler",
    permission: "settings.edit",
  },
  {
    key: "policies",
    title: t("İlk yönetmeliğinizi yayınlayın"),
    body: t(
      "Hazır Avans Yönetmeliği şablonuyla başlayın; değerleri firmanıza göre değiştirip yayınlayın.",
    ),
    to: "yonetmelikler",
    permission: "policies.manage",
  },
  {
    key: "flows",
    title: t("İlk akışınızı yayınlayın"),
    body: t("Hazır bir şablonu seçin; talep ve onay yolu o andan itibaren çalışır."),
    to: "akislar",
    permission: "flows.manage",
  },
];

/**
 * The firm's setup while steps are left; null when it is finished, still loading or cannot be read.
 * Read again on every page change: most steps are finished on their own page.
 */
export function useSetup(panel: PanelState, path: string): Setup | null {
  const { tenantId, revision } = panel;
  const [state, setState] = useState<{
    tenantId: string;
    done: Partial<Record<SetupStepKey, boolean>>;
    hidden: boolean;
  }>();
  const finishedFor = useRef("");
  const load = useCallback(async () => {
    const [steps, tenant] = await Promise.all([
      supabase.rpc("setup_steps", { p_tenant_id: tenantId }),
      supabase.from("tenants").select("setup_hidden_at").eq("id", tenantId).single(),
    ]);
    // A lost connection keeps the last answer.
    if (steps.error || tenant.error) return;
    const rows = steps.data as { step: SetupStepKey; done: boolean }[];
    if (rows.every((s) => s.done)) finishedFor.current = `${tenantId}:${revision}`;
    setState({
      tenantId,
      done: Object.fromEntries(rows.map((s) => [s.step, s.done])),
      hidden: tenant.data.setup_hidden_at !== null,
    });
  }, [tenantId, revision]);
  useEffect(() => {
    if (finishedFor.current !== `${tenantId}:${revision}`) void load();
  }, [load, tenantId, revision, path]);
  const setHidden = useCallback(
    async (hidden: boolean) => {
      const { error } = await supabase.rpc("set_setup_hidden", {
        p_tenant_id: tenantId,
        p_hidden: hidden,
      });
      if (error) toast.error(t("Değiştirilemedi. Tekrar deneyin."));
      else await load();
    },
    [tenantId, load],
  );

  if (panel.locked || state?.tenantId !== tenantId) return null;
  // The database leaves out steps of modules the package lacks.
  const steps = STEPS.filter((s) => s.key in state.done).map((s) => ({
    key: s.key,
    done: state.done[s.key] === true,
  }));
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;
  return { steps, doneCount, hidden: state.hidden, reload: load, setHidden };
}

/** Share done as a ring; `label` stands in the middle. Decorative. */
export function Ring({
  value,
  max,
  label = `${value}/${max}`,
  className = "size-9",
  stroke = "stroke-ink",
}: {
  value: number;
  max: number;
  label?: string;
  className?: string;
  stroke?: string;
}) {
  return (
    <span aria-hidden className={cn("relative grid shrink-0 place-items-center", className)}>
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" fill="none" strokeWidth={3}>
        <circle cx={18} cy={18} r={16} className="stroke-foreground/12" />
        {value > 0 && (
          <circle
            cx={18}
            cy={18}
            r={16}
            pathLength={max}
            strokeDasharray={`${value} ${max}`}
            className={cn("transition-[stroke-dasharray] duration-300", stroke)}
          />
        )}
      </svg>
      <span className="text-[0.6875rem] font-semibold tabular-nums">{label}</span>
    </span>
  );
}

/** "Firmanızı kurun" at the bottom of the menu; the steps open beside it. */
export function SetupPanel({ panel, setup }: { panel: PanelState; setup: Setup }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { steps, doneCount } = setup;
  const rows = STEPS.flatMap((s) => {
    const step = steps.find((x) => x.key === s.key);
    return step ? [{ ...s, done: step.done, can: panel.permissions.has(s.permission) }] : [];
  });
  const next = rows.find((s) => !s.done && s.can);

  async function hide() {
    setBusy(true);
    await setup.setHidden(true);
    setBusy(false);
  }

  return (
    <SidebarPanel
      title={t("Firmanızı kurun")}
      detail={t("{count} adım kaldı", { count: steps.length - doneCount })}
      mark={<Ring value={doneCount} max={steps.length} />}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void setup.reload();
      }}
    >
      <div className="flex flex-col gap-1 border-b border-border px-4 pt-4 pb-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-heading text-base font-semibold">{t("Firmanızı kurun")}</h2>
          <span className="text-[0.8125rem] text-foreground-muted tabular-nums">
            {t("{done}/{total} adım", { done: doneCount, total: steps.length })}
          </span>
        </div>
        <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
          {t("Adımlar bitince paneliniz ve ekibinizin mobil uygulaması kullanıma hazır olur.")}
        </p>
      </div>
      {panel.isOwner && (
        <Link
          to={`/${panel.slug}/kurulum`}
          onClick={() => setOpen(false)}
          className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mx-4 mt-3")}
        >
          {t("Kurulum sihirbazını aç")}
        </Link>
      )}
      <ol className="flex flex-col p-1.5">
        {rows.map((s, i) => {
          const current = s === next;
          const inner = (
            <>
              <span
                aria-hidden
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
                  s.done
                    ? "bg-primary text-on-primary"
                    : current
                      ? "ring-2 ring-primary"
                      : "text-foreground-muted ring-1 ring-border-strong",
                )}
              >
                {s.done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn("text-sm font-medium", s.done && "text-foreground-muted")}>
                  {s.title}
                  {s.done && <span className="sr-only"> {t("(tamamlandı)")}</span>}
                </span>
                {!s.done && (
                  <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                    {s.can ? s.body : t("Bu adımı yetkili kişi yapar.")}
                  </span>
                )}
                {current && (
                  <span className={cn(buttonVariants({ size: "sm" }), "mt-2 self-start")}>
                    {t("Başla")}
                    <ArrowRight />
                  </span>
                )}
              </span>
              {s.can && !current && (
                <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-foreground-muted" />
              )}
            </>
          );
          const row = "flex items-start gap-3 rounded-control px-2.5 py-2.5";
          return (
            <li key={s.key} aria-current={current ? "step" : undefined}>
              {s.can ? (
                <Link
                  to={`/${panel.slug}/${s.to}`}
                  onClick={() => setOpen(false)}
                  className={cn(
                    row,
                    "transition-colors duration-(--duration-micro) hover:bg-foreground/[0.05]",
                  )}
                >
                  {inner}
                </Link>
              ) : (
                <div className={row}>{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
      {panel.isOwner && (
        <div className="flex items-center justify-between gap-3 border-t border-border py-2 pr-2 pl-4">
          <span className="text-xs text-foreground-muted">
            {t("Firma menüsünden yeniden açabilirsiniz.")}
          </span>
          <Button variant="ghost" size="sm" className="shrink-0" disabled={busy} onClick={hide}>
            {t("Listeyi gizle")}
          </Button>
        </div>
      )}
    </SidebarPanel>
  );
}
