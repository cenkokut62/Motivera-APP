import { Button, EmptyState, Sheet, cn, toast } from "@motivera/ui";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Layers,
  Route,
  UserRound,
  UsersRound,
} from "@motivera/ui/icons";
import { useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { Choose, type Option } from "./flow-editor/controls";
import { writeError } from "./org-dialogs";
import { type OrgIssue, managerLabel, orgChecks, orgIssues, positionsBelow } from "./org-health";
import type { OrgData } from "./organization";
import { Ring } from "./setup-checklist";

const ICON = { manager: Route, head: UserRound, empty: Layers, over: UsersRound } as const;
const keyOf = (i: OrgIssue) => `${i.kind}-${i.id}`;

/** Warning beside the tabs; opens the missing answers one by one. Nothing is drawn when none are missing. */
export function OrgGaps({
  data,
  organizationId,
  onDialog,
  onSaved,
}: {
  data: OrgData;
  organizationId: string;
  /** Questions that need the position window. */
  onDialog: (issue: OrgIssue) => void;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const issues = useMemo(() => orgIssues(data, organizationId), [data, organizationId]);
  const total = orgChecks(data, organizationId);
  const done = total - issues.length;
  const at = Math.max(
    issues.findIndex((i) => keyOf(i) === picked),
    0,
  );
  const current = issues[at];
  if (!issues.length && !open) return null;

  async function answer(issue: OrgIssue, value: string) {
    setBusy(true);
    const { error } =
      issue.kind === "head"
        ? await supabase
            .from("departments")
            .update({ manager_employee_id: value })
            .eq("id", issue.id)
        : await supabase.from("positions").update({ parent_position_id: value }).eq("id", issue.id);
    setBusy(false);
    if (error) {
      toast.error("Kaydedilemedi", {
        description: writeError(issue.kind === "head" ? "department" : "position", error),
      });
      return;
    }
    // The next question opens in its place.
    setPicked(issues[at + 1] && keyOf(issues[at + 1]!));
    onSaved();
  }

  return (
    <>
      {issues.length > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={cn(
            "flex h-11 items-center gap-2.5 rounded-full border border-warning/40 bg-warning/[0.08] pr-3 pl-2.5 text-sm",
            "transition-colors duration-(--duration-micro) hover:border-warning/70 hover:bg-warning/[0.14]",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          )}
        >
          <Ring
            value={done}
            max={total}
            label={String(issues.length)}
            className="size-7 text-warning"
            stroke="stroke-warning"
          />
          <span className="font-medium text-warning">
            <span className="sr-only">{issues.length} </span>
            eksik var
          </span>
          <span className="text-foreground-muted max-sm:sr-only">Hemen tamamlayın</span>
          <ChevronRight aria-hidden className="size-4 text-warning" />
        </button>
      )}

      <Sheet
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setPicked(undefined);
        }}
        icon={Route}
        title={issues.length ? "Yapınızı tamamlayın" : "Yapınız tamam"}
        description={
          issues.length
            ? "Kısa soruları yanıtlayın, talepler doğru kişiye gitsin."
            : "Talepler doğru kişiye ulaşır."
        }
      >
        {!current ? (
          <EmptyState
            illustration="clear"
            title="Eksik kalmadı"
            description="Yeni bir eksik oluşursa bu ekranda yine uyarırız."
            action={
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Kapat
              </Button>
            }
          />
        ) : (
          <>
            <div className="flex items-center gap-4 rounded-card bg-surface-muted p-4">
              <Ring
                value={done}
                max={total}
                label={`%${Math.floor((done / total) * 100)}`}
                className="size-14"
              />
              <div className="min-w-0">
                <p className="font-heading text-base font-semibold">{issues.length} soru kaldı</p>
                <p className="text-[0.8125rem] text-foreground-muted">
                  Her yanıt hemen kaydedilir, istediğiniz zaman bırakabilirsiniz.
                </p>
              </div>
            </div>
            <ol className="flex flex-col gap-2">
              {issues.map((issue) => {
                const key = keyOf(issue);
                const isOpen = issue === current;
                const Icon = ICON[issue.kind];
                return (
                  <li
                    key={key}
                    className={cn(
                      "rounded-card border",
                      isOpen ? "border-border-strong shadow-(--shadow-shell)" : "border-border",
                    )}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setPicked(key)}
                      className="flex w-full items-center gap-3 rounded-card px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <Icon
                        className={cn(
                          "size-[1.125rem] shrink-0",
                          !isOpen && "text-foreground-muted",
                        )}
                      />
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-sm [overflow-wrap:anywhere]",
                          isOpen ? "font-medium" : "text-foreground-muted",
                        )}
                      >
                        {issue.title}
                      </span>
                      {!isOpen && (
                        <ChevronDown
                          aria-hidden
                          className="size-4 shrink-0 text-foreground-muted"
                        />
                      )}
                    </button>
                    {isOpen && (
                      <div className="flex flex-col gap-3 px-4 pb-4">
                        <p className="text-[0.8125rem] text-foreground-muted">{issue.detail}</p>
                        {issue.kind === "head" || issue.kind === "manager" ? (
                          <Answer
                            key={key}
                            label={issue.title}
                            options={
                              issue.kind === "head"
                                ? headOptions(data, issue.id)
                                : managerOptions(data, issue.id)
                            }
                            busy={busy}
                            onSave={(v) => void answer(issue, v)}
                          />
                        ) : (
                          <Button size="sm" className="self-start" onClick={() => onDialog(issue)}>
                            {issue.kind === "empty" ? "Pozisyon ekle" : "Sayıyı düzelt"}
                            <ArrowRight />
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </Sheet>
    </>
  );
}

function Answer({
  label,
  options,
  busy,
  onSave,
}: {
  label: string;
  options: Option[];
  busy: boolean;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      <Choose
        label={label}
        value={value}
        options={options}
        onChange={setValue}
        className="flex-1 basis-56"
      />
      <Button disabled={!value || busy} onClick={() => onSave(value)}>
        {busy ? "Kaydediliyor…" : "Kaydet"}
      </Button>
    </div>
  );
}

/** Everyone with their job, the department's own people first. */
function headOptions(data: OrgData, departmentId: string): Option[] {
  const position = new Map(data.positions.map((p) => [p.id, p]));
  const own = (id: string) => position.get(id)?.department_id === departmentId;
  return [...data.people]
    .sort((a, b) => Number(own(b.position_id)) - Number(own(a.position_id)))
    .map((p) => [p.id, `${p.name}, ${position.get(p.position_id)?.name ?? ""}`]);
}

function managerOptions(data: OrgData, positionId: string): Option[] {
  const below = positionsBelow(data.positions, positionId);
  return data.positions
    .filter((p) => p.id !== positionId && !below.has(p.id))
    .map((p) => [p.id, managerLabel(data, p)]);
}
