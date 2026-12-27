import { Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { ArrowLeft, ArrowRight, Download, FileText } from "@motivera/ui/icons";
import { useEffect } from "react";
import { useSignedUrls } from "../lib/chat";
import { supabase } from "../lib/supabase";
import type { ChatFile } from "./chat-format";
import { PdfPane } from "./pdf-pane";

/** Opened inside the chat; everything else is downloaded. */
export const viewable = (f: ChatFile) =>
  f.mime.startsWith("image/") || f.mime === "application/pdf";

export async function downloadFile(file: ChatFile) {
  const { data, error } = await supabase.storage
    .from("chat-files")
    .createSignedUrl(file.path, 60, { download: file.name });
  if (error) return void toast.error(t("Dosya açılamadı"));
  const a = document.createElement("a");
  a.href = data.signedUrl;
  a.click();
}

async function load(path: string) {
  const { data, error } = await supabase.storage.from("chat-files").download(path);
  if (error || !data) throw error ?? new Error("empty"); // i18n-stored
  return data;
}

/** Images and PDFs of the chat, one at a time; the arrows walk through them. */
export function FileViewer({
  files,
  path,
  onPath,
}: {
  files: ChatFile[];
  path: string;
  onPath: (path: string | null) => void;
}) {
  const index = files.findIndex((f) => f.path === path);
  const file = files[index];
  const image = !!file?.mime.startsWith("image/");
  const url = useSignedUrls("chat-files", [image ? file!.path : null]);
  const step = (by: number) => {
    const next = files[index + by];
    if (next) onPath(next.path);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!file) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onPath(null)}>
      <DialogContent
        className="sm:max-w-4xl"
        icon={FileText}
        title={file.name}
        aria-describedby={undefined}
      >
        {image ? (
          <div className="grid h-[65dvh] place-items-center overflow-hidden rounded-card bg-surface-muted">
            {url(file.path) && (
              <img src={url(file.path)} alt={file.name} className="max-h-full max-w-full" />
            )}
          </div>
        ) : (
          <PdfPane key={file.path} id={file.path} name={file.name} load={() => load(file.path)} />
        )}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 text-sm text-foreground-muted">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Önceki dosya")}
              disabled={index === 0}
              onClick={() => step(-1)}
            >
              <ArrowLeft />
            </Button>
            {index + 1} / {files.length}
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Sonraki dosya")}
              disabled={index === files.length - 1}
              onClick={() => step(1)}
            >
              <ArrowRight />
            </Button>
          </div>
          {/* The PDF pane has its own download. */}
          {image && (
            <Button variant="secondary" onClick={() => void downloadFile(file)}>
              <Download />
              {t("İndir")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
