import { t } from "@motivera/ui/i18n";
import { contentProblem } from "@motivera/shared";
import { Button, toast } from "@motivera/ui";
import { FileText } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export const ANNOUNCEMENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Uploads the file under the announcement and attaches it; false when either step fails. */
export async function attachAnnouncementFile(tenantId: string, id: string, file: File) {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const path = `${tenantId}/${id}/${crypto.randomUUID()}.${ext}`;
  const problem = await contentProblem(file, file.name);
  if (problem) {
    toast.error(problem);
    return false;
  }
  const up = await supabase.storage
    .from("announcement-files")
    .upload(path, file, { contentType: ANNOUNCEMENT_TYPES[ext] });
  if (up.error) return false;
  const { error } = await supabase.rpc("set_announcement_file", {
    p_id: id,
    p_path: path,
    p_name: file.name,
  });
  return !error;
}

/** The file of an announcement, if it has one and the viewer may open it. */
export function AnnouncementFile({ id }: { id: string }) {
  const [file, setFile] = useState<{ path: string; name: string }>();
  useEffect(() => {
    let cancelled = false;
    supabase.rpc("announcement_file", { p_id: id }).then(({ data }) => {
      if (!cancelled) setFile((data as { path: string; name: string }[] | null)?.[0]);
    });
    return () => {
      cancelled = true;
    };
  }, [id]);
  if (!file) return null;
  async function open() {
    const { data, error } = await supabase.storage
      .from("announcement-files")
      .createSignedUrl(file!.path, 60, { download: file!.name });
    if (error) return toast.error(t("Dosya açılamadı"));
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.click();
  }
  return (
    <Button variant="secondary" className="self-start" onClick={() => void open()}>
      <FileText aria-hidden />
      {file.name}
    </Button>
  );
}
