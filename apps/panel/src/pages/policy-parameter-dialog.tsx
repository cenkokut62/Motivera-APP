import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  toast,
} from "@motivera/ui";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { parseOptions } from "./employee-form";
import { own } from "./payroll-section";
import {
  CODE_PATTERN,
  emptyValue,
  nextCode,
  PARAM_TYPE_LABEL,
  type ParamType,
  type ParamValue,
  type PolicyParameter,
  valueError,
} from "./policy-values";

export interface Named {
  id: string;
  name: string;
}

interface Draft {
  code: string;
  label: string;
  type: ParamType;
  unit: string;
  options: string;
  value: ParamValue;
  overrides: { organization_id: string; value: ParamValue }[];
}

type Errors = Partial<Record<"code" | "label" | "options" | "value", string>> & {
  overrides?: Record<string, string>;
};

const hasOptions = (t: ParamType) => t === "choice" || t === "multi_choice";
const hasUnit = (t: ParamType) => t === "number" || t === "range";

function toDraft(p: PolicyParameter | undefined, codes: readonly string[]): Draft {
  if (!p)
    return {
      code: nextCode(codes),
      label: "",
      type: "number",
      unit: "",
      options: "",
      value: null,
      overrides: [],
    };
  return {
    code: p.code,
    label: p.label,
    type: p.type,
    unit: p.unit ?? "",
    options: (p.options ?? []).join("\n"),
    value: p.value,
    overrides: p.overrides,
  };
}

/** Add or edit one parameter of a policy draft, with its organization values (doc §7). */
export function PolicyParameterDialog({
  open,
  param,
  codes,
  versionId,
  tenantId,
  orgs,
  roles,
  onClose,
  onSaved,
}: {
  open: boolean;
  param: PolicyParameter | undefined;
  codes: readonly string[];
  versionId: string;
  tenantId: string;
  orgs: readonly Named[];
  roles: readonly Named[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(param, codes));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(toDraft(param, codes));
      setErrors({});
    }
  }, [open, param, codes]);

  const options = hasOptions(draft.type) ? parseOptions(draft.options) : null;
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors({});
  };
  const setType = (type: ParamType) =>
    set({
      type,
      value: emptyValue(type, options ?? []),
      overrides: draft.overrides.map((o) => ({ ...o, value: emptyValue(type, options ?? []) })),
    });
  const free = orgs.filter((o) => !draft.overrides.some((x) => x.organization_id === o.id));

  async function save() {
    const code = draft.code.trim();
    const label = draft.label.trim();
    const shape = { type: draft.type, options };
    const e: Errors = {};
    if (!CODE_PATTERN.test(code))
      e.code = "Harfle başlayın; harf, rakam, - ve _ kullanın (en çok 32)";
    else if (code !== param?.code && codes.includes(code)) e.code = "Bu kod bu yönetmelikte var";
    if (!label) e.label = "Parametre adını yazın";
    if (options && options.length === 0) e.options = "En az bir seçenek yazın";
    e.value = valueError(shape, draft.value) ?? undefined;
    const bad = Object.fromEntries(
      draft.overrides
        .map((o) => [o.organization_id, valueError(shape, o.value)] as const)
        .filter(([, m]) => m),
    ) as Record<string, string>;
    if (Object.keys(bad).length) e.overrides = bad;
    if (e.code || e.label || e.options || e.value || e.overrides) return setErrors(e);

    const row = {
      code,
      label,
      type: draft.type,
      unit: hasUnit(draft.type) ? draft.unit.trim() || null : null,
      options,
      value: draft.value,
    };
    setBusy(true);
    const saved = param
      ? await supabase
          .from("policy_parameters")
          .update(row)
          .eq("id", param.id)
          .select("id")
          .single()
      : await supabase
          .from("policy_parameters")
          .insert({
            ...row,
            tenant_id: tenantId,
            policy_version_id: versionId,
            sort: codes.length,
          })
          .select("id")
          .single();
    let error = saved.error;
    const id = saved.data?.id as string | undefined;
    if (!error && id) {
      // Upsert first, then drop removed organizations: a failure never loses the kept values.
      if (draft.overrides.length)
        error = (
          await supabase.from("policy_parameter_overrides").upsert(
            draft.overrides.map((o) => ({
              parameter_id: id,
              organization_id: o.organization_id,
              tenant_id: tenantId,
              value: o.value,
            })),
          )
        ).error;
      const kept = draft.overrides.map((o) => o.organization_id);
      if (!error && param?.overrides.some((o) => !kept.includes(o.organization_id)))
        error = (
          await supabase
            .from("policy_parameter_overrides")
            .delete()
            .eq("parameter_id", id)
            .not(
              "organization_id",
              "in",
              `(${kept.join(",") || "00000000-0000-0000-0000-000000000000"})`,
            )
        ).error;
    }
    setBusy(false);
    if (error)
      return setErrors({
        code:
          error.code === "23505"
            ? "Bu kod bu yönetmelikte var"
            : error.code === "22023"
              ? error.message
              : "Kaydedilemedi. Tekrar deneyin.",
      });
    toast.success(param ? "Parametre güncellendi" : "Parametre eklendi", {
      description: `${code} · ${label}`,
    });
    onSaved();
  }

  const shape = { type: draft.type, options, unit: draft.unit };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={param ? `${param.code} parametresini düzenle` : "Parametre ekle"}
        description="Akışlar bu değeri koduyla okur. Organizasyona özel değer verilmezse firma değeri geçerlidir."
        className="sm:max-w-2xl"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <Field label="Kod" error={errors.code}>
              {(p) => (
                <Input
                  {...p}
                  className="font-mono"
                  maxLength={32}
                  value={draft.code}
                  onChange={(e) => set({ code: e.target.value })}
                />
              )}
            </Field>
            <Field label="Parametre adı" error={errors.label}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  placeholder="Otomatik onay eşiği"
                  value={draft.label}
                  onChange={(e) => set({ label: e.target.value })}
                />
              )}
            </Field>
            <Field label="Tip" className="sm:col-span-2">
              {(p) => (
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
                  <Select value={draft.type} onValueChange={(v) => setType(v as ParamType)}>
                    <SelectTrigger {...p}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(PARAM_TYPE_LABEL).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {hasUnit(draft.type) && (
                    <Input
                      aria-label="Birim"
                      maxLength={30}
                      placeholder="Birim: gün, %, TL"
                      value={draft.unit}
                      onChange={(e) => set({ unit: e.target.value })}
                    />
                  )}
                </div>
              )}
            </Field>
            {options && (
              <Field
                label="Seçenekler"
                className="sm:col-span-2"
                error={errors.options}
                hint="Her satıra bir seçenek."
              >
                {(p) => (
                  <Textarea
                    {...p}
                    rows={3}
                    className="min-h-20"
                    placeholder={"Belirsiz süreli\nBelirli süreli"}
                    value={draft.options}
                    onChange={(e) => set({ options: e.target.value })}
                  />
                )}
              </Field>
            )}
            <Field label="Firma değeri" className="sm:col-span-2" error={errors.value}>
              {(p) => (
                <ValueInput
                  id={p.id}
                  shape={shape}
                  roles={roles}
                  value={draft.value}
                  onChange={(value) => set({ value })}
                />
              )}
            </Field>
          </div>

          <section aria-label="Organizasyona özel değerler" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-heading text-sm font-semibold">Organizasyona özel değerler</h3>
              {free.length > 0 && (
                <Select
                  value=""
                  onValueChange={(id) =>
                    set({
                      overrides: [...draft.overrides, { organization_id: id, value: draft.value }],
                    })
                  }
                >
                  <SelectTrigger aria-label="Organizasyon ekle" className="h-8 w-auto gap-1.5">
                    <Plus className="size-4" />
                    <span className="text-sm">Organizasyon ekle</span>
                  </SelectTrigger>
                  <SelectContent>
                    {free.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {draft.overrides.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                {orgs.length
                  ? "Bütün organizasyonlarda firma değeri geçerli."
                  : "Organizasyon eklendiğinde her biri için ayrı değer verebilirsiniz."}
              </p>
            ) : (
              <ul className="flex max-h-[min(14rem,30dvh)] flex-col divide-y divide-border overflow-y-auto">
                {draft.overrides.map((o, i) => {
                  const name = orgs.find((x) => x.id === o.organization_id)?.name ?? "Organizasyon";
                  const err = errors.overrides?.[o.organization_id];
                  return (
                    <li key={o.organization_id} className="flex flex-col gap-1 py-2.5">
                      <div className="grid items-center gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                        <span className="truncate text-sm font-medium">{name}</span>
                        <ValueInput
                          id={`ov-${o.organization_id}`}
                          label={`${name} değeri`}
                          shape={shape}
                          roles={roles}
                          value={o.value}
                          onChange={(value) =>
                            set({
                              overrides: draft.overrides.map((x, j) =>
                                j === i ? { ...x, value } : x,
                              ),
                            })
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${name} değerini kaldır`}
                          onClick={() =>
                            set({ overrides: draft.overrides.filter((_, j) => j !== i) })
                          }
                        >
                          <X />
                        </Button>
                      </div>
                      {err && <p className="text-[13px] text-danger">{err}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : param ? "Kaydet" : "Parametreyi ekle"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

function ValueInput({
  id,
  label,
  shape,
  roles,
  value,
  onChange,
}: {
  id: string;
  label?: string;
  shape: { type: ParamType; options: string[] | null; unit: string };
  roles: readonly Named[];
  value: ParamValue;
  onChange: (v: ParamValue) => void;
}) {
  const aria = label ? { "aria-label": label } : {};
  switch (shape.type) {
    case "number":
      return (
        <div className="flex items-center gap-2">
          <Input
            id={id}
            {...aria}
            inputMode="decimal"
            className="tabular-nums"
            value={typeof value === "number" ? String(value) : ""}
            onChange={(e) => onChange(numOrNull(e.target.value))}
          />
          {shape.unit && (
            <span className="shrink-0 text-sm text-foreground-muted">{shape.unit}</span>
          )}
        </div>
      );
    case "boolean":
      return (
        <label className="flex h-10 items-center gap-2.5 text-sm">
          <Switch id={id} {...aria} checked={value === true} onCheckedChange={onChange} />
          {value === true ? "Evet" : "Hayır"}
        </label>
      );
    case "choice":
      return (
        <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          <SelectTrigger id={id} {...aria}>
            <SelectValue placeholder="Seçin" />
          </SelectTrigger>
          <SelectContent>
            {(shape.options ?? []).map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "multi_choice": {
      const picked = Array.isArray(value) ? (value as string[]) : [];
      const opts = shape.options ?? [];
      if (!opts.length)
        return <p className="text-sm text-foreground-muted">Önce seçenekleri yazın.</p>;
      return (
        <div id={id} role="group" {...aria} className="flex flex-wrap gap-x-5 gap-y-2 py-1">
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={picked.includes(o)}
                onCheckedChange={(c) =>
                  onChange(c === true ? [...picked, o] : picked.filter((x) => x !== o))
                }
              />
              {o}
            </label>
          ))}
        </div>
      );
    }
    case "role":
      return (
        <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          <SelectTrigger id={id} {...aria}>
            <SelectValue placeholder={roles.length ? "Rol seçin" : "Firmada rol yok"} />
          </SelectTrigger>
          <SelectContent>
            {roles.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "range": {
      const r = (value ?? {}) as { min?: number | null; max?: number | null };
      const part = (k: "min" | "max", text: string) => (
        <Input
          id={k === "min" ? id : undefined}
          aria-label={`${label ?? "Değer"}: en ${k === "min" ? "az" : "çok"}`}
          inputMode="decimal"
          className="tabular-nums"
          placeholder={text}
          value={typeof r[k] === "number" ? String(r[k]) : ""}
          onChange={(e) => onChange({ ...r, [k]: numOrNull(e.target.value) })}
        />
      );
      return (
        <div className="flex items-center gap-2">
          {part("min", "En az")}
          <span aria-hidden className="text-foreground-muted">
            –
          </span>
          {part("max", "En çok")}
          {shape.unit && (
            <span className="shrink-0 text-sm text-foreground-muted">{shape.unit}</span>
          )}
        </div>
      );
    }
    case "date_range": {
      const r = (value ?? {}) as { from?: string; to?: string };
      return (
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="date"
            aria-label={`${label ?? "Değer"}: başlangıç`}
            value={r.from ?? ""}
            onChange={(e) => onChange({ ...r, from: e.target.value })}
          />
          <span aria-hidden className="text-foreground-muted">
            –
          </span>
          <Input
            type="date"
            aria-label={`${label ?? "Değer"}: bitiş`}
            value={r.to ?? ""}
            onChange={(e) => onChange({ ...r, to: e.target.value })}
          />
        </div>
      );
    }
  }
}
