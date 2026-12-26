import { dateLocale, t } from "@motivera/ui/i18n";
import { Block, blockBodyClass, Row, Rows } from "@motivera/ui";
import { useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { supabase } from "../lib/supabase";

interface CardAdvance {
  id: string;
  kind: "salary" | "travel" | "emergency";
  amount: number;
  installments: number;
  status: "approved" | "paid" | "closed" | "cancelled";
  created_at: string;
  paid_on: string | null;
}

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const day = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const KIND = {
  salary: t("Maaş avansı"),
  travel: t("Seyahat avansı"),
  emergency: t("Acil durum avansı"),
};
const STATUS = {
  approved: t("Ödenecek"),
  paid: t("Ödendi"),
  closed: t("Kapandı"),
  cancelled: t("İptal edildi"),
};

/** The person's advances on their card; the table's row rules decide who sees them. */
export function AdvanceCardSection({ employeeId }: { employeeId: string }) {
  const [rows, setRows] = useState<CardAdvance[] | null>();
  useEffect(() => {
    let cancelled = false;
    supabase
      .from("advances")
      .select("id, kind, amount, installments, status, created_at, paid_on")
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!cancelled) setRows(error ? null : (data as CardAdvance[]));
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId]);
  return (
    <Block title={t("Avanslar")} icon={MODULE_ICONS.avanslar}>
      {rows?.length ? (
        <Rows>
          {rows.map((a) => (
            <Row
              key={a.id}
              title={`${KIND[a.kind]} · ${money.format(a.amount)}`}
              detail={`${day.format(new Date(a.created_at))} · ${STATUS[a.status]}${
                a.kind !== "travel" && a.installments > 1 ? ` · ${a.installments} taksit` : ""
              }`}
            />
          ))}
        </Rows>
      ) : (
        <p className={blockBodyClass}>
          {rows === undefined
            ? t("Yükleniyor…")
            : rows === null
              ? t("Avanslar yüklenemedi.")
              : t("Bu kişinin avans kaydı yok.")}
        </p>
      )}
    </Block>
  );
}
