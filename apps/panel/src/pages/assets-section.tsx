import { dateLocale, t } from "@motivera/ui/i18n";
import { Badge, Block, EmptyState, IconTile, Row, Rows } from "@motivera/ui";
import { useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { supabase } from "../lib/supabase";

interface Assignment {
  assignment_id: string;
  tag: string;
  name: string;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  returned_at: string | null;
  return_note: string | null;
  return_condition: string | null;
}
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const fmt = (iso: string) => dateFmt.format(new Date(iso));

/** A person's items on the personnel card: open ones first, then the returned history. */
export function AssetsSection({ employeeId }: { employeeId: string }) {
  const [rows, setRows] = useState<Assignment[]>();

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_assets", { p_employee_id: employeeId }).then(({ data }) => {
      if (!cancelled) setRows((data as Assignment[] | null) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);

  if (rows === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (rows.length === 0) return <EmptyState title={t("Bu kişiye zimmetlenmiş eşya yok")} />;
  return (
    <Block
      title={t("Zimmet")}
      icon={MODULE_ICONS.zimmet}
      note={t("Üzerindeki eşyalar ve iade geçmişi")}
    >
      <Rows>
        {rows.map((r) => (
          <Row
            key={r.assignment_id}
            lead={<IconTile icon={MODULE_ICONS.zimmet} />}
            title={r.name}
            detail={
              <>
                {r.tag} · {t("{date} tarihinde verildi", { date: fmt(r.assigned_at) })}
                {r.serial_no ? ` · ${t("seri no {no}", { no: r.serial_no })}` : ""}
                {r.returned_at
                  ? ` · ${t("{date} tarihinde iade edildi", { date: fmt(r.returned_at) })}`
                  : ""}
                {r.return_condition === "damaged" ? ` · ${t("Hasarlı")}` : ""}
                {r.return_condition === "missing" ? ` · ${t("Eksik parça")}` : ""}
                {r.return_note ? ` (${r.return_note})` : ""}
              </>
            }
          >
            {r.returned_at ? (
              <Badge>{t("İade edildi")}</Badge>
            ) : r.confirmed_at ? (
              <Badge tone="success">{t("Teslim alındı")}</Badge>
            ) : (
              <Badge tone="warning">{t("Onay bekliyor")}</Badge>
            )}
          </Row>
        ))}
      </Rows>
    </Block>
  );
}

/** Shown on the card of a person who left: items still on them must come back (no block, a reminder). */
export function OpenAssetsNotice({ employeeId }: { employeeId: string }) {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    let cancelled = false;
    supabase.rpc("employee_assets", { p_employee_id: employeeId }).then(({ data }) => {
      if (!cancelled)
        setOpen(((data as Assignment[] | null) ?? []).filter((r) => !r.returned_at).length);
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);
  if (open === 0) return null;
  return (
    <p role="status" className="framed px-4 py-3 text-sm">
      {t("Bu kişi ayrıldı ama üzerinde {count} zimmetli eşya var. Zimmet sekmesinden iade alın.", {
        count: open ?? 0,
      })}
    </p>
  );
}
