import type { ReactNode } from "react";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  Block,
  COUNTRIES,
  IconTile,
  Button,
  cn,
  formatPhone,
  PhoneText,
} from "@motivera/ui";
import type { AnimatedIcon } from "@motivera/ui";
import { Check, CircleCheck, Pencil } from "@motivera/ui/icons";
import type { CardGroup, Ctx, Spec } from "./employee-form";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** A field's value as people read it; "" when empty. */
export function displayValue(x: Spec, c: Ctx): string {
  const v = (c.form[x.key] ?? "").trim();
  if (!v) return "";
  if (x.kind === "date") return dateFmt.format(new Date(`${v}T00:00:00`));
  if (x.kind === "phone") return formatPhone(v);
  if (x.kind === "country") return COUNTRIES.find(([code]) => code === v)?.[1] ?? v;
  if (x.kind === "select") return x.options?.(c).find(([key]) => key === v)?.[1] ?? v;
  if (x.kind === "multi") return v.split(",").join(", ");
  return v;
}

export interface StepInfo {
  id: string;
  label: string;
  note: string;
  error?: boolean;
}

/** Steps of the new-card form: a column beside the form, a row of numbers above it on small screens. */
export function StepList({
  steps,
  current,
  reached,
  onStep,
}: {
  steps: StepInfo[];
  current: number;
  /** Highest step the person has been to; later ones cannot be opened yet. */
  reached: number;
  onStep: (i: number) => void;
}) {
  return (
    <nav aria-label={t("Adımlar")} className="framed p-2 lg:sticky lg:top-6">
      <p className="px-2 pt-1 pb-2 text-sm font-medium lg:hidden">
        {t("{step}. adım, toplam {total}: {label}", {
          step: current + 1,
          total: steps.length,
          label: steps[current]!.label,
        })}
      </p>
      <ol className="flex gap-1 lg:flex-col">
        {steps.map((s, i) => {
          const active = i === current;
          const done = i < reached && !active && !s.error;
          return (
            <li key={s.id} className="flex-1">
              <button
                type="button"
                disabled={i > reached}
                aria-current={active ? "step" : undefined}
                aria-label={`${i + 1}. ${s.label}${s.error ? t(", hatalı alan var") : done ? t(", tamam") : ""}`}
                onClick={() => onStep(i)}
                className={cn(
                  "flex w-full items-center justify-center gap-3 rounded-[11px] p-2 text-left transition-colors duration-(--duration-micro) lg:justify-start",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-background shadow-(--shadow-control)"
                    : "enabled:hover:bg-background",
                  i > reached && "cursor-not-allowed",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-full border text-[0.8125rem] font-medium tabular-nums",
                    s.error
                      ? "border-danger text-danger"
                      : active
                        ? "border-primary bg-primary text-on-primary"
                        : done
                          ? "border-primary/40 bg-background text-primary"
                          : "border-border bg-background text-foreground-muted",
                  )}
                >
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span className="hidden min-w-0 flex-col lg:flex">
                  <span
                    className={cn(
                      "text-sm",
                      active ? "font-semibold" : "font-medium",
                      i > reached && "text-foreground-muted",
                    )}
                  >
                    {s.label}
                  </span>
                  <span className="text-[0.8125rem] text-foreground-muted">{s.note}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** `displayValue` on screen: a phone number also gets its flag. */
const onScreen = (x: Spec, c: Ctx) => {
  const v = displayValue(x, c);
  return x.kind === "phone" && v ? <PhoneText value={(c.form[x.key] ?? "").trim()} /> : v;
};

/** The fields of a saved section as text; empty ones stay in sight, so what is missing shows. */
export function FieldValues({ fields, ctx }: { fields: Spec[]; ctx: Ctx }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
      {fields.map((x) => {
        const v = onScreen(x, ctx);
        return (
          <div key={x.key} className={cn("min-w-0", x.wide && "sm:col-span-2")}>
            <dt className="text-[0.8125rem] text-foreground-muted">{x.label}</dt>
            <dd className={cn("break-words", v ? "font-medium" : "text-foreground-muted")}>
              {v || x.none?.(ctx) || t("Belirtilmedi")}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Last step: everything entered on one page, each part one click from its step. */
export function ReviewStep({
  groups,
  icons,
  ctx,
  name,
  position,
  photo,
  extra,
  onEdit,
}: {
  groups: CardGroup[];
  icons: Record<string, AnimatedIcon>;
  ctx: Ctx;
  name: string;
  position: string;
  photo?: string;
  /** Values kept outside the form (masked TCKN), shown with the first group. */
  extra?: [string, string][];
  onEdit: (step: number) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4 framed p-4">
        <Avatar name={name} id="new" size={56} src={photo} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-heading text-lg font-semibold">{name}</p>
          <p className="truncate text-sm text-foreground-muted">{position}</p>
        </div>
        <IconTile icon={CircleCheck} tone="success" />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {groups.map((g, i) => {
          const values = g.fields
            .map((x): [string, ReactNode] => [x.label, onScreen(x, ctx)])
            .filter(([, v]) => v);
          const rows = i === 0 && extra ? [...extra, ...values] : values;
          const empty = g.fields.length - values.length;
          return (
            <Block
              key={g.id}
              title={g.label}
              icon={icons[g.id]}
              bodyClassName="p-4 sm:p-5"
              action={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("{title}: düzenle", { title: g.label })}
                  title={t("Düzenle")}
                  onClick={() => onEdit(i)}
                >
                  <Pencil />
                </Button>
              }
            >
              {rows.length > 0 && (
                <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  {rows.map(([label, v]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
                      <dd className="font-medium break-words">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {empty > 0 && (
                <p className={cn("text-[0.8125rem] text-foreground-muted", rows.length && "mt-4")}>
                  <Badge>{t("{count} alan boş", { count: empty })}</Badge>{" "}
                  {t("Sonra karttan doldurabilirsiniz.")}
                </p>
              )}
            </Block>
          );
        })}
      </div>
    </div>
  );
}
