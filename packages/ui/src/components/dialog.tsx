"use client";
import { t } from "../i18n";

import { CircleCheck, TriangleAlert, X } from "../icons";
import { AlertDialog as Alert, Dialog as D } from "radix-ui";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { cn } from "../lib";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Illustration, type IllustrationName } from "./empty-state";
import { type AnimatedIcon, IconTile } from "./overview";

const overlay = "mv-fade fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]";
const content =
  "mv-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col " +
  "overflow-hidden rounded-dialog border border-border bg-background text-foreground shadow-(--shadow-dialog)";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** Modal with icon, title, optional description, scrollable body and a footer row (MASTER §8). */
export function DialogContent({
  icon,
  title,
  description,
  footer,
  aside,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof D.Content>, "title"> & {
  /** The icon of the module or the action, the same one the page shows (MASTER §7). */
  icon?: AnimatedIcon;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  /** Drawing or live preview left of the form (MASTER §7); hidden on phones, so nothing only it says. */
  aside?: ReactNode;
}) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content className={cn(content, aside && "sm:max-w-3xl sm:flex-row", className)} {...props}>
        {aside && (
          <div className="hidden w-68 shrink-0 flex-col justify-center gap-6 border-r border-border bg-surface p-6 sm:flex">
            {aside}
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-start gap-3.5 px-6 pt-5">
            {icon && <IconTile icon={icon} tone="accent" size="md" />}
            <div className={cn("flex min-w-0 flex-1 flex-col gap-1", icon && "pt-0.5")}>
              <D.Title className="font-heading text-lg leading-snug font-semibold tracking-[-0.01em]">
                {title}
              </D.Title>
              {description ? (
                <D.Description className="text-sm text-foreground-muted">
                  {description}
                </D.Description>
              ) : (
                <D.Description className="sr-only">
                  {typeof title === "string" ? title : ""}
                </D.Description>
              )}
            </div>
            <D.Close asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Kapat", undefined, "close")}
                className="-mt-1 -mr-2 text-foreground-muted"
              >
                <X />
              </Button>
            </D.Close>
          </div>
          <div className="flex flex-col gap-5 overflow-y-auto px-6 pt-4 pb-6">{children}</div>
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface px-6 py-3.5">
              {footer}
            </div>
          )}
        </div>
      </D.Content>
    </D.Portal>
  );
}

/**
 * A decision the user confirms (MASTER §8): a question as title, "what happens" points, an optional
 * note, and for sensitive actions an "I understand" box that must be ticked before the action runs.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  points,
  note,
  acknowledge,
  icon,
  illustration,
  confirmLabel,
  busy,
  onConfirm,
  children,
  tone = "danger",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A question: "Rol silinsin mi?" */
  title: ReactNode;
  description?: ReactNode;
  /** What happens, one short sentence each. */
  points?: ReactNode[];
  note?: ReactNode;
  /** Label of the box to tick before confirming, e.g. "Okudum, anladım". */
  acknowledge?: string;
  icon?: ReactNode;
  /** A drawing above the question, for a moment worth marking (publishing); takes the icon's place. */
  illustration?: IllustrationName;
  /** A verb: "Rolü sil", "Bilgileri aç". */
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  /** primary: an action that cannot be undone but is not a loss (e.g. publishing). */
  tone?: "danger" | "primary";
}) {
  const [ack, setAck] = useState(false);
  useEffect(() => {
    if (open) setAck(false);
  }, [open]);
  const blocked = busy || (acknowledge !== undefined && !ack);
  return (
    <Alert.Root open={open} onOpenChange={onOpenChange}>
      <Alert.Portal>
        <Alert.Overlay className={overlay} />
        <Alert.Content className={cn(content, "max-w-lg gap-0")}>
          <div className="flex flex-col gap-5 overflow-y-auto px-6 pt-6 pb-6">
            {illustration && <Illustration name={illustration} className="mx-auto w-52" />}
            <div className="flex items-start gap-4">
              {!illustration && (
                <span
                  aria-hidden
                  className={cn(
                    "grid size-11 shrink-0 place-items-center rounded-full [&_svg]:size-5",
                    tone === "danger"
                      ? "bg-danger/10 text-danger ring-1 ring-danger/15"
                      : "bg-background text-foreground shadow-(--shadow-control) ring-1 ring-border",
                  )}
                >
                  {icon ?? (tone === "danger" ? <TriangleAlert /> : <CircleCheck />)}
                </span>
              )}
              <div className="flex min-w-0 flex-col gap-1.5 pt-0.5">
                <Alert.Title className="font-heading text-lg leading-snug font-semibold tracking-[-0.01em] text-balance">
                  {title}
                </Alert.Title>
                <Alert.Description
                  className={
                    description ? "text-sm leading-relaxed text-foreground-muted" : "sr-only"
                  }
                >
                  {description ?? (typeof title === "string" ? title : "")}
                </Alert.Description>
              </div>
            </div>
            {points?.length ? (
              <div className="flex flex-col gap-2.5 rounded-card border border-border bg-surface px-4 py-3.5">
                <p className="text-xs font-semibold tracking-[0.06em] text-foreground-muted uppercase">
                  {t("Ne olacak")}
                </p>
                <ul className="flex flex-col gap-2">
                  {points.map((p, i) => (
                    <li key={i} className="flex gap-2.5 text-sm leading-relaxed">
                      <span
                        aria-hidden
                        className={cn(
                          "mt-[0.55em] size-1.5 shrink-0 rounded-full",
                          tone === "danger" ? "bg-danger/70" : "bg-primary",
                        )}
                      />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {note ? (
              <p className="border-l-2 border-border-strong pl-3 text-sm leading-relaxed text-foreground-muted">
                {note}
              </p>
            ) : null}
            {children}
            {acknowledge !== undefined ? (
              <label className="flex cursor-pointer items-center gap-3 rounded-control px-1 py-1 text-sm font-medium">
                <Checkbox checked={ack} onCheckedChange={(v) => setAck(v === true)} />
                {acknowledge}
              </label>
            ) : null}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-surface px-6 py-3.5">
            <Alert.Cancel asChild>
              <Button variant="secondary">{t("Vazgeç")}</Button>
            </Alert.Cancel>
            <Button
              variant={tone}
              disabled={blocked}
              onClick={(e) => {
                e.preventDefault();
                onConfirm();
              }}
            >
              {busy ? t("Lütfen bekleyin…") : confirmLabel}
            </Button>
          </div>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  );
}

/** Side panel for editing one record without leaving the list; floats like the shell. */
export function Sheet({
  open,
  onOpenChange,
  icon,
  title,
  description,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon?: AnimatedIcon;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className={overlay} />
        <D.Content
          className={
            "mv-sheet-right fixed inset-y-3 right-3 z-50 flex w-[min(560px,calc(100vw-1.5rem))] flex-col overflow-hidden " +
            "rounded-shell bg-background text-foreground shadow-(--shadow-dialog) ring-1 ring-border/70"
          }
        >
          <div className="flex items-start gap-3.5 border-b border-border/70 px-6 py-5">
            {icon && <IconTile icon={icon} tone="accent" size="md" />}
            <div className={cn("flex min-w-0 flex-1 flex-col gap-1", icon && "pt-0.5")}>
              <D.Title className="truncate font-heading text-lg font-semibold tracking-[-0.01em]">
                {title}
              </D.Title>
              <D.Description className={description ? "text-sm text-foreground-muted" : "sr-only"}>
                {description ?? (typeof title === "string" ? title : "")}
              </D.Description>
            </div>
            <D.Close asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("Kapat", undefined, "close")}
                className="-mr-2 text-foreground-muted"
              >
                <X />
              </Button>
            </D.Close>
          </div>
          <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">{children}</div>
          {footer && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-surface px-6 py-4">
              {footer}
            </div>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
