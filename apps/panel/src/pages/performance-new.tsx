import { Button, Field, Input, SearchSelect, Sheet, Switch, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { type Colleague, fail } from "./performance-data";
import { complete, type Draft, WeightedList } from "./performance-weighted";

/** Opening a period: dates, share of goals, competencies, switches and who is left out. */
export function NewPeriod({
  open,
  onOpenChange,
  people,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: Colleague[];
  onSaved: () => Promise<void>;
}) {
  const panel = usePanel();
  const [name, setName] = useState("");
  const [goalWeight, setGoalWeight] = useState("60");
  const [dates, setDates] = useState({ goals_due: "", review_due: "", calibration_due: "" });
  const [minDays, setMinDays] = useState("0");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [peers, setPeers] = useState(true);
  const [calibration, setCalibration] = useState(true);
  const [scope, setScope] = useState<{ included: number; out: number }>();
  const [list, setList] = useState<Draft[]>([
    { title: t("İletişim"), weight: "40" }, // i18n-stored
    { title: t("Ekip çalışması"), weight: "30" }, // i18n-stored
    { title: t("Sorumluluk"), weight: "30" }, // i18n-stored
  ]);
  const nameOf = (id: string) => {
    const e = people.find((x) => x.id === id);
    return e ? `${e.first_name} ${e.last_name}` : "";
  };

  useEffect(() => {
    if (!open) return;
    void supabase
      .rpc("perf_scope", {
        p_tenant_id: panel.tenantId,
        p_min_days: Number(minDays) || 0,
        p_excluded: excluded,
      })
      .then(({ data }) => setScope((data as typeof scope | null) ?? undefined));
  }, [open, panel.tenantId, minDays, excluded]);

  async function save() {
    const { error } = await supabase.rpc("perf_create", {
      p_tenant_id: panel.tenantId,
      p_name: name,
      p_goal_weight: Number(goalWeight),
      p_competencies: list.map((c) => ({ name: c.title, weight: Number(c.weight) })),
      p_options: {
        ...Object.fromEntries(Object.entries(dates).filter(([, v]) => v)),
        min_days: Number(minDays) || 0,
        excluded,
        use_peers: peers,
        use_calibration: calibration,
      },
    });
    if (error) return void fail(error);
    setName("");
    onOpenChange(false);
    toast.success(t("Dönem açıldı"));
    await onSaved();
  }

  const dateFields: [keyof typeof dates, string][] = [
    ["goals_due", t("Hedeflerin son günü")],
    ["review_due", t("Değerlendirmenin son günü")],
    ...(calibration
      ? [["calibration_due", t("Kalibrasyonun son günü")] as [keyof typeof dates, string]]
      : []),
  ];
  const ready = name.trim() && (Number(goalWeight) >= 100 || complete(list));

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("Yeni dönem")}
      description={t("Yönetici dönem açılırken belirlenir; sonradan gerekçeyle devredilebilir.")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("Vazgeç")}
          </Button>
          <Button disabled={!ready} onClick={() => void save()}>
            {t("Dönemi aç")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label={t("Dönem adı")}>
          {(p) => (
            <Input
              {...p}
              maxLength={100}
              placeholder={t("Örn. 2027 ilk yarı")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Hedeflerin payı (%)")}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={100}
                value={goalWeight}
                onChange={(e) => setGoalWeight(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("En az çalışma süresi (gün)")}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                value={minDays}
                onChange={(e) => setMinDays(e.target.value)}
              />
            )}
          </Field>
          {dateFields.map(([key, label]) => (
            <Field key={key} label={label}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={dates[key]}
                  onChange={(e) => setDates({ ...dates, [key]: e.target.value })}
                />
              )}
            </Field>
          ))}
        </div>
        {Number(goalWeight) < 100 && (
          <WeightedList noun={t("Yetkinlikler")} value={list} onChange={setList} />
        )}
        <label className="flex items-center justify-between gap-3 text-sm font-medium">
          {t("Arkadaş görüşü (360)")}
          <Switch checked={peers} onCheckedChange={setPeers} />
        </label>
        <label className="flex items-center justify-between gap-3 text-sm font-medium">
          {t("Kalibrasyon aşaması")}
          <Switch checked={calibration} onCheckedChange={setCalibration} />
        </label>
        <div className="flex flex-col gap-2">
          <SearchSelect
            label={t("Dönem dışı bırakılacak kişi")}
            placeholder={t("Dönem dışı bırakılacak kişi ekle")}
            value=""
            onChange={(id) => id && setExcluded((c) => (c.includes(id) ? c : [...c, id]))}
            options={people
              .filter((e) => !excluded.includes(e.id))
              .map((e) => ({ value: e.id, label: `${e.first_name} ${e.last_name}` }))}
          />
          {excluded.map((id) => (
            <p key={id} className="flex items-center justify-between gap-2 text-sm">
              {nameOf(id)}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setExcluded((c) => c.filter((x) => x !== id))}
              >
                {t("Kaldır")}
              </Button>
            </p>
          ))}
        </div>
        {scope && (
          <p className="text-sm text-foreground-muted" aria-live="polite">
            {t("{n} kişi döneme alınır, {m} kişi dışarıda kalır.", {
              n: scope.included,
              m: scope.out,
            })}
          </p>
        )}
      </div>
    </Sheet>
  );
}
