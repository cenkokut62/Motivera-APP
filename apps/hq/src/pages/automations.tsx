import {
  Alert,
  Avatar,
  Badge,
  Block,
  Checkbox,
  EmptyState,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Switch,
  toast,
} from "@motivera/ui";
import { ShieldCheck, UserRound, Users } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

interface AutoAssign {
  enabled: boolean;
  roles: { id: string; name: string; chosen: boolean; people: number; opens_firms: boolean }[];
  /** In turn: the first one gets the next firm. */
  queue: { id: string; name: string | null; last_at: string | null; firms: number }[];
}

const dayFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** /otomasyon — work HQ does by itself. */
export function AutomationsPage() {
  const allowed = useHq().permissions.has("hq.automations.manage");
  const [data, setData] = useState<AutoAssign>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await supabase.rpc("hq_auto_assign");
    setFailed(Boolean(res.error));
    if (!res.error) setData(res.data as AutoAssign);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  async function save(enabled: boolean, roleIds: string[], done: string) {
    setBusy(true);
    const { error } = await supabase.rpc("hq_set_auto_assign", {
      p_enabled: enabled,
      p_role_ids: roleIds,
    });
    if (error) toast.error("Kaydedilemedi, yeniden deneyin.");
    else {
      toast.success(done);
      await load();
    }
    setBusy(false);
  }

  if (!allowed)
    return (
      <Page title="Otomasyon">
        <p className="text-sm text-foreground-muted">Otomasyonları yönetme yetkiniz yok.</p>
      </Page>
    );

  const chosen = data?.roles.filter((r) => r.chosen).map((r) => r.id) ?? [];
  return (
    <Page
      title="Otomasyon"
      description="Motivera HQ'nun sizin yerinize kendiliğinden yaptığı işler."
    >
      {failed && (
        <Alert title="Otomasyon yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {!data && !failed && <OverviewSkeleton />}
      {data && (
        <>
          <Block
            title="Yeni firmaya sorumlu ata"
            note="Deneme kaydı açan her firma, seçtiğiniz rollerdeki kişilere sırayla verilir. Kişiye e-posta gider."
            icon={Users}
            action={
              <>
                <Badge tone={data.enabled ? "success" : "neutral"} dot>
                  {data.enabled ? "Açık" : "Kapalı"}
                </Badge>
                <Switch
                  aria-label="Yeni firmaya sorumlu ata"
                  checked={data.enabled}
                  disabled={busy || chosen.length === 0}
                  onCheckedChange={(on) =>
                    void save(on, chosen, on ? "Otomatik atama açıldı" : "Otomatik atama kapatıldı")
                  }
                />
              </>
            }
          >
            {chosen.length === 0 && (
              <p className="p-2.5 text-sm text-foreground-muted">
                Açmak için aşağıdan en az bir rol seçin.
              </p>
            )}
            {chosen.length > 0 && data.queue.length === 0 && (
              <div className="p-2.5">
                <Alert title="Atanacak kimse yok">
                  Seçtiğiniz rollerde firmaları görebilen ve hesabına giriş yapmış kimse yok. Yeni
                  firmalar sorumlusuz kalır.
                </Alert>
              </div>
            )}
            {data.queue.length > 0 && (
              <p className="p-2.5 text-sm">
                {data.enabled ? "Sıradaki yeni firma " : "Açarsanız ilk yeni firma "}
                <strong className="font-semibold">
                  {data.queue[0]!.name ?? "adsız kullanıcı"}
                </strong>{" "}
                adlı kişiye verilecek.
              </p>
            )}
          </Block>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Block title="Kimlere verilsin" note="Bir ya da daha çok rol seçin." icon={ShieldCheck}>
              <Rows>
                {data.roles.map((r) => (
                  <li key={r.id}>
                    <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control px-2.5 py-2.5 text-sm hover:bg-surface-muted has-disabled:cursor-not-allowed">
                      <Checkbox
                        className="mt-0.5"
                        checked={r.chosen}
                        disabled={busy || (!r.opens_firms && !r.chosen)}
                        onCheckedChange={(on) => {
                          const next = on ? [...chosen, r.id] : chosen.filter((x) => x !== r.id);
                          // Without a role there is nobody to choose, so it goes off.
                          const off = data.enabled && next.length === 0;
                          void save(
                            data.enabled && !off,
                            next,
                            off ? "Rol kalmadı, otomatik atama kapatıldı" : "Roller kaydedildi",
                          );
                        }}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium [overflow-wrap:anywhere]">{r.name}</span>
                        <span className="block text-[0.8125rem] text-foreground-muted">
                          {r.opens_firms
                            ? `${r.people} kişi`
                            : "Firmaları görme yetkisi yok, seçilemez"}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </Rows>
            </Block>
            <Block
              title="Atama sırası"
              note="En uzun süredir yeni firma almayan kişi öndedir. Elle yapılan atamalar sırayı değiştirmez."
              icon={UserRound}
            >
              {data.queue.length === 0 ? (
                <EmptyState
                  illustration="people"
                  title="Sıra boş"
                  description="Rol seçince o roldeki kişiler burada sıralanır."
                />
              ) : (
                <Rows>
                  {data.queue.map((p, i) => (
                    <Row
                      key={p.id}
                      lead={<Avatar id={p.id} name={p.name ?? "?"} />}
                      title={p.name ?? "Adsız kullanıcı"}
                      detail={`${p.firms} firmanın sorumlusu, ${
                        p.last_at
                          ? `son otomatik atama ${dayFmt.format(new Date(p.last_at))}`
                          : "henüz otomatik atama almadı"
                      }`}
                    >
                      <Badge tone={i === 0 ? "accent" : "neutral"}>
                        {i === 0 ? "Sıradaki" : `${i + 1}. sırada`}
                      </Badge>
                    </Row>
                  ))}
                </Rows>
              )}
            </Block>
          </div>
        </>
      )}
    </Page>
  );
}
