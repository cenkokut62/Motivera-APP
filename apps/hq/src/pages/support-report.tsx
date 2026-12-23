import { SUPPORT_CATEGORIES, type SupportCategory, supportDuration } from "@motivera/shared";
import {
  Alert,
  Block,
  Button,
  EmptyState,
  Figure,
  Figures,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@motivera/ui";
import {
  ArrowLeft,
  CircleCheck,
  Clock,
  Headphones,
  House,
  PartyPopper,
  Tag,
} from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { Empty } from "./overview";

/** Median times are in seconds; null when no ticket has the value. */
interface Group {
  opened: number;
  answer: number | null;
  rating: number | null;
}
interface Report extends Group {
  solved: number;
  unanswered: number;
  solve: number | null;
  /** How many gave 1, 2, 3, 4 and 5. */
  ratings: number[];
  categories: (Group & { category: SupportCategory })[];
  firms: (Group & { name: string })[];
}
const PERIODS = { 30: "Son 30 gün", 90: "Son 90 gün", 365: "Son 1 yıl" };
const points = (n: number | null) =>
  n === null ? "Puan yok" : `${n.toLocaleString("tr-TR")} puan`;

/** /destek/rapor — how fast the team answers and what the firms think of it. */
export function SupportReportPage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.support.view") || hq.permissions.has("hq.support.manage");
  const [days, setDays] = useState("30");
  const [data, setData] = useState<Report>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void supabase.rpc("hq_support_report", { p_days: Number(days) }).then(({ data: d, error }) => {
      if (!live) return;
      setFailed(!!error);
      // Never the numbers of one period under the name of another.
      setData(error ? undefined : (d as Report));
    });
    return () => {
      live = false;
    };
  }, [allowed, days, hq.revision]);

  const rated = data?.ratings.reduce((a, b) => a + b, 0) ?? 0;
  return (
    <Page
      title="Destek raporu"
      description="Seçilen dönemde açılan kayıtlar. Süreler ortanca değerdir ve mesai dışını da sayar; otomatik mesajlar yanıt sayılmaz."
      actions={
        <>
          <Button asChild variant="ghost">
            <Link to="/destek">
              <ArrowLeft />
              Destek kayıtları
            </Link>
          </Button>
          {allowed && (
            <Select
              value={days}
              onValueChange={(v) => {
                setData(undefined);
                setDays(v);
              }}
            >
              <SelectTrigger className="w-40" aria-label="Dönem">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(PERIODS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </>
      }
    >
      {!allowed && (
        <p className="text-sm text-foreground-muted">Destek raporunu görüntüleme yetkiniz yok.</p>
      )}
      {failed && <Alert>Rapor yüklenemedi, sayfayı yenileyin.</Alert>}
      {allowed && !data && !failed && <OverviewSkeleton />}
      {data?.opened === 0 && (
        <EmptyState
          illustration="inbox"
          title="Bu dönemde destek kaydı yok"
          description={
            days === "365"
              ? "Firmalar kayıt açınca süreler ve puanlar burada görünür."
              : "Daha uzun bir dönem seçebilirsiniz."
          }
        />
      )}
      {data && data.opened > 0 && (
        <div className="flex flex-col gap-4">
          <Figures>
            <Figure
              icon={Headphones}
              label="Açılan kayıt"
              value={data.opened}
              note={
                data.unanswered
                  ? `${data.unanswered} kayıt ilk yanıtını bekliyor`
                  : "İlk yanıtını bekleyen yok"
              }
            />
            <Figure
              icon={Clock}
              label="İlk yanıt süresi"
              value={supportDuration(data.answer)}
              note="Kayıtların yarısı bundan kısa sürede yanıtlandı"
            />
            <Figure
              icon={CircleCheck}
              label="Çözüm süresi"
              value={supportDuration(data.solve)}
              note={`${data.solved} kayıt çözüldü`}
            />
            <Figure
              icon={PartyPopper}
              label="Memnuniyet"
              value={data.rating === null ? "–" : `${data.rating.toLocaleString("tr-TR")} / 5`}
              note={rated ? `${rated} değerlendirmenin ortalaması` : "Henüz değerlendirme yok"}
            />
          </Figures>
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <Block title="Konuya göre" icon={Tag}>
              <Rows>
                {data.categories.map((c) => (
                  <GroupRow key={c.category} title={SUPPORT_CATEGORIES[c.category]} group={c} />
                ))}
              </Rows>
            </Block>
            <div className="flex min-w-0 flex-col gap-4">
              <Block title="En çok kayıt açan firmalar" icon={House}>
                <Rows>
                  {data.firms.map((f, i) => (
                    <GroupRow key={i} title={f.name} group={f} />
                  ))}
                </Rows>
              </Block>
              <Block title="Verilen puanlar" icon={PartyPopper}>
                {rated === 0 ? (
                  <Empty>Kayıt çözülünce firma 1 ile 5 arasında puan verebilir.</Empty>
                ) : (
                  <Rows>
                    {[5, 4, 3, 2, 1].map((n) => (
                      <Row key={n} title={`${n} puan`}>
                        <span
                          aria-hidden
                          className="h-1.5 w-28 overflow-hidden rounded-full bg-border sm:w-48"
                        >
                          <span
                            className="block h-full rounded-full bg-primary"
                            style={{ width: `${(data.ratings[n - 1]! / rated) * 100}%` }}
                          />
                        </span>
                        <span className="w-8 text-right text-sm font-medium tabular-nums">
                          {data.ratings[n - 1]}
                        </span>
                      </Row>
                    ))}
                  </Rows>
                )}
              </Block>
            </div>
          </div>
        </div>
      )}
    </Page>
  );
}

function GroupRow({ title, group: g }: { title: string; group: Group }) {
  return (
    <Row
      title={title}
      detail={`${g.answer === null ? "Henüz yanıt yok" : `İlk yanıt ${supportDuration(g.answer)}`}, ${points(g.rating).toLocaleLowerCase("tr-TR")}`}
    >
      <span className="text-sm font-medium tabular-nums">{g.opened} kayıt</span>
    </Row>
  );
}
