import { cn } from "@motivera/ui";
import onDark from "../../../../brand/motivera-logo-on-dark.svg";
import onLight from "../../../../brand/motivera-logo-on-light.svg";

/** The wordmark for the current theme (brand/ files as they are). */
export function Logo({ className }: { className?: string }) {
  return (
    <>
      <img src={onLight} alt="Motivera" className={cn("dark:hidden", className)} />
      <img src={onDark} alt="Motivera" className={cn("hidden dark:block", className)} />
    </>
  );
}
