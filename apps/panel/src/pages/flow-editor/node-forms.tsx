import {
  Button,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@motivera/ui";
import { Plus, X } from "@motivera/ui/icons";
import { type ExprContext, ExprField } from "./expr";
import { type FlowNode, omit } from "./flow-model";

export interface Lookups {
  roles: { id: string; name: string }[];
  positions: { id: string; name: string }[];
  people: { id: string; name: string }[];
}

type Obj = Record<string, unknown>;
interface Props {
  node: FlowNode;
  onChange: (n: FlowNode) => void;
  ctx: ExprContext;
  lookups: Lookups;
}

// Mirrors private.flow_read_fields (database): the readable fields per source.
export const READ_FIELDS: Record<string, string[]> = {
  employee: [
    "first_name",
    "last_name",
    "employee_no",
    "title",
    "hire_date",
    "group_seniority_date",
    "contract_type",
    "contract_end_date",
    "probation_end_date",
    "work_mode",
    "status",
    "leave_date",
    "leave_reason",
    "organization_id",
    "department_id",
    "team_id",
    "position_id",
    "location_id",
    "manager_employee_id",
    "deputy_employee_id",
    "education_level",
    "salary_band_id",
    "cost_center_id",
    "birth_date",
    "gender",
    "nationality",
    "marital_status",
    "children_count",
    "city",
    "retired",
  ],
  salary: ["net", "gross", "currency", "pay_type", "valid_from"],
  discipline: ["count", "last_issued_on"],
  runs: ["count", "last_started_at"],
  leave: ["balance", "pending", "days", "single", "overlap", "span", "hours", "month_hours"],
  expense: ["budget", "spent", "over"],
};
const SOURCES: [string, string][] = [
  ["employee", "Personel kartı"],
  ["salary", "Maaş (yalnızca hesapta kullanılır)"],
  ["discipline", "Disiplin kayıtları"],
  ["runs", "Geçmiş talepler"],
  ["leave", "İzin bakiyesi ve gün sayımı (izin şablonundan gelir)"],
  ["expense", "Bölümün aylık masraf bütçesi"],
];
const CHANNELS: [string, string][] = [
  ["email", "E-posta"],
  ["sms", "SMS"],
  ["push", "Bildirim (mobil)"],
  ["webhook", "Webhook"],
];
const KINDS: [string, string][] = [
  ["manager", "Talep edenin yöneticisi"],
  ["department_head", "Departman müdürü"],
  ["role", "Belirli bir rol"],
  ["position", "Belirli bir pozisyon"],
  ["person", "Belirli bir kişi"],
];

export function Pick({
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      {(p) => (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger id={p.id}>
            <SelectValue placeholder={placeholder ?? "Seçin"} />
          </SelectTrigger>
          <SelectContent>
            {options.map(([k, l]) => (
              <SelectItem key={k} value={k}>
                {l}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

export function Num({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: unknown;
  onChange: (v: number | undefined) => void;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <Input
          {...p}
          type="number"
          value={typeof value === "number" ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      )}
    </Field>
  );
}

export function Rows<T>({
  items,
  onChange,
  blank,
  add,
  children,
}: {
  items: T[];
  onChange: (l: T[]) => void;
  blank: T;
  add: string;
  children: (item: T, set: (v: T) => void, i: number) => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((it, i) => (
        <div
          key={i}
          className="relative flex flex-col gap-2 rounded-card border border-border p-3 pr-9"
        >
          {children(it, (v) => onChange(items.map((x, j) => (j === i ? v : x))), i)}
          <button
            type="button"
            aria-label="Kaldır"
            className="absolute top-2 right-2 rounded p-1 text-foreground-muted hover:bg-surface-muted"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        onClick={() => onChange([...items, blank])}
      >
        <Plus />
        {add}
      </Button>
    </div>
  );
}

export function NodeForm({ node, onChange, ctx, lookups }: Props) {
  const set = (patch: Obj) => onChange({ ...node, ...patch } as FlowNode);
  const n = node as Obj;
  switch (node.type) {
    case "compute": {
      const assign = Object.entries((n.assign as Obj) ?? {});
      return (
        <Rows
          items={assign}
          blank={["", 0] as [string, unknown]}
          add="Değer ekle"
          onChange={(l) => set({ assign: Object.fromEntries(l.filter(([k]) => k !== "")) })}
        >
          {([k, v], put) => (
            <>
              <Field label="Değerin adı">
                {(p) => (
                  <Input
                    {...p}
                    value={k}
                    onChange={(e) => put([e.target.value.replace(/\W/g, "_"), v])}
                  />
                )}
              </Field>
              <ExprField label="Hesaplama" value={v} ctx={ctx} onChange={(x) => put([k, x])} />
            </>
          )}
        </Rows>
      );
    }
    case "condition":
      return (
        <Rows
          items={(n.branches as Obj[]) ?? []}
          blank={{ when: true }}
          add="Koşul ekle"
          onChange={(branches) => set({ branches })}
        >
          {(b, put, i) => (
            <ExprField
              label={`Koşul ${i + 1}`}
              value={b.when}
              ctx={ctx}
              onChange={(when) => put({ ...b, when })}
            />
          )}
        </Rows>
      );
    case "wait":
      return (
        <>
          <Pick
            label="Ne zamana kadar"
            value={"until" in n ? "until" : "seconds"}
            options={[
              ["seconds", "Belirli bir süre (saniye)"],
              ["until", "Belirli bir tarihe kadar"],
            ]}
            onChange={(k) => {
              const rest = omit(n, "seconds", "until");
              onChange({ ...rest, [k]: k === "seconds" ? 3600 : "" } as FlowNode);
            }}
          />
          <ExprField
            label="Süre ya da tarih"
            value={n.seconds ?? n.until}
            ctx={ctx}
            onChange={(v) => set({ ["until" in n ? "until" : "seconds"]: v })}
          />
        </>
      );
    case "notify":
      return (
        <>
          <Pick
            label="Kanal"
            value={String(n.channel)}
            options={CHANNELS}
            onChange={(channel) => set({ channel })}
          />
          <Field label="Şablon kodu" hint="Sistemde tanımlı bildirim şablonlarından biri">
            {(p) => (
              <Input
                {...p}
                value={String(n.template ?? "")}
                onChange={(e) => set({ template: e.target.value })}
              />
            )}
          </Field>
          <ExprField label="Alıcı" value={n.to} ctx={ctx} onChange={(to) => set({ to })} />
        </>
      );
    case "read": {
      const fields = Object.entries((n.fields as Obj) ?? {}) as [string, string][];
      const source = String(n.source);
      return (
        <>
          <Pick
            label="Nereden okunsun"
            value={source}
            options={SOURCES}
            onChange={(s) => set({ source: s, fields: {} })}
          />
          {source === "discipline" && (
            <Num
              label="Son kaç ay"
              value={n.since_months}
              onChange={(v) => set({ since_months: v })}
            />
          )}
          {source === "runs" && (
            <Num
              label="Son kaç gün (boşsa tümü)"
              value={n.since_days}
              onChange={(v) => set({ since_days: v })}
            />
          )}
          <Rows
            items={fields}
            blank={["", READ_FIELDS[source]![0]!] as [string, string]}
            add="Alan ekle"
            onChange={(l) => set({ fields: Object.fromEntries(l.filter(([k]) => k !== "")) })}
          >
            {([k, f], put) => (
              <>
                <Field label="Değerin adı">
                  {(p) => (
                    <Input
                      {...p}
                      value={k}
                      onChange={(e) => put([e.target.value.replace(/\W/g, "_"), f])}
                    />
                  )}
                </Field>
                <Pick
                  label="Okunacak alan"
                  value={f}
                  options={READ_FIELDS[source]!.map((x) => [x, x])}
                  onChange={(v) => put([k, v])}
                />
              </>
            )}
          </Rows>
        </>
      );
    }
    case "approval": {
      const sla = (n.sla as Obj | undefined) ?? undefined;
      return (
        <>
          <Rows
            items={(n.approvers as Obj[]) ?? []}
            blank={{ kind: "manager" }}
            add="Onaylayıcı ekle"
            onChange={(approvers) => set({ approvers })}
          >
            {(a, put) => {
              const list =
                a.kind === "role"
                  ? lookups.roles
                  : a.kind === "position"
                    ? lookups.positions
                    : lookups.people;
              return (
                <>
                  <Pick
                    label="Kim onaylar"
                    value={String(a.kind)}
                    options={KINDS}
                    onChange={(kind) => put({ kind })}
                  />
                  {(a.kind === "role" || a.kind === "position" || a.kind === "person") && (
                    <Pick
                      label="Seçim"
                      value={String(a.id ?? "")}
                      options={list.map((x) => [x.id, x.name])}
                      onChange={(id) => put({ ...a, id })}
                    />
                  )}
                </>
              );
            }}
          </Rows>
          <Pick
            label="Birden fazla onaylayıcı varsa"
            value={String(n.quorum ?? "any")}
            options={[
              ["any", "Biri yeterli"],
              ["all", "Hepsi onaylamalı"],
            ]}
            onChange={(quorum) => set({ quorum })}
          />
          <Num
            label="Yanıt süresi (saat)"
            hint="Boş bırakırsanız süre sınırı olmaz"
            value={sla?.hours}
            onChange={(hours) => {
              const rest = omit(n, "sla", "on_timeout");
              onChange(
                (hours === undefined
                  ? rest
                  : {
                      ...rest,
                      sla: { hours, mode: sla?.mode ?? "business" },
                      on_timeout: n.on_timeout,
                    }) as FlowNode,
              );
            }}
          />
          {sla && (
            <>
              <Pick
                label="Süre nasıl sayılır"
                value={String(sla.mode ?? "business")}
                options={[
                  ["business", "İş saati"],
                  ["calendar", "Takvim saati"],
                ]}
                onChange={(mode) => set({ sla: { ...sla, mode } })}
              />
              <Pick
                label="Süre dolunca"
                value={String(n.on_timeout ?? "escalate")}
                options={[
                  ["escalate", "Üst yöneticiye aktar"],
                  ["approve", "Otomatik onayla"],
                  ["reject", "Otomatik reddet"],
                  ["remind", "Yalnızca hatırlat"],
                ]}
                onChange={(on_timeout) => set({ on_timeout })}
              />
            </>
          )}
        </>
      );
    }
    case "rules":
      return (
        <>
          <Rows
            items={(n.checks as Obj[]) ?? []}
            blank={{ id: "", label: "", ok: true, exception: true }}
            add="Kural ekle"
            onChange={(checks) => set({ checks })}
          >
            {(c, put) => (
              <>
                <div className="flex gap-2">
                  <Field label="Kod" className="w-24 shrink-0">
                    {(p) => (
                      <Input
                        {...p}
                        value={String(c.id)}
                        onChange={(e) => put({ ...c, id: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label="Kuralın adı" className="min-w-0 flex-1">
                    {(p) => (
                      <Input
                        {...p}
                        value={String(c.label)}
                        onChange={(e) => put({ ...c, label: e.target.value })}
                      />
                    )}
                  </Field>
                </div>
                <ExprField
                  label="Şart sağlanıyor ise doğru"
                  value={c.ok}
                  ctx={ctx}
                  onChange={(ok) => put({ ...c, ok })}
                />
                <label className="flex items-center gap-2 text-sm">
                  <Switch
                    checked={c.exception === true}
                    onCheckedChange={(exception) => put({ ...c, exception })}
                  />
                  Bu şart için istisna istenebilir
                </label>
              </>
            )}
          </Rows>
          <Num
            label="İstisna kararı için bekleme (saat)"
            hint="Boşsa 48 saat"
            value={n.wait_hours}
            onChange={(v) => set({ wait_hours: v })}
          />
        </>
      );
    case "end":
      return (
        <Pick
          label="Sonuç"
          value={String(n.outcome)}
          options={[
            ["approved", "Onaylandı"],
            ["rejected", "Reddedildi"],
            ["completed", "Tamamlandı"],
          ]}
          onChange={(outcome) => set({ outcome })}
        />
      );
  }
}
