import { t } from "@motivera/ui/i18n";
import {
  Badge,
  Block,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Rows,
  toast,
} from "@motivera/ui";
import { Pencil, Route } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { fmt, todayIso } from "./discipline";

interface Entry {
  id: string;
  valid_from: string;
  baseline: boolean;
  organization_name: string;
  department_name: string;
  team_name: string | null;
  position_name: string;
}

/** Where the person worked and since when. Rows are written by the database; only the date can be corrected. */
export function HistorySection({
  panel,
  employeeId,
  canEdit,
  milestones,
}: {
  panel: PanelState;
  employeeId: string;
  canEdit: boolean;
  /** Dated steps from the card itself, listed among the changes of post. */
  milestones: { label: string; on: string }[];
}) {
  const [entries, setEntries] = useState<Entry[]>();
  const [editing, setEditing] = useState<Entry>();
  const [date, setDate] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("employee_history")
      .select(
        "id, valid_from, baseline, organization_name, department_name, team_name, position_name",
      )
      .eq("employee_id", employeeId)
      .order("valid_from", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return toast.error(t("Görev geçmişi yüklenemedi"));
        setEntries(data as Entry[]);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId, tick, panel.revision]);

  async function save() {
    const { error } = await supabase.rpc("set_history_date", { p_id: editing!.id, p_date: date });
    if (error)
      return toast.error(error.code === "22023" ? error.message : t("Tarih değiştirilemedi"));
    toast.success(t("Tarih düzeltildi"));
    setEditing(undefined);
    setTick((t) => t + 1);
  }

  return (
    <Block
      title={t("Görev geçmişi")}
      icon={Route}
      note={t("Pozisyon, departman ya da organizasyon değiştikçe kendiliğinden yazılır.")}
    >
      <Rows>
        {[
          ...(entries ?? []).map((e) => ({ on: e.valid_from, e, label: "" })),
          ...milestones.map((m) => ({ ...m, e: undefined })),
        ]
          .sort((a, b) => b.on.localeCompare(a.on))
          .map(({ on, e, label }) =>
            e ? (
              <li key={e.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{e.position_name}</p>
                  <p className="text-sm text-foreground-muted">
                    {[e.organization_name, e.department_name, e.team_name]
                      .filter(Boolean)
                      .join(" / ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {e.baseline && <Badge>{t("Kayıt başlangıcı")}</Badge>}
                  <span className="text-sm tabular-nums">{fmt(e.valid_from)}</span>
                  {canEdit && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("{date} tarihini düzelt", { date: fmt(e.valid_from) })}
                      onClick={() => {
                        setEditing(e);
                        setDate(e.valid_from);
                      }}
                    >
                      <Pencil />
                    </Button>
                  )}
                </div>
              </li>
            ) : (
              <li key={label} className="flex items-center justify-between gap-3 py-3">
                <p className="text-sm text-foreground-muted">{label}</p>
                <span className="text-sm tabular-nums">{fmt(on)}</span>
              </li>
            ),
          )}
      </Rows>
      {entries?.length === 0 && milestones.length === 0 && (
        <p className="py-3 text-sm text-foreground-muted">{t("Henüz kayıt yok.")}</p>
      )}
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(undefined)}>
          <DialogContent
            icon={Route}
            title={t("Başlangıç tarihini düzelt")}
            description={t("{name} görevine hangi tarihte başladı?", {
              name: editing.position_name,
            })}
            footer={
              <>
                <Button variant="ghost" onClick={() => setEditing(undefined)}>
                  {t("Vazgeç")}
                </Button>
                <Button onClick={save} disabled={!date}>
                  {t("Kaydet")}
                </Button>
              </>
            }
          >
            <Field label={t("Başlangıç tarihi")}>
              {(props) => (
                <Input
                  {...props}
                  type="date"
                  value={date}
                  max={todayIso()}
                  onChange={(event) => setDate(event.target.value)}
                />
              )}
            </Field>
          </DialogContent>
        </Dialog>
      )}
    </Block>
  );
}
