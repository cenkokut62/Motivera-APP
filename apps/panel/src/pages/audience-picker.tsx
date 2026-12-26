import { t } from "@motivera/ui/i18n";
import {
  toast,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AUDIENCES, type Audience, matches } from "./audience";

interface Option {
  id: string;
  name: string;
}

async function loadOptions(audience: Audience, tenantId: string): Promise<Option[]> {
  if (audience === "all") return [];
  if (audience === "employees") {
    const { data, error } = await supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", tenantId)
      .neq("status", "left")
      .order("first_name");
    if (error) throw error;
    return data.map((e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}` }));
  }
  const { data, error } = await supabase
    .from(audience)
    .select("id, name")
    .eq("tenant_id", tenantId)
    .order("name");
  if (error) throw error;
  return data;
}

/** "Kime": the whole firm, or chosen departments, locations or people. */
export function AudiencePicker({
  audience,
  targets,
  onChange,
}: {
  audience: Audience;
  targets: string[];
  onChange: (audience: Audience, targets: string[]) => void;
}) {
  const panel = usePanel();
  const [loaded, setLoaded] = useState<{ audience: Audience; options?: Option[] }>();
  const [filter, setFilter] = useState("");

  useEffect(() => {
    let live = true;
    loadOptions(audience, panel.tenantId).then(
      (options) => live && setLoaded({ audience, options }),
      () => live && setLoaded({ audience }),
    );
    return () => {
      live = false;
    };
  }, [audience, panel.tenantId]);

  const ready = loaded?.audience === audience;
  const options = (ready && loaded.options) || [];
  const { label, empty } = AUDIENCES[audience];

  return (
    <div className="flex flex-col gap-2">
      <Field label={t("Kime")}>
        {(p) => (
          <Select
            value={audience}
            onValueChange={(v) => {
              setFilter("");
              onChange(v as Audience, []);
            }}
          >
            <SelectTrigger id={p.id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(AUDIENCES) as Audience[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {AUDIENCES[k].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {audience !== "all" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">{label}</legend>
          {!ready ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : !loaded.options ? (
            <p className="text-sm text-foreground-muted">
              {t("Liste yüklenemedi. Pencereyi yeniden açın.")}
            </p>
          ) : options.length === 0 ? (
            <p className="text-sm text-foreground-muted">{empty}</p>
          ) : (
            <>
              {options.length > 8 && (
                <Input
                  type="search"
                  aria-label={t("Listede ara")}
                  placeholder={t("Ara")}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              )}
              <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                {options
                  .filter((o) => matches(o.name, filter))
                  .map((o) => (
                    <label key={o.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={targets.includes(o.id)}
                        onChange={() =>
                          onChange(
                            audience,
                            targets.includes(o.id)
                              ? targets.filter((t) => t !== o.id)
                              : [...targets, o.id],
                          )
                        }
                      />
                      {o.name}
                    </label>
                  ))}
              </div>
              <span className="text-xs text-foreground-muted">
                {t("{count} seçili", { count: targets.length })}
              </span>
              {audience === "employees" && (
                <TeamAdd
                  onAdd={(ids) =>
                    onChange(audience, [
                      ...targets,
                      ...ids.filter(
                        (id) => !targets.includes(id) && options.some((o) => o.id === id),
                      ),
                    ])
                  }
                />
              )}
            </>
          )}
        </fieldset>
      )}
    </div>
  );
}

/** A team as a shortcut: ticks today's members, later changes of the team do not follow. */
function TeamAdd({ onAdd }: { onAdd: (employeeIds: string[]) => void }) {
  const panel = usePanel();
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    supabase
      .from("teams")
      .select("id, name")
      .eq("tenant_id", panel.tenantId)
      .order("name")
      .then(({ data }) => live && setTeams(data ?? []));
    return () => {
      live = false;
    };
  }, [panel.tenantId]);
  if (teams.length === 0) return null;
  async function add(teamId: string) {
    const { data, error } = await supabase
      .from("employees")
      .select("id, positions!inner(team_id)")
      .eq("positions.team_id", teamId)
      .neq("status", "left");
    if (error) return toast.error(t("Ekip yüklenemedi"));
    onAdd(data.map((e) => e.id as string));
  }
  return (
    <Select value="" onValueChange={(v) => void add(v)}>
      <SelectTrigger aria-label={t("Bir ekibin tamamını ekle")}>
        <SelectValue placeholder={t("Bir ekibin tamamını ekle")} />
      </SelectTrigger>
      <SelectContent>
        {teams.map((t) => (
          <SelectItem key={t.id} value={t.id}>
            {t.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
