import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Page,
  Row,
  Rows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { CalendarDays, Trash2 } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

interface Holiday {
  day: string;
  name: string;
  half_day: boolean;
}

const dayFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", weekday: "long" });

/** /tatiller — the public holidays every firm's calendar, leave and flow times use. */
export function HolidaysPage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.holidays.manage");
  const [rows, setRows] = useState<Holiday[]>();
  const [failed, setFailed] = useState(false);
  const next = String(new Date().getFullYear() + 1);
  const [year, setYear] = useState(String(new Date().getFullYear()));

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("holidays")
      .select("day, name, half_day")
      .order("day");
    setFailed(Boolean(error));
    if (!error) setRows(data);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, hq.revision]);

  if (!allowed)
    return (
      <Page title="Resmi tatiller">
        <p className="text-sm text-foreground-muted">Tatilleri yönetme yetkiniz yok.</p>
      </Page>
    );

  // This year and the next two are always offered, so an empty year can be filled.
  const now = new Date().getFullYear();
  const years = [
    ...new Set([...(rows ?? []).map((r) => r.day.slice(0, 4)), `${now}`, next, `${now + 2}`]),
  ].sort();

  return (
    <Page
      title="Resmi tatiller"
      description="Tüm firmaların izin günü, akış süresi ve çalışma takvimi hesabı bu listeye göre yapılır."
    >
      {failed && <Alert>Tatiller yüklenemedi. Sayfayı yenileyin.</Alert>}
      {rows && !rows.some((r) => r.day.startsWith(next)) && (
        <Alert tone="info">
          {next} yılının tatilleri girilmedi. Girilene kadar o yılın tatil günleri iş günü sayılır.
        </Alert>
      )}
      {rows && (
        <Tabs value={year} onValueChange={setYear}>
          <TabsList aria-label="Yıl">
            {years.map((y) => (
              <TabsTrigger key={y} value={y}>
                {y}
              </TabsTrigger>
            ))}
          </TabsList>
          {years.map((y) => (
            <TabsContent key={y} value={y}>
              <Year year={y} rows={rows.filter((r) => r.day.startsWith(y))} onChange={load} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </Page>
  );
}

function Year({
  year,
  rows,
  onChange,
}: {
  year: string;
  rows: Holiday[];
  onChange: () => Promise<void>;
}) {
  const [day, setDay] = useState("");
  const [name, setName] = useState("");
  const [half, setHalf] = useState(false);
  const [error, setError] = useState<string>();
  const [removing, setRemoving] = useState<Holiday>();

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!day.startsWith(year) || !name.trim())
      return setError(`${year} yılından bir tarih ve ad yazın`);
    const { error: err } = await supabase.rpc("hq_save_holiday", {
      p_day: day,
      p_name: name,
      p_half_day: half,
    });
    if (err) return setError("Kaydedilemedi");
    setError(undefined);
    setDay("");
    setName("");
    setHalf(false);
    void onChange();
  }

  async function remove(h: Holiday) {
    const { error: err } = await supabase.rpc("hq_delete_holiday", { p_day: h.day });
    if (err) return toast.error("Silinemedi");
    toast.success("Tatil silindi", { description: h.name });
    setRemoving(undefined);
    void onChange();
  }

  return (
    <div className="flex flex-col gap-4">
      <Block
        as="form"
        noValidate
        onSubmit={add}
        title="Gün ekle"
        icon={CalendarDays}
        note="Aynı tarih yeniden girilirse üzerine yazılır. Dini bayram tarihlerini Diyanet duyurusundan girin."
        bodyClassName={blockBodyClass}
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Tarih" error={error}>
            {(p) => (
              <Input
                {...p}
                type="date"
                min={`${year}-01-01`}
                max={`${year}-12-31`}
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            )}
          </Field>
          <Field label="Ad" className="min-w-56 flex-1">
            {(p) => (
              <Input
                {...p}
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} />
            Yarım gün (13.00'e kadar)
          </label>
          <Button type="submit">Ekle</Button>
        </div>
      </Block>
      <Block title={`${year} tatilleri`} icon={CalendarDays} note={`${rows.length} gün`}>
        {rows.length === 0 ? (
          <p className="px-4 py-3 text-sm text-foreground-muted">Bu yıl için gün girilmedi.</p>
        ) : (
          <Rows>
            {rows.map((h) => (
              <Row key={h.day} title={h.name} detail={dayFmt.format(new Date(`${h.day}T00:00:00`))}>
                {h.half_day && <Badge>Yarım gün</Badge>}
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`${h.name} gününü sil`}
                  onClick={() => setRemoving(h)}
                >
                  <Trash2 />
                </Button>
              </Row>
            ))}
          </Rows>
        )}
      </Block>
      <ConfirmDialog
        icon={<Trash2 />}
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title="Tatil silinsin mi?"
        description={
          removing ? `${removing.name}, ${dayFmt.format(new Date(`${removing.day}T00:00:00`))}` : ""
        }
        points={[
          "Gün tüm firmalarda yeniden iş günü sayılır.",
          "İzin günü ve akış süresi hesapları buna göre değişir.",
        ]}
        confirmLabel="Günü sil"
        onConfirm={() => removing && void remove(removing)}
      />
    </div>
  );
}
