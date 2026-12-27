import { t } from "@motivera/ui/i18n";
import { Button, ConfirmDialog, Textarea, cn } from "@motivera/ui";
import { Check, List, Plus, Upload, X } from "@motivera/ui/icons";
import { useState } from "react";
import {
  addTop,
  addUnit,
  anchorOf,
  below,
  byId,
  childrenOf,
  fullName,
  members,
  newId,
  quickBuild,
  rank,
  removeUnit,
  role,
  type Unit,
} from "./model";
import { COMMON_DEPARTMENTS } from "../org-dialogs";
import { use, AddLine, Choice, Manager, chip } from "./ui";

/* ---------------------------------------------------------------- guided setup */

const STEPS = [t("Tepe"), t("Departmanlar"), t("Projeler"), t("Ekipler")];
// Executives are their own step.
const DEPTS = COMMON_DEPARTMENTS.filter((n) => n !== "Yönetim"); // i18n-stored
/** Saved as the unit's name, so they stay Turkish. */
const TOPS = [
  "Yönetim Kurulu Başkanı", // i18n-stored
  "Genel Müdür", // i18n-stored
  "Firma Sahibi", // i18n-stored
  "Genel Müdür Yardımcısı", // i18n-stored
];
export function Setup({
  step,
  setStep,
  done,
}: {
  step: number;
  setStep: (n: number) => void;
  done: () => void;
}) {
  const { s, set, company, openImport } = use();
  const [usesProjects, setUsesProjects] = useState<boolean | null>(null);
  const [paste, setPaste] = useState(false);
  const [text, setText] = useState("");
  const mine = s.units.filter((u) => u.org === company.id);
  const tops = mine.filter((u) => u.kind === "executive");
  const depts = mine.filter((u) => u.kind === "department");
  const projects = mine.filter((u) => u.kind === "project");
  const anchor = anchorOf(s, company.id);
  const hasProjects = usesProjects ?? projects.length > 0;
  const addExec = (title: string) => set(addTop(s, company.id, title));
  const [removing, setRemoving] = useState<Unit | null>(null);
  const drop = (u: Unit) => set(removeUnit(s, u.id), t("{name} kaldırıldı", { name: u.name }));
  /** A unit with somebody or something in it asks first; this step is open to firms in use. */
  const remove = (u: Unit) =>
    u.head ||
    members(s, u.id).length ||
    childrenOf(s, u.id).length ||
    s.roles.some((r) => r.unit === u.id)
      ? setRemoving(u)
      : drop(u);
  /** Indented lines: two spaces put a line under the one above. */
  const pasteList = () => {
    let next = s;
    const stack: { depth: number; id: string }[] = [];
    for (const raw of text.split("\n")) {
      if (!raw.trim()) continue;
      const depth = raw.length - raw.trimStart().length;
      while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
      const [state, id] = addUnit(
        next,
        company.id,
        stack.length ? "team" : "department",
        raw.trim(),
        stack[stack.length - 1]?.id ?? anchor,
      );
      next = state;
      stack.push({ depth, id });
    }
    set(next, t("Liste eklendi"));
    setPaste(false);
  };
  const questions = [
    t("En tepede kim var?"),
    t("Hangi departmanlarınız var?"),
    t("Müşterilere ya da projelere ayrı ekip kuruyor musunuz?"),
    t("Ekipler ve görevler"),
  ];
  const rows = (list: Unit[]) => (
    <ul>
      {list.map((u) => (
        <li key={u.id} className="flex flex-col gap-1.5 border-t border-border py-2">
          <span className="flex items-center justify-between text-sm font-medium">
            {u.name}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("{name} kaldır", { name: u.name })}
              onClick={() => remove(u)}
            >
              <X />
            </Button>
          </span>
          <Manager u={u} />
          {!(u.kind === "executive" && rank(u.name) === 0) && (
            <Choice
              label={t("{name} kime bağlı", { name: u.name })}
              value={u.parent ?? ""}
              options={[
                { value: "", label: t("Bağlı: {name}", { name: company.name }) },
                ...tops
                  .filter((x) => x.id !== u.id && !below(s, u.id).includes(x.id))
                  .map((x) => ({ value: x.id, label: t("Bağlı: {name}", { name: x.name }) })),
              ]}
              onPick={(v) =>
                set({
                  ...s,
                  units: s.units.map((x) => (x.id === u.id ? { ...x, parent: v || null } : x)),
                })
              }
            />
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex gap-1.5">
        {STEPS.map((name, i) => (
          <li key={name} className="flex-1">
            <button
              type="button"
              onClick={() => setStep(i)}
              aria-current={i === step || undefined}
              className="w-full text-left"
            >
              <span
                className={cn("block h-1 rounded-full", i <= step ? "bg-primary" : "bg-border")}
              />
              <span
                className={cn(
                  "mt-1 block truncate text-xs",
                  i === step ? "font-semibold" : "text-foreground-muted",
                )}
              >
                {name}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2 border-b border-border pb-3">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
          {t("Geri")}
        </Button>
        <Button
          className="ml-auto"
          disabled={!tops.length}
          onClick={() => (step === 3 ? done() : setStep(step + 1))}
        >
          {step === 3 ? t("Yapıyı bitir") : t("Devam")}
        </Button>
      </div>
      <h2 className="font-heading text-xl font-semibold">{questions[step]}</h2>

      {step === 0 && (
        <>
          <p className="text-sm text-foreground-muted">
            {t(
              "Bir unvan seçin. Unvanı değiştirebilir, altına başka üst yönetici ekleyebilirsiniz.",
            )}
          </p>
          {rows(tops)}
          <div className="flex flex-wrap gap-1.5">
            {TOPS.filter((x) => !tops.some((u) => u.name === x)).map((x) => (
              <button key={x} type="button" className={chip(false)} onClick={() => addExec(x)}>
                <Plus className="size-3.5" />
                {x}
              </button>
            ))}
          </div>
          <AddLine hint={t("Başka unvan, Enter")} onAdd={addExec} />
        </>
      )}

      {step === 1 && (
        <>
          <p className="text-sm text-foreground-muted">
            {t("Dokunun, eklensin. Yöneticisi aynı satırda; kişiyi sonra da seçebilirsiniz.")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEPTS.map((n) => {
              const old = depts.find((u) => u.name === n);
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={!!old}
                  className={chip(!!old)}
                  onClick={() =>
                    old ? remove(old) : set(addUnit(s, company.id, "department", n, anchor)[0])
                  }
                >
                  {old && <Check className="size-3.5" />}
                  {n}
                </button>
              );
            })}
          </div>
          <AddLine
            hint={t("Listede yoksa yazın, Enter")}
            onAdd={(n) => set(addUnit(s, company.id, "department", n, anchor)[0])}
          />
          <div className="flex flex-wrap gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setPaste(!paste)}>
              <List />
              {t("Liste yapıştır")}
            </Button>
            <Button variant="ghost" size="sm" onClick={openImport}>
              <Upload />
              {t("Excel'den aktar")}
            </Button>
          </div>
          {paste && (
            <div className="flex flex-col gap-2">
              <Textarea
                aria-label={t("Departman listesi")}
                rows={5}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("Satış\n  Bayi ekibi\nMuhasebe")}
              />
              <Button variant="secondary" size="sm" className="self-start" onClick={pasteList}>
                {t("Şemaya ekle")}
              </Button>
            </div>
          )}
          {rows(depts)}
        </>
      )}

      {step === 2 && (
        <>
          <div className="flex gap-2">
            <button
              type="button"
              aria-pressed={hasProjects}
              className={chip(hasProjects)}
              onClick={() => setUsesProjects(true)}
            >
              {t("Evet, proje bazlı çalışıyoruz")}
            </button>
            <button
              type="button"
              aria-pressed={usesProjects === false}
              className={chip(usesProjects === false)}
              onClick={() => setUsesProjects(false)}
            >
              {t("Hayır")}
            </button>
          </div>
          {hasProjects && (
            <>
              <AddLine
                hint={t("Proje ya da müşteri adı, Enter")}
                onAdd={(n) =>
                  set(
                    addUnit(
                      s,
                      company.id,
                      "project",
                      n,
                      depts.find((d) => d.name === "Satış")?.id /* i18n-stored */ ?? anchor,
                    )[0],
                  )
                }
              />
              <ul>
                {projects.map((u) => (
                  <li key={u.id} className="flex flex-col gap-1.5 border-t border-border py-2">
                    <span className="flex items-center justify-between gap-2 text-sm font-medium">
                      {u.name}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("{name} kaldır", { name: u.name })}
                        onClick={() => remove(u)}
                      >
                        <X />
                      </Button>
                    </span>
                    <Manager u={u} />
                    <AddLine
                      hint={t("Bölge ve ekip sayısı: Marmara 3, Ege 2")}
                      onAdd={(line) =>
                        set(quickBuild(s, company.id, u.id, line), t("Bölgeler kuruldu"))
                      }
                    />
                    <p className="text-xs text-foreground-muted">
                      {childrenOf(s, u.id)
                        .map(
                          (r) => `${r.name} (${t("{n} ekip", { n: childrenOf(s, r.id).length })})`,
                        )
                        .join(", ")}
                    </p>
                    <Choice
                      label={t("{name} kime bağlı", { name: u.name })}
                      value={u.parent ?? ""}
                      options={[...tops, ...depts].map((x) => ({
                        value: x.id,
                        label: t("Bağlı: {name}", { name: x.name }),
                      }))}
                      onPick={(v) =>
                        set({
                          ...s,
                          units: s.units.map((x) => (x.id === u.id ? { ...x, parent: v } : x)),
                        })
                      }
                    />
                  </li>
                ))}
              </ul>
              {projects.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-border pt-3">
                  <p className="text-sm font-semibold">
                    {t("Hangi departmanlar tüm projelere bakıyor?")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {depts
                      .filter((d) => !projects.some((p) => p.parent === d.id))
                      .map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          aria-pressed={d.serves === "all"}
                          className={chip(d.serves === "all")}
                          onClick={() =>
                            set({
                              ...s,
                              units: s.units.map((x) =>
                                x.id === d.id
                                  ? { ...x, serves: x.serves === "all" ? undefined : "all" }
                                  : x,
                              ),
                            })
                          }
                        >
                          {d.serves === "all" && <Check className="size-3.5" />}
                          {d.name}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {step === 3 && (
        <>
          <p className="text-sm text-foreground-muted">
            {t(
              "İsterseniz şimdi, isterseniz sonra karttan ekleyin. Yönetici unvanını görev olarak yazmanız gerekmez.",
            )}
          </p>
          <ul>
            {[
              ...depts,
              ...projects.flatMap((p) => [p, ...below(s, p.id).map((id) => byId(s, id)!)]),
            ].map((u) => (
              <li key={u.id} className="flex flex-col gap-1.5 border-t border-border py-2">
                <p className="text-sm font-medium">
                  {fullName(s, u)}
                  <span className="ml-2 text-xs font-normal text-foreground-muted">
                    {[
                      ...childrenOf(s, u.id).map((x) => x.name),
                      ...s.roles.filter((r) => r.unit === u.id).map((r) => r.name),
                    ].join(", ")}
                  </span>
                </p>
                {(u.kind === "region" || u.kind === "team") && <Manager u={u} />}
                <div className="grid grid-cols-2 gap-2">
                  <AddLine
                    hint={t("Ekip, Enter")}
                    onAdd={(n) => set(addUnit(s, company.id, "team", n, u.id)[0])}
                  />
                  <AddLine
                    hint={t("Görev, Enter")}
                    onAdd={(n) => set({ ...s, roles: [...s.roles, role(newId(), u.id, n, null)] })}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t("{name} silinsin mi?", { name: removing?.name ?? "" })}
        points={[
          t("İçindeki kişiler ve alt birimler bir üst birime geçer."),
          t("Görevleri kaldırılır. Bu birimi hedefleyen duyuru ve evraklardan da çıkar."),
          t("Geri al birimi ve kişileri geri getirir; duyuru ve evrak hedefleri geri gelmez."),
        ]}
        confirmLabel={t("Sil")}
        onConfirm={() => removing && drop(removing)}
      />
    </div>
  );
}
