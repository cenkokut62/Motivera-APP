import {
  Button,
  ConfirmDialog,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  FileDrop,
  cn,
  toast,
} from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { TriangleAlert } from "@motivera/ui/icons";
import { ArrowLeft, CalendarClock, Link2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  ANNOUNCEMENT_TYPES,
  type Attachment,
  MAX_FILES,
  chosenFile,
  uploadAttachment,
} from "./announcement-file";
import { AnnouncementIcon } from "./announcement-icon";
import {
  type Details,
  type LinkItem,
  LinkPicker,
  Publisher,
  type PublisherInfo,
} from "./announcement-links";
import { Section } from "./announcement-parts";
import { PollEditor } from "./announcement-poll";
import { AnnouncementPreview } from "./announcement-preview";
import {
  KIND_LABEL,
  type Kind,
  MANUAL_KINDS,
  type PollDraft,
  asKind,
  defaultAck,
  draftProblem,
} from "./announcements";
import type { Audience } from "./audience";
import { AudiencePicker } from "./audience-picker";
import { RichEditor } from "./rich-editor";

export interface Saved {
  id: string;
  title: string;
  then?: "publish" | "schedule";
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>
        {label}
        <span className="block text-xs text-foreground-muted">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/** The writer's own name, job and department, for the preview of the publisher line. */
function useOwnCard(): PublisherInfo | null | undefined {
  const panel = usePanel();
  const [card, setCard] = useState<PublisherInfo | null>();
  useEffect(() => {
    let live = true;
    supabase
      .from("employees")
      .select("first_name, last_name, positions(name, departments(name))")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", panel.userId)
      .maybeSingle()
      .then(({ data, error }) => {
        const row = data as unknown as {
          first_name: string;
          last_name: string;
          positions: { name: string; departments: { name: string } | null } | null;
        } | null;
        if (live && !error)
          setCard(
            row && {
              name: `${row.first_name} ${row.last_name}`,
              job: row.positions?.name ?? null,
              department: row.positions?.departments?.name ?? null,
            },
          );
      });
    return () => {
      live = false;
    };
  }, [panel.tenantId, panel.userId]);
  return card;
}

export interface Start {
  title: string;
  body: string;
}

/**
 * Writing an announcement, on its own page. `id` edits a draft; `copyOf` starts a new one from an existing
 * announcement (its files stay with the original).
 */
export function Editor({
  id,
  copyOf,
  start,
  onClose,
}: {
  id?: string;
  copyOf?: string;
  start?: Start;
  onClose: (saved?: Saved) => void;
}) {
  const panel = usePanel();
  const source = id ?? copyOf;
  const card = useOwnCard();
  const [title, setTitle] = useState(start?.title ?? "");
  const [body, setBody] = useState(start?.body ?? "");
  const [audience, setAudience] = useState<Audience>("all");
  const [targets, setTargets] = useState<string[]>([]);
  const [ack, setAck] = useState(false);
  const [kind, setKind] = useState<Kind>("general");
  const [remind, setRemind] = useState(false);
  const [poll, setPoll] = useState<PollDraft | null | undefined>(source ? undefined : null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [options, setOptions] = useState<LinkItem[]>();
  const [picking, setPicking] = useState(false);
  const [signed, setSigned] = useState<Details["signed"]>("person");
  const [pinned, setPinned] = useState(false);
  const wasPinned = useRef(false);
  const [reach, setReach] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(source !== undefined);
  const [dirty, setDirty] = useState(start !== undefined);
  const [leaving, setLeaving] = useState(false);
  /** Set once the draft exists, so a retry after a failed upload does not create a second one. */
  const savedId = useRef(id);
  const done = useRef(false);
  const touch =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setDirty(true);
      set(v);
    };

  useEffect(() => {
    if (!source) return;
    let live = true;
    void Promise.all([
      supabase
        .from("announcements")
        .select("title, body, audience, require_ack, kind, auto_remind, pinned_at")
        .eq("id", source)
        .single(),
      supabase
        .from("announcement_targets")
        .select("department_id, location_id, employee_id")
        .eq("announcement_id", source),
      supabase
        .from("announcement_polls")
        .select("question, options, multiple, anonymous")
        .eq("announcement_id", source)
        .maybeSingle(),
      supabase.rpc("announcement_details", { p_id: source, p_manage: true }),
    ]).then(([a, b, c, d]) => {
      if (!live) return;
      if (!a.data || b.error || c.error || d.error) {
        toast.error(t("Duyuru açılamadı"));
        done.current = true;
        return onClose();
      }
      const row = a.data;
      setTitle(row.title as string);
      setBody(row.body as string);
      setAudience(row.audience as Audience);
      setTargets(
        (b.data as Record<string, string | null>[]).flatMap(
          (x) => x.department_id ?? x.location_id ?? x.employee_id ?? [],
        ),
      );
      setAck(row.require_ack as boolean);
      // Birthdays and the like are written by the system only.
      const k = asKind(row.kind);
      setKind((MANUAL_KINDS as readonly Kind[]).includes(k) ? k : "general");
      setRemind(row.auto_remind as boolean);
      setPoll(c.data as PollDraft | null);
      const details = d.data as unknown as Details;
      setLinks(details.links);
      setSigned(details.signed);
      if (id) {
        wasPinned.current = row.pinned_at !== null;
        setPinned(row.pinned_at !== null);
        setFiles(
          details.files.map((f) => ({
            key: f.path,
            name: f.name,
            size: f.size,
            path: f.path,
            state: "done" as const,
          })),
        );
      } else if (details.files.length) {
        toast.info(t("Ek dosyalar kopyalanmaz, gerekiyorsa yeniden ekleyin"));
      }
      setLoading(false);
    });
    return () => {
      live = false;
    };
    // Loaded once: a new onClose identity must not reload over the typed text.
  }, [source, id]);

  useEffect(() => {
    supabase
      .rpc("announcement_link_options", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setOptions((data as unknown as LinkItem[] | null) ?? []));
  }, [panel.tenantId]);

  useEffect(() => {
    let live = true;
    supabase
      .rpc("announcement_reach", {
        p_tenant_id: panel.tenantId,
        p_audience: audience,
        p_targets: targets,
      })
      .then(({ data }) => live && setReach((data as number | null) ?? undefined));
    return () => {
      live = false;
    };
  }, [panel.tenantId, audience, targets]);

  const blocker = useBlocker(() => dirty && !done.current);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!done.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const problem = draftProblem({ title, body, audience, targets, poll });
  const publisher =
    signed === "none" || !card
      ? null
      : signed === "person"
        ? card
        : card.department
          ? { name: null, job: null, department: card.department }
          : null;

  function addFiles(list: File[]) {
    if (files.length + list.length > MAX_FILES)
      return toast.error(t("En çok {count} dosya ekleyebilirsiniz", { count: MAX_FILES }));
    setDirty(true);
    setFiles([...files, ...list.map(chosenFile)]);
  }

  async function save(then?: Saved["then"]) {
    if (problem) return toast.error(problem);
    if (files.some((f) => f.error)) return toast.error(t("Eklenemeyen dosyayı listeden kaldırın"));
    setBusy(true);
    const fail = (message: string) => {
      setBusy(false);
      toast.error(message);
    };
    const { data, error } = await supabase.rpc("save_announcement", {
      p_tenant_id: panel.tenantId,
      p_id: savedId.current ?? null,
      p_title: title.trim(),
      p_body: body.trim(),
      p_audience: audience,
      p_departments: audience === "departments" ? targets : null,
      p_locations: audience === "locations" ? targets : null,
      p_employees: audience === "employees" ? targets : null,
      p_require_ack: ack,
      p_kind: kind,
      p_auto_remind: remind,
      p_poll: poll === undefined ? null : (poll ?? {}),
    });
    if (error) return fail(error.message);
    const draft = data as string;
    savedId.current = draft;

    let next = files;
    const update = (key: string, change: Partial<Attachment>) => {
      next = next.map((f) => (f.key === key ? { ...f, ...change } : f));
      setFiles(next);
    };
    for (const f of files) {
      if (!f.file || f.path) continue;
      update(f.key, { state: "uploading" });
      const sent = await uploadAttachment(panel.tenantId, draft, f.file);
      if ("problem" in sent) {
        // A passing failure leaves no mark, so saving again retries it.
        update(f.key, { state: "ready", error: sent.retry ? undefined : sent.problem });
        return fail(t("Taslak kaydedildi ama bir dosya yüklenemedi"));
      }
      update(f.key, { state: "done", path: sent.path, file: undefined });
    }
    const extras = await supabase.rpc("set_announcement_extras", {
      p_id: draft,
      p_signed: signed,
      p_files: next.map((f) => ({ path: f.path!, name: f.name })),
      p_links: links.map((l) => ({ kind: l.kind, id: l.id })),
    });
    if (extras.error) return fail(extras.error.message);
    if (pinned !== wasPinned.current) {
      const pin = await supabase.rpc("pin_announcement", { p_id: draft, p_pinned: pinned });
      if (pin.error) return fail(pin.error.message);
      wasPinned.current = pinned;
    }
    done.current = true;
    setBusy(false);
    if (!then) toast.success(t("Taslak kaydedildi"));
    onClose({ id: draft, title: title.trim(), then });
  }

  if (loading) return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;

  return (
    <div className="flex flex-col gap-6">
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={() => (dirty ? setLeaving(true) : onClose())}
      >
        <ArrowLeft />
        {t("Duyurulara dön")}
      </Button>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="flex min-w-0 flex-col gap-6"
        >
          <Section title={t("Tür")}>
            <div
              role="radiogroup"
              aria-label={t("Duyuru türü")}
              className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-7"
            >
              {MANUAL_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => {
                    setKind(k);
                    setDirty(true);
                    if (!source) setAck(defaultAck(k));
                  }}
                  className={cn(
                    "flex flex-col items-center gap-1.5 border-b-2 px-1 py-2 text-center text-xs focus-visible:outline-2 focus-visible:outline-primary",
                    kind === k ? "border-primary font-medium" : "border-transparent",
                  )}
                >
                  <AnnouncementIcon kind={k} className="size-10" />
                  {KIND_LABEL[k]}
                </button>
              ))}
            </div>
          </Section>
          <Section title={t("İçerik")}>
            <Field label={t("Başlık")}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={150}
                  value={title}
                  onChange={(e) => touch(setTitle)(e.target.value)}
                />
              )}
            </Field>
            <RichEditor
              value={body}
              onChange={(v) => {
                if (v !== body) setDirty(true);
                setBody(v);
              }}
              placeholder={t("Duyuru metnini yazın. Başlık, liste ve bağlantı ekleyebilirsiniz.")}
            />
          </Section>
          <Section title={t("Ek dosyalar")}>
            <FileDrop
              files={files}
              onAdd={addFiles}
              onRemove={(key) => {
                setDirty(true);
                setFiles(files.filter((f) => f.key !== key));
              }}
              accept={Object.keys(ANNOUNCEMENT_TYPES)
                .map((e) => `.${e}`)
                .join(",")}
              hint={t("PDF, görsel, Word ya da Excel, en çok 10 MB")}
            />
          </Section>
          <Section
            title={t("Sistemden bağlantı")}
            action={
              <Button type="button" variant="secondary" size="sm" onClick={() => setPicking(true)}>
                <Link2 />
                {t("Kayıt ekle")}
              </Button>
            }
          >
            <LinkPicker
              options={options}
              links={links}
              onChange={touch(setLinks)}
              open={picking}
              onOpenChange={setPicking}
            />
          </Section>
          <Section title={t("Yayınlayan")}>
            <Select value={signed} onValueChange={(v) => touch(setSigned)(v as Details["signed"])}>
              <SelectTrigger aria-label={t("Yayınlayan bilgisi")} className="max-w-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="person">{t("Adım soyadım ve bölümüm görünsün")}</SelectItem>
                <SelectItem value="department">{t("Yalnızca bölüm görünsün")}</SelectItem>
                <SelectItem value="none">{t("Gösterilmesin")}</SelectItem>
              </SelectContent>
            </Select>
            {publisher ? (
              <Publisher by={publisher} />
            ) : (
              signed !== "none" &&
              card !== undefined && (
                <p className="text-sm text-foreground-muted">
                  {t("Personel kartınızda bu bilgi yok; duyuruda yayınlayan görünmez.")}
                </p>
              )
            )}
          </Section>
          <Section title={t("Kime")}>
            <AudiencePicker
              audience={audience}
              targets={targets}
              onChange={(a, x) => {
                setDirty(true);
                setAudience(a);
                setTargets(x);
              }}
            />
          </Section>
          <Section title={t("Seçenekler")}>
            <Toggle
              label={t("Okundu onayı iste")}
              hint={t('Alıcı "Okudum, anladım" der.')}
              checked={ack}
              onChange={touch(setAck)}
            />
            <Toggle
              label={t("Okumayana otomatik hatırlat")}
              hint={t("Yayından 3 gün sonra, sonra haftada bir; en çok 3 kez.")}
              checked={remind}
              onChange={touch(setRemind)}
            />
            <Toggle
              label={t("Başa sabitle")}
              hint={t("Herkesin listesinde en üstte durur.")}
              checked={pinned}
              onChange={touch(setPinned)}
            />
            <PollEditor poll={poll} onChange={touch(setPoll)} />
          </Section>
          <div className="sticky bottom-0 z-10 bg-surface pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background py-3 pr-3 pl-5 shadow-lg">
              <p className="text-sm">
                {reach !== undefined && t("{count} kişiye gidecek", { count: reach })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="ghost" disabled={busy}>
                  {t("Taslak kaydet")}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void save("schedule")}
                  disabled={busy || problem !== null}
                >
                  <CalendarClock />
                  {t("Zamanla")}
                </Button>
                <Button
                  type="button"
                  onClick={() => void save("publish")}
                  disabled={busy || problem !== null}
                >
                  {t("Yayınla")}
                </Button>
              </div>
            </div>
          </div>
        </form>
        <AnnouncementPreview
          kind={kind}
          title={title}
          body={body}
          ack={ack}
          publisher={publisher}
          files={files.filter((f) => !f.error).map((f) => f.name)}
          links={links}
        />
      </div>
      <ConfirmDialog
        icon={<TriangleAlert />}
        open={leaving || blocker.state === "blocked"}
        onOpenChange={(o) => {
          if (o) return;
          setLeaving(false);
          blocker.reset?.();
        }}
        title={t("Kaydetmeden çıkılsın mı?")}
        description={t("Yazdıklarınız kaydedilmedi.")}
        confirmLabel={t("Kaydetmeden çık")}
        tone="danger"
        onConfirm={() => {
          done.current = true;
          if (blocker.state === "blocked") return blocker.proceed();
          onClose();
        }}
      />
    </div>
  );
}
