import { Avatar, Button, Dialog, DialogContent, Input, cn, toast } from "@motivera/ui";
import { msg, t } from "@motivera/ui/i18n";
import {
  ArrowRight,
  Check,
  ClipboardList,
  FileText,
  Gavel,
  GraduationCap,
  Link2,
  MessageSquareText,
  Paperclip,
  X,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { recordLink } from "../lib/asked-record";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { downloadAttachment } from "./announcement-file";
import { type Audience, matches } from "./audience";
import { type PolicyParameter, formatValue, sentenceParts } from "./policy-values";
import { PolicyBody } from "./policy-extras";

export type LinkKind = "document" | "policy" | "survey" | "training" | "request";
export interface LinkItem {
  kind: LinkKind;
  id: string;
  title: string;
}
export interface PublisherInfo {
  name: string | null;
  job: string | null;
  department: string | null;
}
/** What announcement_details returns. */
export interface Details {
  audience: Audience;
  signed: "person" | "department" | "none";
  publisher: PublisherInfo | null;
  files: { path: string; name: string; size: number | null }[];
  links: LinkItem[];
}

export const LINK_META: Record<LinkKind, { label: string; action: string; icon: typeof FileText }> =
  {
    document: { label: msg("Evrak"), action: msg("Oku"), icon: FileText },
    policy: { label: msg("Yönetmelik"), action: msg("Oku ve onayla"), icon: Gavel },
    survey: { label: msg("Anket"), action: msg("Ankete katıl"), icon: MessageSquareText },
    training: { label: msg("Eğitim"), action: msg("Eğitimi aç"), icon: GraduationCap },
    request: { label: msg("Talep formu"), action: msg("Talep aç"), icon: ClipboardList },
  };

export function Publisher({ by, small }: { by: PublisherInfo; small?: boolean }) {
  const name = by.name ?? by.department ?? "";
  return (
    <span className={cn("flex items-center gap-2.5", small ? "text-xs" : "text-sm")}>
      <Avatar name={name} id={name} size={small ? 24 : 36} />
      <span className="leading-tight">
        <b className="block font-medium">{name}</b>
        {by.name && (
          <span className="text-foreground-muted">
            {[by.job, by.department].filter(Boolean).join(", ")}
          </span>
        )}
      </span>
    </span>
  );
}

interface PolicyText {
  name: string;
  version: number;
  body: string;
  require_ack: boolean;
  acked_at: string | null;
  rules: (Pick<
    PolicyParameter,
    "code" | "label" | "sentence" | "type" | "unit" | "option_labels"
  > & {
    value: unknown;
  })[];
}

/** The regulation as the employee reads it; the panel has no other reader page for it. */
function PolicyDialog({
  id,
  policy,
  onClose,
}: {
  id: string;
  policy: PolicyText;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function ack() {
    setBusy(true);
    const { error } = await supabase.rpc("ack_policy", {
      p_policy_id: id,
      p_version: policy.version,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Okudum olarak işaretlendi"));
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Gavel}
        className="max-w-2xl"
        title={policy.name}
        description={t("Sürüm {version}", { version: policy.version })}
        footer={
          policy.require_ack && !policy.acked_at ? (
            <Button onClick={() => void ack()} disabled={busy}>
              {t("Okudum, onayladım")}
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {t("Kapat", undefined, "close")}
            </Button>
          )
        }
      >
        <PolicyBody body={policy.body} />
        <ul className="flex flex-col gap-2 text-sm">
          {policy.rules.map((r) => {
            const [before, after] = sentenceParts(r);
            // A role arrives already as its name.
            const type = r.type === "role" ? "choice" : r.type;
            return (
              <li key={r.code} className="border-b border-border pb-2">
                {before}
                <b>{formatValue({ ...r, type }, r.value)}</b>
                {after}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Files and linked records under an announcement; each row opens what it names. */
export function Attachments({ details }: { details: Pick<Details, "files" | "links"> }) {
  const panel = usePanel();
  const navigate = useNavigate();
  const [policy, setPolicy] = useState<{ id: string; text: PolicyText }>();

  async function open(l: LinkItem) {
    if (l.kind === "policy") {
      const { data, error } = await supabase.rpc("open_policy", { p_policy_id: l.id });
      if (error) return toast.error(t("Yönetmelik açılamadı"));
      return setPolicy({ id: l.id, text: data as unknown as PolicyText });
    }
    const to = {
      document: recordLink("evrak", l.id),
      survey: "anketler",
      training: "egitimler",
      request: `talepler?yeni=${l.id}`,
    }[l.kind];
    void navigate(`/${panel.slug}/${to}`);
  }

  const rows = [
    ...details.files.map((f) => ({
      key: f.path,
      title: f.name,
      note: t("Ek dosya, indir"),
      icon: Paperclip,
      open: () => void downloadAttachment(f),
    })),
    ...details.links.map((l) => ({
      key: l.id,
      title: l.title,
      note: `${t(LINK_META[l.kind].label)}, ${t(LINK_META[l.kind].action).toLocaleLowerCase()}`,
      icon: LINK_META[l.kind].icon,
      open: () => void open(l),
    })),
  ];
  return (
    <>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {rows.map(({ key, title, note, icon: Icon, open }) => (
          <li key={key} className="min-w-0 border-b border-border">
            <button
              type="button"
              onClick={open}
              className="group flex w-full items-center gap-3 py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
                <Icon className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium group-hover:text-primary">{title}</span>
                <span className="text-xs text-foreground-muted">{note}</span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-foreground-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none" />
            </button>
          </li>
        ))}
      </ul>
      {policy && (
        <PolicyDialog id={policy.id} policy={policy.text} onClose={() => setPolicy(undefined)} />
      )}
    </>
  );
}

/** The editor's chosen links, with a searchable picker of the records that can be linked. */
export function LinkPicker({
  options,
  links,
  onChange,
  open,
  onOpenChange,
}: {
  options: LinkItem[] | undefined;
  links: LinkItem[];
  onChange: (links: LinkItem[]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [find, setFind] = useState("");
  const [group, setGroup] = useState<LinkKind | "all">("all");
  const has = (l: LinkItem) => links.some((x) => x.kind === l.kind && x.id === l.id);
  const toggle = (l: LinkItem) => {
    if (has(l)) return onChange(links.filter((x) => !(x.kind === l.kind && x.id === l.id)));
    if (links.length >= 8) return toast.error(t("En çok 8 bağlantı ekleyebilirsiniz"));
    onChange([...links, l]);
  };
  const shown = (options ?? []).filter(
    (r) => (group === "all" || r.kind === group) && matches(r.title, find),
  );
  return (
    <>
      {links.length ? (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {links.map((l) => {
            const { label, icon: Icon } = LINK_META[l.kind];
            return (
              <li key={l.kind + l.id} className="flex items-center gap-3 py-3 text-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary/10 text-primary">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{l.title}</span>
                  <span className="text-xs text-foreground-muted">{t(label)}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("{name} bağlantısını kaldır", { name: l.title })}
                  onClick={() => toggle(l)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-foreground-muted">
          {t("Evrak, yönetmelik, anket, eğitim ya da talep formuna yönlendirin.")}
        </p>
      )}
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          icon={Link2}
          title={t("Sistemden bağlantı ekle")}
          description={t("Alıcı, yetkisi olan kayda duyurudan tek dokunuşla gider.")}
          footer={<Button onClick={() => onOpenChange(false)}>{t("Tamam")}</Button>}
        >
          <Input
            type="search"
            placeholder={t("Kayıt ara")}
            aria-label={t("Kayıt ara")}
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
          <div role="group" aria-label={t("Kayıt türü")} className="flex flex-wrap gap-1">
            {(["all", ...Object.keys(LINK_META)] as (LinkKind | "all")[]).map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={group === k ? "secondary" : "ghost"}
                aria-pressed={group === k}
                onClick={() => setGroup(k)}
              >
                {k === "all" ? t("Tümü") : t(LINK_META[k].label)}
              </Button>
            ))}
          </div>
          {!options ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t("Kayıt bulunamadı.")}</p>
          ) : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto">
              {shown.map((r) => {
                const { icon: Icon, label } = LINK_META[r.kind];
                return (
                  <li key={r.kind + r.id}>
                    <button
                      type="button"
                      aria-pressed={has(r)}
                      onClick={() => toggle(r)}
                      className="flex w-full items-center gap-3 py-2.5 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                    >
                      <Icon className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        {r.title}
                        <span className="block text-xs text-foreground-muted">{t(label)}</span>
                      </span>
                      {has(r) && <Check className="size-4 text-primary" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
