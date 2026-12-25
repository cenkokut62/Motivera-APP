import {
  Alert,
  Badge,
  Block,
  EmptyState,
  OverviewSkeleton,
  Row,
  Rows,
  blockBodyClass,
} from "@motivera/ui";
import { CalendarCheck, TriangleAlert, Users } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { useFirmRevision } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { DAY, STATUS, type Tenant } from "./tenants";

type Reason = "owner" | "tax_no" | "website" | "name";

interface Security {
  people: {
    id: string;
    name: string | null;
    owner: boolean;
    roles: string[];
    /** false: invited, has not chosen a password yet. */
    activated: boolean;
    last_seen: string | null;
  }[];
  similar: {
    id: string;
    name: string;
    status: Tenant["status"];
    created_at: string;
    reasons: Reason[];
  }[];
  exports: { at: string; sensitive: boolean }[];
  locked_at: string | null;
  ready_at: string | null;
  anonymized_at: string | null;
}

const REASON: Record<Reason, string> = {
  owner: "sahibi aynı",
  tax_no: "vergi numarası aynı",
  website: "web sitesi aynı",
  name: "adı aynı",
};

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** "Güvenlik ve veri": who opens the panel, firms that look like the same company, dates of the firm's data. */
export function TenantSecurity({ tenant }: { tenant: Tenant }) {
  const revision = useFirmRevision();
  const [data, setData] = useState<Security | null>();

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_tenant_security", { p_tenant_id: tenant.id }).then(({ data, error }) => {
      if (!cancelled) setData(error ? null : (data as Security | null));
    });
    return () => {
      cancelled = true;
    };
  }, [tenant.id, revision]);

  if (data === undefined) return <OverviewSkeleton />;
  if (data === null)
    return (
      <Alert title="Güvenlik bilgileri yüklenemedi">
        Bağlantınızı kontrol edip sayfayı yenileyin.
      </Alert>
    );
  return (
    <div className="flex flex-col gap-4">
      {data.similar.length > 0 && (
        <Similar firms={data.similar} trial={tenant.status === "trial"} />
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Block
          title="Panele girebilenler"
          icon={Users}
          note="Son giriş, panel ve mobil uygulamadaki en son oturumdur."
        >
          {data.people.length === 0 ? (
            <EmptyState title="Kimse yok" description="Bu firmanın panel yetkilisi bulunmuyor." />
          ) : (
            <Rows>
              {data.people.map((p) => (
                <Row
                  key={p.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {p.name || "Adı yok"}
                      {p.owner && <Badge tone="accent">Firma sahibi</Badge>}
                    </span>
                  }
                  detail={p.roles.join(", ") || (p.owner ? "Bütün yetkiler" : "Rolü yok")}
                >
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {!p.activated
                      ? "Şifre belirlemedi"
                      : p.last_seen
                        ? dateTimeFmt.format(new Date(p.last_seen))
                        : "Hiç girmedi"}
                  </span>
                </Row>
              ))}
            </Rows>
          )}
        </Block>
        <DataCalendar tenant={tenant} data={data} />
      </div>
    </div>
  );
}

function Similar({ firms, trial }: { firms: Security["similar"]; trial: boolean }) {
  return (
    <Block
      title={trial ? "İkinci deneme olabilir" : "Benzeyen firmalar"}
      icon={TriangleAlert}
      note="Aynı telefon ya da kurumsal e-posta alan adıyla ikinci kayıt zaten açılamaz. Bunlar başka bilgilerden benziyor; aynı firma olmayabilir."
    >
      <Rows>
        {firms.map((f) => (
          <Row
            key={f.id}
            title={
              <Link to={`/firmalar/${f.id}`} className={linkClass}>
                {f.name}
              </Link>
            }
            detail={`${f.reasons.map((r) => REASON[r]).join(", ")} · ${dateFmt.format(new Date(f.created_at))} tarihinde kaydoldu`}
          >
            <Badge tone={STATUS[f.status].tone} dot>
              {STATUS[f.status].label}
            </Badge>
          </Row>
        ))}
      </Rows>
    </Block>
  );
}

function DataCalendar({ tenant, data }: { tenant: Tenant; data: Security }) {
  const left = data.ready_at
    ? Math.ceil((new Date(data.ready_at).getTime() - Date.now()) / DAY)
    : 0;
  const last = data.exports[0];
  return (
    <Block title="Veri takvimi" icon={CalendarCheck} bodyClassName={blockBodyClass}>
      <dl className="flex flex-col gap-4">
        <Item label="Veri kopyası">
          {last
            ? `${dateTimeFmt.format(new Date(last.at))}${last.sensitive ? ", gizli bilgilerle" : ""}`
            : tenant.status === "anonymized"
              ? "Kayıt yok"
              : "Firma sahibi hiç kopya indirmedi"}
          {data.exports.length > 1 && (
            <span className="block text-[0.8125rem] font-normal text-foreground-muted">
              Önceki:{" "}
              {data.exports
                .slice(1)
                .map((e) => dateFmt.format(new Date(e.at)))
                .join(", ")}
            </span>
          )}
        </Item>
        {data.locked_at && (
          <Item label="Kilitlendi">{dateTimeFmt.format(new Date(data.locked_at))}</Item>
        )}
        <Item label="Anonimleştirme">
          {data.anonymized_at
            ? `${dateTimeFmt.format(new Date(data.anonymized_at))} tarihinde yapıldı`
            : tenant.status === "anonymization_ready"
              ? "Hazır, HQ onayı bekliyor"
              : data.ready_at
                ? `${dateFmt.format(new Date(data.ready_at))} (${left > 0 ? `${left} gün kaldı` : "bugün"})`
                : "Takvim başlamadı"}
          {!data.anonymized_at && (
            <span className="block text-[0.8125rem] font-normal text-foreground-muted">
              {tenant.status === "anonymization_ready"
                ? "Genel sekmesindeki işlemlerden yapılır ve geri alınamaz."
                : "Firma 30 gün kilitli kalırsa anonimleştirmeye hazır olur. Ödeme gelirse takvim durur."}
            </span>
          )}
        </Item>
      </dl>
    </Block>
  );
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className="text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
