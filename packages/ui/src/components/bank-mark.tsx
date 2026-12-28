import { cn } from "../lib";

// By the bank's short code. `new URL` is read by both Vite and Next, with no image type imports.
const LOGOS: Record<string, string> = {
  ZB: new URL("../assets/banks/ziraat.png", import.meta.url).href,
  HB: new URL("../assets/banks/halkbank.png", import.meta.url).href,
  VB: new URL("../assets/banks/vakifbank.png", import.meta.url).href,
  AK: new URL("../assets/banks/akbank.svg", import.meta.url).href,
  GB: new URL("../assets/banks/garanti.png", import.meta.url).href,
  İŞ: new URL("../assets/banks/isbank.svg", import.meta.url).href,
  YK: new URL("../assets/banks/yapikredi.png", import.meta.url).href,
  QN: new URL("../assets/banks/qnb.png", import.meta.url).href,
  DB: new URL("../assets/banks/denizbank.svg", import.meta.url).href,
  KT: new URL("../assets/banks/kuveytturk.svg", import.meta.url).href,
};

/** A bank's logo, or its monogram. Decorative: the bank's name is always written beside it. */
export function BankMark({ short, className }: { short?: string; className?: string }) {
  const logo = short ? LOGOS[short] : undefined;
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-11 w-20 shrink-0 place-items-center overflow-hidden rounded-control border border-border font-heading text-sm font-semibold",
        // The logos are drawn for white paper, in both themes.
        logo ? "bg-white px-1.5" : "bg-surface text-foreground",
        className,
      )}
    >
      {logo ? <img src={logo} alt="" className="max-h-8 w-full object-contain" /> : (short ?? "?")}
    </span>
  );
}
