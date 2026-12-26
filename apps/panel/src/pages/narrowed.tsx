import { t } from "@motivera/ui/i18n";
import { Link, useLocation } from "react-router";

/** A list opened from the start page shows only part of its rows: say so, and give the way back. */
export function Narrowed({ count }: { count: number }) {
  const { pathname } = useLocation();
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card bg-accent-soft px-3 py-2 text-[0.8125rem] text-on-accent-soft">
      {t("Süzülmüş görünüm: {count} kayıt.", { count })}
      <Link to={pathname} className="font-semibold underline underline-offset-4">
        {t("Tümünü göster")}
      </Link>
    </p>
  );
}
