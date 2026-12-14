import { type ReactNode, useEffect, useId, useRef } from "react";

/** Native modal dialog: focus trap, Esc and backdrop come from the browser. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-dialog border border-border bg-background p-0 text-foreground shadow-xl backdrop:bg-foreground/40"
    >
      {open && (
        <div className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-1.5">
            <h2 id={titleId} className="font-heading text-xl font-semibold tracking-tight">
              {title}
            </h2>
            {description && <div className="text-sm text-foreground-muted">{description}</div>}
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
