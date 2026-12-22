import { cn } from "@motivera/ui";
import { KIND_LABEL, asKind } from "./announcements";

// Artwork source of truth: brand/announcement-icons (square app-style icons; mobile bundles the PNG set).
const files = import.meta.glob("../../../../brand/announcement-icons/svg/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

function iconUrl(kind: string): string {
  const find = (k: string) =>
    Object.entries(files).find(([p]) => p.endsWith(`motivera-ikon-${k}.svg`))?.[1];
  return find(asKind(kind)) ?? find("general") ?? "";
}

/** The small square icon of an announcement type. Decorative: the type name is always written next to it. */
export function AnnouncementIcon({ kind, className }: { kind: string; className?: string }) {
  return (
    <img
      src={iconUrl(kind)}
      alt=""
      title={KIND_LABEL[asKind(kind)]}
      loading="lazy"
      decoding="async"
      className={cn("size-6 shrink-0 select-none", className)}
    />
  );
}
