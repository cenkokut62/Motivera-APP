import { Badge, EmptyState } from "@motivera/ui";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

interface Row {
  assignment_id: string;
  tag: string;
  name: string;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  returned_at: string | null;
  return_note: string | null;
}
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

/** A person's items on the personnel card: open ones first, then the returned history. */
export function AssetsSection({ employeeId }: { employeeId: string }) {
  const [rows, setRows] = useState<Row[]>();

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_assets", { p_employee_id: employeeId }).then(({ data }) => {
      if (!cancelled) setRows((data as Row[] | null) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);

  if (rows === undefined) return <p className="text-sm text-foreground-muted">Yükleniyor…</p>;
  if (rows.length === 0) return <EmptyState title="Bu kişiye zimmetlenmiş eşya yok" />;
  return (
    <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
      {rows.map((r) => (
        <li
          key={r.assignment_id}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">
              {r.name} <span className="text-foreground-muted">· {r.tag}</span>
            </span>
            <span className="text-xs text-foreground-muted">
              {fmt(r.assigned_at)} tarihinde verildi
              {r.serial_no ? ` · seri no ${r.serial_no}` : ""}
              {r.returned_at ? ` · ${fmt(r.returned_at)} tarihinde iade edildi` : ""}
              {r.return_note ? ` (${r.return_note})` : ""}
            </span>
          </span>
          {r.returned_at ? (
            <Badge>İade edildi</Badge>
          ) : r.confirmed_at ? (
            <Badge>Teslim alındı</Badge>
          ) : (
            <Badge>Onay bekliyor</Badge>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Shown on the card of a person who left: items still on them must come back (no block, a reminder). */
export function OpenAssetsNotice({ employeeId }: { employeeId: string }) {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_assets", { p_employee_id: employeeId }).then(({ data }) => {
      if (!cancelled) setOpen(((data as Row[] | null) ?? []).filter((r) => !r.returned_at).length);
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);
  if (open === 0) return null;
  return (
    <p role="status" className="rounded-card border border-border bg-background px-4 py-3 text-sm">
      Bu kişi ayrıldı ama üzerinde {open} zimmetli eşya var. Zimmet sekmesinden iade alın.
    </p>
  );
}
