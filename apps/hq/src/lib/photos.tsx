import { PhotoContext, toast } from "@motivera/ui";
import { type ReactNode, type RefObject, useEffect, useState } from "react";
import { supabase } from "./supabase";

const BUCKET = "hq-avatars";

/** Team photos by user id; a new upload asks for the links again. */
export function HqPhotos({ version, children }: { version: number; children: ReactNode }) {
  const [urls, setUrls] = useState(new Map<string, string>());
  // Links last an hour: a tab left open asks again before they run out.
  const [again, setAgain] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setAgain((n) => n + 1), 45 * 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let live = true;
    void (async () => {
      const files = supabase.storage.from(BUCKET);
      const { data } = await files.list("", { limit: 1000 });
      if (!data?.length) return;
      const signed = await files.createSignedUrls(
        data.map((f) => f.name),
        3600,
      );
      if (live)
        setUrls(
          new Map((signed.data ?? []).map((s) => [s.path ?? "", s.signedUrl ?? ""] as const)),
        );
    })();
    return () => {
      live = false;
    };
  }, [version, again]);
  return <PhotoContext value={(id) => urls.get(id) || undefined}>{children}</PhotoContext>;
}

/** The hidden file field behind "Fotoğraf yükle"; the picture is cut square and made small. */
export function PhotoInput({
  input,
  userId,
  onDone,
}: {
  input: RefObject<HTMLInputElement | null>;
  userId: string;
  onDone: () => void;
}) {
  async function upload(file: File) {
    try {
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      canvas
        .getContext("2d")!
        .drawImage(
          img,
          (img.width - side) / 2,
          (img.height - side) / 2,
          side,
          side,
          0,
          0,
          256,
          256,
        );
      const blob = await new Promise<Blob>((ok, fail) =>
        canvas.toBlob((b) => (b ? ok(b) : fail(new Error("encode"))), "image/webp", 0.85),
      );
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(userId, blob, { upsert: true, contentType: blob.type });
      if (error) throw error;
      toast.success("Fotoğrafınız kaydedildi");
      onDone();
    } catch {
      toast.error("Fotoğraf yüklenemedi", { description: "Başka bir görsel deneyin." });
    }
  }
  return (
    <input
      ref={input}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      aria-label="Profil fotoğrafı seç"
      className="sr-only"
      tabIndex={-1}
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void upload(file);
      }}
    />
  );
}
