import type { ReactNode } from "react";
import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  type BadgeTone,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@motivera/ui";
import { ArrowLeft, Camera, Check, Trash2 } from "@motivera/ui/icons";
import { useRef } from "react";
import { Link } from "react-router";
import { seniority } from "./employee-dates";
import type { Form } from "./employee-form";

const localToday = () => new Date().toLocaleDateString("sv-SE");

/** Head of a saved personnel card: who it is and what is done most for them. */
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
  actions = [],
  exit,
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
  /** What is done most for this person; each opens its part of the card. */
  actions?: { label: string; icon: ReactNode; onClick: () => void }[];
  /** Ending the employment, or taking an ending back; missing when the viewer may not. */
  exit?: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean };
  /** Missing when the viewer may not change the photo. */
  onPickPhoto?: (file: File | undefined) => void;
  onRemovePhoto: () => void;
  onConfirmHireDate?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const today = localToday();
  const facts = [
    form.employee_no && t("Sicil no {no}", { no: form.employee_no }),
    place,
    form.hire_date && form.hire_date <= today && seniority(form.hire_date, today),
  ].filter(Boolean);
  // Smaller beside the name on a phone; the size prop is an inline style.
  const portrait = (
    <span className="flex max-sm:[&>*]:size-16! max-sm:[&>span]:text-xl!">
      <Avatar name={name} id={id} size={112} src={photo} square />
    </span>
  );

  return (
    <header className="flex flex-col gap-2">
      <Button variant="ghost" size="sm" asChild className="self-start">
        <Link to={listUrl}>
          <ArrowLeft />
          {t("Personel listesi")}
        </Link>
      </Button>
      <div className="flex flex-col">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-4 border-b border-border py-3 pb-5 sm:gap-5">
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
                    aria-label={t("Fotoğraf seçenekleri")}
                    className="group relative rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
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
                    {hasPhoto ? t("Fotoğrafı değiştir") : t("Fotoğraf yükle")}
                  </DropdownMenuItem>
                  {hasPhoto && (
                    <DropdownMenuItem tone="danger" onSelect={onRemovePhoto}>
                      <Trash2 />
                      {t("Fotoğrafı kaldır")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <span>{portrait}</span>
          )}
          <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="font-heading text-2xl leading-tight font-semibold tracking-[-0.025em] [overflow-wrap:anywhere] sm:text-[2.25rem]">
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
          {(actions.length > 0 || exit) && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
              {actions.map((a, i) => (
                <Button
                  key={a.label}
                  type="button"
                  variant={i ? "secondary" : "primary"}
                  onClick={a.onClick}
                >
                  {a.icon}
                  {a.label}
                </Button>
              ))}
              {exit && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={exit.onClick}
                  disabled={exit.disabled}
                  title={exit.disabled ? t("Önce karttaki değişiklikleri kaydedin") : undefined}
                  className="text-danger"
                >
                  {exit.icon}
                  {exit.label}
                </Button>
              )}
            </div>
          )}
        </div>
        {unverified && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-card border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm">
            <p>
              <span className="font-semibold">{t("İşe giriş tarihi doğrulanmadı.")}</span>{" "}
              {t(
                "İzin hakedişi bu tarihe dayanır; yanlışsa İş bölümündeki İstihdam sekmesinden düzeltin.",
              )}
            </p>
            {onConfirmHireDate && (
              <Button type="button" size="sm" variant="secondary" onClick={onConfirmHireDate}>
                <Check />
                {t("Tarih doğru")}
              </Button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
