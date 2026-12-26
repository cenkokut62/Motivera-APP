import {
  Avatar,
  Badge,
  type BadgeTone,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  cn,
  formatPhone,
} from "@motivera/ui";
import { ArrowLeft, Camera, Check, Mail, Phone, Trash2 } from "@motivera/ui/icons";
import { useRef } from "react";
import { Link } from "react-router";
import { type Stop, age, lifeline, seniority } from "./employee-dates";
import type { Form } from "./employee-form";

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const date = (iso: string) => dateFmt.format(new Date(`${iso}T00:00:00`));
const localToday = () => new Date().toLocaleDateString("sv-SE");

/** Head of a saved personnel card: who it is, how to reach them and where they are in their time here. */
export function CardHeader({
  id,
  name,
  photo,
  hasPhoto,
  role,
  place,
  status,
  form,
  listUrl,
  attention,
  unverified,
  onPickPhoto,
  onRemovePhoto,
  onConfirmHireDate,
}: {
  id: string;
  name: string;
  photo?: string;
  hasPhoto: boolean;
  /** Position and department. */
  role: string;
  place?: string;
  status?: { label: string; tone: BadgeTone };
  /** The saved card: what is being typed below does not change the header. */
  form: Form;
  listUrl: string;
  /** Something wrong with the sign-in account, and where to fix it. */
  attention?: { label: string; tone: BadgeTone; onOpen: () => void };
  unverified: boolean;
  /** Missing when the viewer may not change the photo. */
  onPickPhoto?: (file: File | undefined) => void;
  onRemovePhoto: () => void;
  onConfirmHireDate?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const today = localToday();
  const stops = lifeline(form, today);
  const facts = [
    form.employee_no && `Sicil no ${form.employee_no}`,
    form.birth_date && `${age(form.birth_date, today)} yaşında`,
    place,
  ].filter(Boolean);
  const portrait = <Avatar name={name} id={id} size={112} src={photo} square />;

  return (
    <header className="flex flex-col gap-2">
      <Button variant="ghost" size="sm" asChild className="self-start">
        <Link to={listUrl}>
          <ArrowLeft />
          Personel listesi
        </Link>
      </Button>
      <div className="rounded-frame border border-border bg-card p-2 shadow-shell">
        <div className="flex flex-col gap-5 rounded-shell border border-border/70 bg-background p-4 sm:flex-row sm:items-center sm:p-5">
          {onPickPhoto ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  onPickPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Fotoğraf seçenekleri"
                    className="group relative self-start rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:self-center"
                  >
                    {portrait}
                    <span
                      aria-hidden
                      className="absolute -right-2 -bottom-2 grid size-9 place-items-center rounded-full border border-border bg-background shadow-(--shadow-control) transition-transform duration-(--duration-micro) group-hover:scale-110"
                    >
                      <Camera className="size-4" />
                    </span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => fileRef.current?.click()}>
                    <Camera />
                    {hasPhoto ? "Fotoğrafı değiştir" : "Fotoğraf yükle"}
                  </DropdownMenuItem>
                  {hasPhoto && (
                    <DropdownMenuItem tone="danger" onSelect={onRemovePhoto}>
                      <Trash2 />
                      Fotoğrafı kaldır
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <span className="self-start sm:self-center">{portrait}</span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="font-heading text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] [overflow-wrap:anywhere] sm:text-[2.25rem]">
                {name}
              </h1>
              {status && (
                <Badge tone={status.tone} dot>
                  {status.label}
                </Badge>
              )}
              {attention && (
                <button
                  type="button"
                  onClick={attention.onOpen}
                  className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Badge tone={attention.tone} dot>
                    {attention.label}
                  </Badge>
                </button>
              )}
            </div>
            {role && <p className="text-base font-medium">{role}</p>}
            {facts.length > 0 && (
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-foreground-muted tabular-nums">
                {facts.map((f) => (
                  <li key={f as string}>{f}</li>
                ))}
              </ul>
            )}
          </div>
          {(form.mobile_phone || form.work_email) && (
            <div className="flex min-w-0 flex-col gap-2 sm:items-stretch">
              {form.mobile_phone && (
                <Button variant="secondary" asChild className="justify-start tabular-nums">
                  <a href={`tel:${form.mobile_phone}`} aria-label={`Ara: ${form.mobile_phone}`}>
                    <Phone />
                    {formatPhone(form.mobile_phone)}
                  </a>
                </Button>
              )}
              {form.work_email && (
                <Button variant="secondary" asChild className="max-w-full justify-start">
                  <a href={`mailto:${form.work_email}`} title={form.work_email}>
                    <Mail />
                    <span className="truncate">{form.work_email}</span>
                  </a>
                </Button>
              )}
            </div>
          )}
        </div>
        {stops.length > 0 && <Lifeline stops={stops} form={form} today={today} />}
        {unverified && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-card border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm">
            <p>
              <span className="font-semibold">İşe giriş tarihi doğrulanmadı.</span> İzin hakedişi bu
              tarihe dayanır; yanlışsa İş bölümündeki İstihdam sekmesinden düzeltin.
            </p>
            {onConfirmHireDate && (
              <Button type="button" size="sm" variant="secondary" onClick={onConfirmHireDate}>
                <Check />
                Tarih doğru
              </Button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}

function stopText(s: Stop, form: Form, today: string): [string, string] {
  switch (s.kind) {
    case "hire":
      return [s.on > today ? "İşe başlayacak" : "İşe giriş", date(s.on)];
    case "probation":
      return [s.on < today ? "Deneme süresi bitti" : "Deneme süresi biter", date(s.on)];
    case "today":
      return ["Bugün", `${seniority(form.hire_date, today)} oldu`];
    case "anniversary":
      return [`${s.years}. yıl dolar`, date(s.on)];
    case "contract":
      return ["Sözleşme biter", date(s.on)];
    case "leave":
      return ["İşten ayrıldı", date(s.on)];
  }
}

/** A line on a wide screen, a column on a phone; the stretch already lived is drawn in the accent. */
function Lifeline({ stops, form, today }: { stops: Stop[]; form: Form; today: string }) {
  return (
    <ol aria-label="Çalışma süreci" className="flex flex-col px-3 pt-4 pb-2 sm:flex-row">
      {stops.map((s, i) => {
        const [label, value] = stopText(s, form, today);
        const past = s.on <= today;
        const now = s.kind === "today";
        const next = stops[i + 1];
        return (
          <li
            key={s.kind}
            aria-current={now ? "date" : undefined}
            className="relative flex gap-3 pb-3 last:pb-0 sm:flex-1 sm:flex-col sm:gap-2 sm:pb-0 sm:last:flex-none sm:last:items-end sm:last:text-right"
          >
            {next && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-4 bottom-0 left-[0.4375rem] w-0.5 sm:top-[0.4375rem] sm:right-0 sm:bottom-auto sm:left-4 sm:h-0.5 sm:w-auto",
                  next.on <= today ? "bg-primary" : "bg-border-input",
                )}
              />
            )}
            <span
              aria-hidden
              className={cn(
                "relative mt-0.5 size-4 shrink-0 rounded-full border-2 sm:mt-0",
                now
                  ? "border-primary bg-primary ring-4 ring-primary/20"
                  : past
                    ? "border-primary bg-background"
                    : "border-border-strong bg-background",
              )}
            />
            <span className="flex flex-col sm:pr-3 sm:last:pr-0">
              <span className={cn("text-sm", now ? "font-semibold" : "font-medium")}>{label}</span>
              <span className="text-[0.8125rem] text-foreground-muted tabular-nums">{value}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
