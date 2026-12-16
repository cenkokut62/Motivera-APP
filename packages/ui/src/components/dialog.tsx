"use client";

import { X } from "lucide-react";
import { AlertDialog as Alert, Dialog as D } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib";
import { Button } from "./button";

const overlay = "mv-fade fixed inset-0 z-50 bg-[rgb(6_18_60/0.42)] backdrop-blur-[2px]";
const content =
  "mv-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col " +
  "overflow-hidden rounded-dialog border border-border bg-background text-foreground shadow-(--shadow-dialog)";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** Modal with title, optional description, scrollable body and a footer row (MASTER §8). */
export function DialogContent({
  title,
  description,
  footer,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof D.Content>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content className={cn(content, className)} {...props}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div className="flex flex-col gap-1">
            <D.Title className="font-heading text-lg leading-snug font-semibold tracking-[-0.01em]">
              {title}
            </D.Title>
            {description ? (
              <D.Description className="text-sm text-foreground-muted">{description}</D.Description>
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
              aria-label="Kapat"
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
      </D.Content>
    </D.Portal>
  );
}

/** Confirmation for destructive actions: says what happens, asks once. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  busy,
  onConfirm,
  children,
  tone = "danger",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  /** primary: an action that cannot be undone but is not a loss (e.g. publishing). */
  tone?: "danger" | "primary";
}) {
  return (
    <Alert.Root open={open} onOpenChange={onOpenChange}>
      <Alert.Portal>
        <Alert.Overlay className={overlay} />
        <Alert.Content className={cn(content, "gap-0")}>
          <div className="flex flex-col gap-2 px-6 pt-5 pb-5">
            <Alert.Title className="font-heading text-lg font-semibold tracking-[-0.01em]">
              {title}
            </Alert.Title>
            <Alert.Description className="text-sm text-foreground-muted">
              {description}
            </Alert.Description>
            {children}
          </div>
          <div className="flex justify-end gap-2 border-t border-border bg-surface px-6 py-3.5">
            <Alert.Cancel asChild>
              <Button variant="secondary">Vazgeç</Button>
            </Alert.Cancel>
            <Button
              variant={tone}
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                onConfirm();
              }}
            >
              {busy ? "Lütfen bekleyin…" : confirmLabel}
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
  title,
  description,
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
          <div className="flex items-start justify-between gap-4 border-b border-border/70 px-6 py-5">
            <div className="flex min-w-0 flex-col gap-1">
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
                aria-label="Kapat"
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
