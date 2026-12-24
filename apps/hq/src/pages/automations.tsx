import {
  AUTOMATION_EVENTS,
  AUTOMATION_PRESETS,
  type AutomationEvent,
  type AutomationNames,
  type AutomationRule,
  describeAutomation,
  describeResults,
} from "@motivera/shared";
import {
  Alert,
  type AnimatedIcon,
  Badge,
  Block,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  IconTile,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@motivera/ui";
import {
  ClipboardList,
  CreditCard,
  FileClock,
  Headphones,
  Hourglass,
  House,
  ListFilter,
  Plus,
  TriangleAlert,
  Users,
  Zap,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { AutoAssignSettings } from "./auto-assign";

export interface SavedRule extends AutomationRule {
  id: string;
  enabled: boolean;
  runs: number;
  /** In the last 7 days. */
  failed: number;
  last_at: string | null;
}
interface Run {
  id: string;
  /** null: the rule was deleted. */
  rule_id: string | null;
  rule: string;
  firm_id: string;
  firm: string;
  at: string;
  results: Record<string, string | number> | null;
  failed: boolean;
}
export interface Automations extends AutomationNames {
  rules: SavedRule[];
  runs: Run[];
  roles: { id: string; name: string; people: number }[];
  tags: string[];
  /** Somebody is in the turn of AutoAssignSettings. */
  turn: boolean;
}

export const EVENT_ICON: Record<AutomationEvent, AnimatedIcon> = {
  new_firm: House,
  trial_ending: Hourglass,
  at_risk: TriangleAlert,
  payment_failed: CreditCard,
  setup_open: ClipboardList,
  low_rating: Headphones,
};

const timeFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});
const ALL = "all";

/** hq.tenants.view is needed too: the preview and the history name firms. */
export const useCanAutomate = () => {
  const { permissions } = useHq();
  return permissions.has("hq.automations.manage") && permissions.has("hq.tenants.view");
};

export function useAutomations(allowed: boolean) {
  const [data, setData] = useState<Automations>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const res = await supabase.rpc("hq_automations");
    setFailed(Boolean(res.error));
    if (!res.error) setData(res.data as Automations);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);
  return { data, failed, load };
}

export interface Preview {
  total: number;
  waiting: number;
  firms: { id: string; name: string }[];
}
/** Only the rule itself, without the id and figures of a saved one. */
const ruleOf = ({ name, event, threshold, conditions, actions }: AutomationRule) => ({
  name,
  event,
  threshold,
  conditions,
  actions,
});
export const previewAutomation = (id: string | null, rule: AutomationRule) =>
  supabase.rpc("hq_preview_automation", { p_id: id, p_rule: ruleOf(rule) });

const saveError = (code: string) =>
  code === "22023"
    ? "Kural bu haliyle çalışamaz. Seçtiğiniz kişi ekipten ayrılmış olabilir, kuralı açıp yeniden seçin."
    : "Kural kaydedilemedi, yeniden deneyin.";

/** Saves a rule. Before it starts to work, asks about the firms that are in the state already. */
export function useSaveAutomation(onSaved: (id: string, enabled: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<(Preview & { id: string | null; rule: AutomationRule }) | null>(
    null,
  );

  async function commit(
    id: string | null,
    rule: AutomationRule,
    enabled: boolean,
    include: boolean,
  ) {
    setBusy(true);
    const { data, error } = await supabase.rpc("hq_save_automation", {
      p_id: id,
      p_rule: ruleOf(rule),
      p_enabled: enabled,
      p_include_current: include,
    });
    setBusy(false);
    if (error) return void toast.error(saveError(error.code));
    setAsk(null);
    onSaved(data as string, enabled);
  }
  async function save(id: string | null, rule: AutomationRule, enabled: boolean) {
    if (!enabled) return commit(id, rule, false, false);
    setBusy(true);
    const { data, error } = await previewAutomation(id, rule);
    setBusy(false);
    if (error) return void toast.error(saveError(error.code));
    const preview = data as Preview;
    if (preview.waiting > 0) setAsk({ ...preview, id, rule });
    else await commit(id, rule, true, true);
  }

  const dialog = (
    <Dialog open={ask !== null} onOpenChange={(o) => !o && !busy && setAsk(null)}>
      {ask && (
        <DialogContent
          icon={EVENT_ICON[ask.rule.event]}
          title={`${ask.waiting} firma şu an bu durumda. Onlar için de çalışsın mı?`}
          description="Kural bundan sonra bu duruma giren her firma için zaten çalışır."
          footer={
            <>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void commit(ask.id, ask.rule, true, false)}
              >
                Yalnızca yeni girenler
              </Button>
              <Button disabled={busy} onClick={() => void commit(ask.id, ask.rule, true, true)}>
                {ask.waiting} firma için de çalıştır
              </Button>
            </>
          }
        >
          <p className="text-sm text-foreground-muted">
            {ask.waiting === ask.total
              ? `${firmNames(ask)}.`
              : `Kurala uyan ${ask.total} firmanın kalanı için bu kural zaten çalıştı.`}{" "}
            Çalıştırırsanız işler en geç 15 dakika içinde yapılır.
            {ask.rule.actions.firm_email &&
              " Bu kural firma sahiplerine e-posta gönderir, onlara da gider."}
          </p>
        </DialogContent>
      )}
    </Dialog>
  );
  return { busy, save, dialog };
}

/** "Kaya Tekstil, Ege Lojistik ve 3 firma daha" */
export function firmNames({ total, firms }: Preview) {
  const more = total - firms.length;
  const names = firms.map((f) => f.name).join(", ");
  return more > 0 ? `${names} ve ${more} firma daha` : names;
}

/** /otomasyon — work HQ does by itself. */
export function AutomationsPage() {
  const manage = useHq().permissions.has("hq.automations.manage");
  const allowed = useCanAutomate();
  const { data, failed, load } = useAutomations(allowed);
  const [query, setQuery] = useSearchParams();

  if (!manage)
    return (
      <Page title="Otomasyon">
        <p className="text-sm text-foreground-muted">Otomasyonları yönetme yetkiniz yok.</p>
      </Page>
    );
  const tab = ["atama", "gecmis"].find((t) => t === query.get("bolum")) ?? "kurallar";
  const rest = failed ? (
    <Alert title="Otomasyon yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
  ) : !allowed ? (
    <p className="text-sm text-foreground-muted">
      Kuralları görmek için firmaları görme yetkisi de gerekir.
    </p>
  ) : (
    <OverviewSkeleton />
  );
  return (
    <Page
      title="Otomasyon"
      description="Motivera HQ'nun sizin yerinize kendiliğinden yaptığı işler. Kurallar 15 dakikada bir kontrol edilir."
      actions={
        allowed && (
          <Button asChild>
            <Link to="/otomasyon/yeni">
              <Plus />
              Kural oluştur
            </Link>
          </Button>
        )
      }
    >
      <Tabs
        value={tab}
        onValueChange={(t) => setQuery(t === "kurallar" ? {} : { bolum: t }, { replace: true })}
      >
        <TabsList aria-label="Otomasyon bölümleri">
          <TabsTrigger value="kurallar" icon={<Zap />}>
            Kurallar
          </TabsTrigger>
          <TabsTrigger value="atama" icon={<Users />}>
            Sorumlu atama
          </TabsTrigger>
          <TabsTrigger value="gecmis" icon={<FileClock />}>
            Çalışma geçmişi
          </TabsTrigger>
        </TabsList>
        <TabsContent value="kurallar">
          {data && !failed ? <RuleList data={data} reload={load} /> : rest}
        </TabsContent>
        <TabsContent value="atama">
          <AutoAssignSettings />
        </TabsContent>
        <TabsContent value="gecmis">{data && !failed ? <History data={data} /> : rest}</TabsContent>
      </Tabs>
    </Page>
  );
}

function RuleList({ data, reload }: { data: Automations; reload: () => Promise<void> }) {
  const { busy, save, dialog } = useSaveAutomation((_, enabled) => {
    toast.success(enabled ? "Kural açıldı" : "Kural kapatıldı");
    void reload();
  });
  return (
    <div className="flex flex-col gap-5">
      <Block
        title="Kurallarınız"
        note="Bir firma aynı durumda kaldığı sürece kural onun için bir kez çalışır."
        icon={Zap}
      >
        {data.rules.length === 0 ? (
          <EmptyState
            illustration="flow"
            title="Henüz kural yok"
            description="Aşağıdaki hazır kurallardan biriyle başlayın ya da kendi kuralınızı oluşturun."
          />
        ) : (
          <Rows>
            {data.rules.map((r) => {
              const say = describeAutomation(r, data);
              return (
                <Row
                  key={r.id}
                  lead={<IconTile icon={EVENT_ICON[r.event]} size="md" />}
                  title={
                    <Link className="hover:underline" to={`/otomasyon/${r.id}`}>
                      {r.name}
                    </Link>
                  }
                  detail={
                    <>
                      <span className="block">
                        {say.when} ({say.who}): {say.what.join(", ")}.
                      </span>
                      <span className="block">
                        {r.last_at ? (
                          <>
                            <Link
                              className={linkClass}
                              to={`/otomasyon?bolum=gecmis&kural=${r.id}`}
                            >
                              {r.runs} kez çalıştı
                            </Link>
                            , son {timeFmt.format(new Date(r.last_at))}
                          </>
                        ) : (
                          "Henüz çalışmadı"
                        )}
                      </span>
                    </>
                  }
                >
                  {r.failed > 0 && <Badge tone="danger">Bu hafta {r.failed} hata</Badge>}
                  <Badge tone={r.enabled ? "success" : "neutral"} dot>
                    {r.enabled ? "Açık" : "Kapalı"}
                  </Badge>
                  <Switch
                    aria-label={`${r.name}: açık`}
                    checked={r.enabled}
                    disabled={busy}
                    onCheckedChange={(on) => void save(r.id, r, on)}
                  />
                </Row>
              );
            })}
          </Rows>
        )}
      </Block>
      <Block
        title="Hazır kurallar"
        note="Seçince ayarları dolu açılır, istediğiniz gibi değiştirip kaydedersiniz."
        icon={ClipboardList}
      >
        <Rows>
          {Object.entries(AUTOMATION_PRESETS).map(([key, p]) => (
            <Row
              key={key}
              lead={<IconTile icon={EVENT_ICON[p.rule.event]} />}
              title={p.rule.name}
              detail={`${AUTOMATION_EVENTS[p.rule.event].label} çalışır. ${p.about}`}
            >
              <Button asChild size="sm" variant="secondary">
                <Link to={`/otomasyon/yeni?hazir=${key}`} aria-label={`${p.rule.name}: kullan`}>
                  Kullan
                </Link>
              </Button>
            </Row>
          ))}
        </Rows>
      </Block>
      {dialog}
    </div>
  );
}

function History({ data }: { data: Automations }) {
  const [query, setQuery] = useSearchParams();
  const chosen = data.rules.find((r) => r.id === query.get("kural"))?.id ?? ALL;
  const runs = data.runs.filter((r) => chosen === ALL || r.rule_id === chosen);
  return (
    <Block
      title="Çalışma geçmişi"
      note="Bütün kuralların son 100 çalışması içinden gösterilir."
      icon={FileClock}
      action={
        data.rules.length > 1 && (
          <Select
            value={chosen}
            onValueChange={(v) =>
              setQuery({ bolum: "gecmis", ...(v !== ALL && { kural: v }) }, { replace: true })
            }
          >
            <SelectTrigger size="sm" aria-label="Gösterilen kural" className="w-56 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Bütün kurallar</SelectItem>
              {data.rules.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    >
      {runs.length === 0 ? (
        <EmptyState
          illustration="clear"
          title="Kayıt yok"
          description="Bir kural çalışınca hangi firma için ne yaptığı burada görünür."
        />
      ) : (
        <Rows>
          {runs.map((r) => {
            const event = data.rules.find((x) => x.id === r.rule_id)?.event;
            return (
              <Row
                key={r.id}
                lead={
                  <IconTile
                    icon={event ? EVENT_ICON[event] : ListFilter}
                    tone={r.failed ? "danger" : "neutral"}
                  />
                }
                title={
                  <Link className="hover:underline" to={`/firmalar/${r.firm_id}?bolum=takip`}>
                    {r.firm}
                  </Link>
                }
                detail={
                  <>
                    {r.rule}:{" "}
                    {r.failed
                      ? "çalışamadı, hiçbir işlem yapılmadı"
                      : describeResults(r.results ?? {}).join(", ")}
                  </>
                }
              >
                {r.failed && <Badge tone="danger">Hata</Badge>}
                <time dateTime={r.at} className="text-[0.8125rem] text-foreground-muted">
                  {timeFmt.format(new Date(r.at))}
                </time>
              </Row>
            );
          })}
        </Rows>
      )}
    </Block>
  );
}
