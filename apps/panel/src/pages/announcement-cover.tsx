import { cn } from "@motivera/ui";
import { type Kind, KIND_LABEL, asKind } from "./announcements";

// Artwork source of truth: brand/announcement-covers (16:9, no text; the important part sits in the centre square).
const files = import.meta.glob("../../../../brand/announcement-covers/svg/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function coverUrl(kind: Kind): string {
  const find = (k: string) =>
    Object.entries(files).find(([p]) => p.endsWith(`motivera-kapak-${k}.svg`))?.[1];
  return find(kind) ?? find("general") ?? "";
}

/** The cover of an announcement type, cropped (never stretched) to the box it sits in. */
export function AnnouncementCover({ kind, className }: { kind: string; className?: string }) {
  const k = asKind(kind);
  return (
    <img
      src={coverUrl(k)}
      alt=""
      title={KIND_LABEL[k]}
      loading="lazy"
      decoding="async"
      className={cn("aspect-video w-full select-none object-cover", className)}
    />
  );
}
