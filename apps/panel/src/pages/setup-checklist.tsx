import type { PermissionKey } from "@motivera/shared";
import { Button, cn, toast } from "@motivera/ui";
import { ArrowRight, Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

export type SetupStepKey =
  "profile" | "organization" | "roles" | "employees" | "legal_texts" | "policies";

/** Each step's done flag comes from the firm's data (setup_steps, PR U3). */
export interface SetupState {
  done: Partial<Record<SetupStepKey, boolean>>;
  hiddenAt: string | null;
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
    title: "Firma profilinizi doldurun",
    body: "Logonuzu yükleyin; unvan, vergi ve iletişim bilgilerinizi girin. Unvan girilince adım tamamlanır.",
    to: "firma",
    permission: "settings.edit",
  },
  {
    key: "organization",
    title: "Organizasyonu kurun",
    body: "Şirketlerinizi, departmanları ve pozisyonları ekleyin. Her personel bir pozisyona bağlanır.",
    to: "organizasyon",
    permission: "org.edit",
  },
  {
    key: "roles",
    title: "Rolleri belirleyin",
    body: "İnsan Kaynakları, yönetici gibi roller oluşturup kimin neyi göreceğini ve yöneteceğini seçin.",
    to: "roller",
    permission: "roles.create",
  },
  {
    key: "employees",
    title: "Personelinizi ekleyin",
    body: "Tek tek ya da Excel'den toplu ekleyin. Her personel mobil uygulamaya kendi telefonuyla girer.",
    to: "personel",
    permission: "employees.create",
  },
  {
    key: "legal_texts",
    title: "Aydınlatma metnini yayınlayın",
    body: "Çalışanlarınız uygulamaya ilk girişte firmanızın KVKK aydınlatma metnini okur ve onaylar.",
    to: "yasal-metinler",
    permission: "settings.edit",
  },
  {
    key: "policies",
    title: "İlk yönetmeliğinizi yayınlayın",
    body: "Hazır Avans Yönetmeliği şablonuyla başlayın; değerleri firmanıza göre değiştirip yayınlayın.",
    to: "yonetmelikler",
    permission: "policies.manage",
  },
];

/** Loads the steps; null while loading or when the person cannot read them. */
export function useSetupState(panel: PanelState) {
  const [state, setState] = useState<SetupState | null>(null);
  const load = useCallback(async () => {
    const [steps, tenant] = await Promise.all([
      supabase.rpc("setup_steps", { p_tenant_id: panel.tenantId }),
      supabase.from("tenants").select("setup_hidden_at").eq("id", panel.tenantId).single(),
    ]);
    if (steps.error || tenant.error) return setState(null);
    setState({
      done: Object.fromEntries(
        (steps.data as { step: SetupStepKey; done: boolean }[]).map((s) => [s.step, s.done]),
      ),
      hiddenAt: tenant.data.setup_hidden_at as string | null,
    });
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);
  const setHidden = useCallback(
    async (hidden: boolean) => {
      const { error } = await supabase.rpc("set_setup_hidden", {
        p_tenant_id: panel.tenantId,
        p_hidden: hidden,
      });
      if (!error) await load();
      return !error;
    },
    [panel.tenantId, load],
  );
  return { state, setHidden };
}

export function SetupChecklist({
  panel,
  state,
  onSetHidden,
}: {
  panel: PanelState;
  state: SetupState;
  /** Owner only; resolves false when saving failed. */
  onSetHidden: (hidden: boolean) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  // The database leaves out steps of modules the package lacks.
  const steps = STEPS.filter((s) => s.key in state.done);
  const doneCount = steps.filter((s) => state.done[s.key]).length;
  const next = steps.find((s) => !state.done[s.key] && panel.permissions.has(s.permission));
  const finished = doneCount === steps.length;

  async function setHidden(hidden: boolean) {
    setBusy(true);
    const ok = await onSetHidden(hidden);
    setBusy(false);
    if (!ok) toast.error("Değiştirilemedi. Tekrar deneyin.");
  }

  if (state.hiddenAt)
    return panel.isOwner && !finished ? (
      <button
        type="button"
        disabled={busy}
        onClick={() => setHidden(false)}
        className="self-start rounded-control text-sm text-foreground-muted underline-offset-4 hover:text-foreground hover:underline"
      >
        Kurulum listesini göster ({doneCount}/{steps.length})
      </button>
    ) : null;

  return (
    <section
      aria-labelledby="setup-title"
      className="overflow-hidden rounded-card border border-border bg-background shadow-shell"
    >
      <header className="flex flex-col gap-3 border-b border-border bg-surface px-5 py-5 sm:px-7">
        <div className="flex w-full items-start justify-between gap-4">
          <h2 id="setup-title" className="font-heading text-xl font-semibold tracking-[-0.01em]">
            {finished ? "Kurulum tamamlandı" : "Firmanızı kurun"}
          </h2>
          {panel.isOwner && (
            <Button
              variant="ghost"
              size="sm"
              className="-my-1 shrink-0"
              disabled={busy}
              onClick={() => setHidden(true)}
            >
              Listeyi gizle
            </Button>
          )}
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-foreground-muted">
          {finished
            ? "Temel adımların hepsi bitti. Ekibiniz mobil uygulamayı kullanmaya hazır."
            : "Bu adımlar bittiğinde paneliniz ve ekibinizin mobil uygulaması kullanıma hazır olur. Sırayla gitmeniz önerilir, ama istediğiniz adımdan başlayabilirsiniz."}
        </p>
        <div className="flex w-full items-center gap-3">
          <div
            role="progressbar"
            aria-label="Kurulum ilerlemesi"
            aria-valuemin={0}
            aria-valuemax={steps.length}
            aria-valuenow={doneCount}
            className="grid flex-1 grid-cols-6 gap-1.5"
          >
            {steps.map((s) => (
              <span
                key={s.key}
                className={cn(
                  "h-1.5 rounded-full transition-colors duration-300",
                  state.done[s.key] ? "bg-primary" : "bg-border",
                )}
              />
            ))}
          </div>
          <span className="shrink-0 text-[0.8125rem] font-medium text-foreground-muted tabular-nums">
            {doneCount}/{steps.length} adım
          </span>
        </div>
      </header>
      <ol className="flex flex-col divide-y divide-border">
        {steps.map((s, i) => {
          const done = state.done[s.key];
          const can = panel.permissions.has(s.permission);
          const current = s === next;
          const href = `/${panel.slug}/${s.to}`;
          return (
            <li
              key={s.key}
              aria-current={current ? "step" : undefined}
              className={cn(
                "relative flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-5 sm:px-7",
                current && "bg-accent-soft/40",
              )}
            >
              {current && (
                <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />
              )}
              <div className="flex min-w-0 flex-1 items-start gap-4">
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[0.8125rem] font-semibold tabular-nums",
                    done
                      ? "bg-primary text-on-primary"
                      : current
                        ? "bg-background text-primary ring-2 ring-primary"
                        : "bg-surface-muted text-foreground-muted ring-1 ring-border",
                  )}
                >
                  {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3
                    className={cn(
                      "text-[0.9375rem] font-semibold",
                      done && "text-foreground-muted line-through decoration-border-strong",
                    )}
                  >
                    {s.title}
                    {done && <span className="sr-only"> (tamamlandı)</span>}
                  </h3>
                  <p className="text-sm leading-relaxed text-foreground-muted">{s.body}</p>
                </div>
              </div>
              <div className="flex shrink-0 pl-11 sm:pl-0">
                {done ? (
                  can && (
                    <Button asChild variant="ghost" size="sm">
                      <Link to={href}>Aç</Link>
                    </Button>
                  )
                ) : can ? (
                  <Button asChild variant={current ? "primary" : "secondary"} size="sm">
                    <Link to={href}>
                      Başla
                      <ArrowRight />
                    </Link>
                  </Button>
                ) : (
                  <span className="text-[0.8125rem] text-foreground-muted">Yetkili kişi yapar</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
