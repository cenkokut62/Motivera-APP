"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { Check, Trash2, Upload } from "../icons";
import { t } from "../i18n";
import { cn } from "../lib";
import { Button } from "./button";

export interface DropFile {
  key: string;
  name: string;
  size?: number | null;
  /** `ready`: chosen, sent when the form is saved. */
  state: "ready" | "uploading" | "done";
  /** Why this file cannot be sent. */
  error?: string;
}

const kb = (n: number) => `${Math.max(1, Math.ceil(n / 1024))} KB`;

/** Drop zone and the chosen files. The bar while uploading has no percentage: the upload does not report one. */
export function FileDrop({
  files,
  onAdd,
  onRemove,
  accept,
  hint,
}: {
  files: DropFile[];
  onAdd: (files: File[]) => void;
  onRemove: (key: string) => void;
  accept: string;
  hint: string;
}) {
  const [over, setOver] = useState(false);
  const still = useReducedMotion();
  return (
    <div className="flex flex-col gap-2">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onAdd([...e.dataTransfer.files]);
        }}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-card border-[1.5px] border-dashed px-4 py-7 text-center transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
          over ? "border-primary bg-primary/5" : "border-border hover:border-primary/60",
        )}
      >
        <motion.span
          animate={{ y: over && !still ? -4 : 0 }}
          className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary"
        >
          <Upload className="size-5" />
        </motion.span>
        <span className="text-sm font-medium text-primary">
          {t("Dosya seçin ya da buraya sürükleyin")}
        </span>
        <span className="text-xs text-foreground-muted">{hint}</span>
        <input
          type="file"
          multiple
          accept={accept}
          className="sr-only"
          onChange={(e) => {
            onAdd([...(e.target.files ?? [])]);
            // The same file can be picked again after it was removed.
            e.target.value = "";
          }}
        />
      </label>
      <ul className="flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {files.map((f) => (
            <motion.li
              key={f.key}
              initial={still ? false : { opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? undefined : { opacity: 0, x: 16 }}
              className={cn(
                "flex items-center gap-3 rounded-control border bg-background p-3 text-sm",
                f.error ? "border-danger" : "border-border",
              )}
            >
              <span className="grid h-11 w-9 shrink-0 place-items-center rounded-md bg-primary/10 text-[0.625rem] font-bold text-primary uppercase">
                {f.name.split(".").pop()?.slice(0, 4)}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{f.name}</span>
                {f.error ? (
                  <span role="alert" className="text-xs text-danger">
                    {f.error}
                  </span>
                ) : f.state === "uploading" ? (
                  <span
                    role="progressbar"
                    aria-label={t("Yükleniyor…")}
                    className="relative h-1.5 overflow-hidden rounded-full bg-foreground/10"
                  >
                    <motion.span
                      className="absolute inset-y-0 w-2/5 rounded-full bg-primary"
                      animate={still ? { left: "30%" } : { left: ["-40%", "100%"] }}
                      transition={
                        still ? {} : { repeat: Infinity, duration: 1.1, ease: "easeInOut" }
                      }
                    />
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-foreground-muted">
                    {f.state === "done" && <Check className="size-3.5 text-success" />}
                    {f.state === "done" ? t("Yüklendi") : t("Kaydederken yüklenecek")}
                    {f.size ? `, ${kb(f.size)}` : ""}
                  </span>
                )}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={f.state === "uploading"}
                aria-label={t("{name} dosyasını kaldır", { name: f.name })}
                onClick={() => onRemove(f.key)}
              >
                <Trash2 />
              </Button>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}
