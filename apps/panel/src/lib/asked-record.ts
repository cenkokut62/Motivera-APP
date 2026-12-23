import { useEffect } from "react";
import { useSearchParams } from "react-router";

const PARAM = "kayit";

/** Address of a list page that shows one of its records. */
export const recordLink = (page: string, id: string) => `${page}?${PARAM}=${id}`;

/**
 * Shows the record a search result asked for. `open` opens it and says whether it could; otherwise the row with
 * `data-record={id}` is scrolled to, focused and marked for a moment. Pass undefined while the list is loading.
 */
export function useAskedRecord(open: ((id: string) => boolean) | undefined) {
  const [params, setParams] = useSearchParams();
  const id = params.get(PARAM);
  // Runs after every render until the record is there: lists arrive one by one.
  useEffect(() => {
    if (!id || !open) return;
    if (!open(id)) {
      const row = document.querySelector<HTMLElement>(`[data-record="${CSS.escape(id)}"]`);
      if (!row) return;
      row.tabIndex = -1;
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
      const mark = "inset 0 0 0 2px var(--color-primary)";
      row.animate(
        [
          { boxShadow: mark, borderRadius: "0.625rem" },
          { boxShadow: mark, borderRadius: "0.625rem", offset: 0.8 },
          { boxShadow: "inset 0 0 0 2px transparent", borderRadius: "0.625rem" },
        ],
        2500,
      );
    }
    setParams(
      (p) => {
        p.delete(PARAM);
        return p;
      },
      { replace: true },
    );
  });
}
