"use client";

import { Toaster as Sonner, toast } from "sonner";

export { toast };

/** Mount once per app. Success and info toasts; errors stay inline next to the form (MASTER §6). */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "mv-pop flex w-(--width) items-start gap-3 rounded-card border border-border bg-background px-4 py-3 text-sm text-foreground shadow-(--shadow-pop)",
          title: "font-medium",
          description: "text-foreground-muted",
          actionButton:
            "ml-auto shrink-0 self-center rounded-[8px] px-2 py-1 font-medium text-primary hover:bg-surface-muted",
          icon: "mt-0.5 text-primary",
          success: "[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-danger",
        },
      }}
    />
  );
}
