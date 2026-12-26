import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Page,
  toast,
  Rows,
  Block,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconTile,
  Progress,
  Row,
  columnHelper,
  facetFilter,
} from "@motivera/ui";
import {
  Plus,
  Archive,
  Check,
  ChartColumn,
  Ellipsis,
  Eye,
  FileClock,
  FileText,
  PencilLine,
  SlidersHorizontal,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Narrowed } from "./narrowed";
import { usePanel } from "../lib/panel";
import { useAskedRecord } from "../lib/asked-record";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import { type Audience, audienceText } from "./audience";
import {
  type DocSettings,
  SettingsFields,
  settingsParams,
  settingsProblem,
} from "./document-settings";
import { daysLeft } from "./documents";
import { own } from "./payroll-section";

interface Mine {
  id: string;
  title: string;
  category: string | null;
  description: string | null;
  requires_ack: boolean;
  valid_until: string | null;
  version: number;
  file_path: string;
  file_name: string;
  updated_at: string;
  acked_at: string | null;
}
export interface Doc extends Omit<Mine, "acked_at"> {
  status: "active" | "archived";
  acked: number;
  people: number;
  audience: Audience;
  target_ids: string[];
  /** Set when it was written in the panel's editor. */
  source_path: string | null;
}
interface Version {
  version: number;
  file_path: string;
  file_name: string;
  note: string | null;
  created_at: string;
}
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

async function openFile(bucketPath: string) {
  const { data, error } = await supabase.storage.from("library").createSignedUrl(bucketPath, 120);
  if (error || !data) return toast.error(t("Dosya açılamadı"));
  window.open(data.signedUrl, "_blank", "noopener");
}

function validity(validUntil: string | null) {
  const left = daysLeft(validUntil);
  if (left === null) return null;
  if (left < 0)
    return (
      <Badge tone="danger" dot>
        {t("Süresi doldu")}
      </Badge>
    );
  if (left <= 30)
    return (
      <Badge tone="warning" dot>
        {t("{count} gün kaldı", { count: left })}
      </Badge>
    );
  return null;
}

const NO_DOCS: Doc[] = [];
const SEARCH = {
  placeholder: t("Evrak veya kategori ara"),
  text: (d: Doc) => `${d.title} ${d.category ?? ""}`,
};
const STATUS_OPTIONS = [
  { value: "active", label: t("Yayında") },
  { value: "archived", label: t("Arşivde") },
];

/** Evrak: the firm's library. The audience reads and confirms; people with documents.manage upload, version and see the report. */
export function LibraryPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("documents.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [docs, setDocs] = useState<Doc[]>();
  const [editing, setEditing] = useState<Doc | null>(null);
  const navigate = useNavigate();
  const [report, setReport] = useState<Doc | null>(null);
  const [history, setHistory] = useState<Doc | null>(null);
  const [archiving, setArchiving] = useState<Doc | null>(null);
  // From the start page: ?goster=suresi, the active documents that run out within 30 days or already have.
  // ?goster=onaysiz: active documents somebody has still not acknowledged.
  const view = useSearchParams()[0].get("goster");
  const shownDocs =
    view === "suresi"
      ? docs?.filter((d) => d.status === "active" && (daysLeft(d.valid_until) ?? 31) <= 30)
      : view === "onaysiz"
        ? docs?.filter((d) => d.status === "active" && d.requires_ack && d.acked < d.people)
        : docs;

  const load = useCallback(() => {
    supabase.rpc("my_documents", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setMine((data as Mine[] | null) ?? []);
    });
    if (manage)
      supabase
        .rpc("list_documents", { p_tenant_id: panel.tenantId })
        .then(({ data }) => setDocs((data as Doc[] | null) ?? []));
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);
  // Read by the person: its row. Only managed: its versions, where the file opens.
  useAskedRecord(
    mine &&
      ((id) => {
        const doc = mine.some((m) => m.id === id) ? undefined : docs?.find((d) => d.id === id);
        if (doc) setHistory(doc);
        return doc !== undefined;
      }),
  );

  const waiting = (mine ?? []).filter((m) => m.requires_ack && !m.acked_at).length;
  const columns = useMemo(() => {
    const h = columnHelper<Doc>();
    return [
      h.accessor("title", {
        header: t("Evrak"),
        enableHiding: false,
        sortFn: "text",
        cell: ({ row: { original: d } }) => (
          <span className="flex min-w-64 items-center gap-3">
            <IconTile icon={FileText} />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{d.title}</span>
              <span className="text-[0.8125rem] text-foreground-muted">
                {d.category ? `${d.category}, ` : ""}
                {t("sürüm {version}", { version: d.version })}
              </span>
            </span>
          </span>
        ),
      }),
      h.accessor((d) => audienceText(d.audience, d.target_ids.length), {
        id: "audience",
        header: t("Kimler görür"),
        sortFn: "text",
      }),
      h.accessor((d) => (d.requires_ack ? d.acked / Math.max(d.people, 1) : -1), {
        id: "ack",
        header: t("Onay"),
        sortFn: "alphanumeric",
        cell: ({ row: { original: d } }) =>
          d.requires_ack ? (
            <Progress
              value={d.acked}
              max={d.people}
              label={t("{title}: onaylayanlar", { title: d.title })}
            />
          ) : (
            <span className="text-foreground-muted">{t("İstenmiyor")}</span>
          ),
      }),
      h.accessor((d) => d.valid_until ?? "", {
        id: "valid_until",
        header: t("Geçerlilik"),
        sortFn: "alphanumeric",
        cell: ({ row: { original: d } }) =>
          d.valid_until ? (
            <span className="flex items-center gap-2 whitespace-nowrap">
              {dateFmt.format(new Date(`${d.valid_until}T00:00:00`))}
              {d.status === "active" && validity(d.valid_until)}
            </span>
          ) : (
            <span className="text-foreground-muted">{t("Süresiz")}</span>
          ),
      }),
      h.accessor("status", {
        header: t("Durum"),
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              {t("Yayında")}
            </Badge>
          ) : (
            <Badge>{t("Arşivde")}</Badge>
          ),
      }),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">{t("İşlemler")}</span>,
        enableHiding: false,
        cell: ({ row: { original: d } }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("{title}: işlemler", { title: d.title })}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {d.requires_ack && (
                <DropdownMenuItem onSelect={() => setReport(d)}>
                  <ChartColumn />
                  {t("Onay raporu")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setHistory(d)}>
                <FileClock />
                {t("Sürümler")}
              </DropdownMenuItem>
              {d.status === "active" && (
                <>
                  <DropdownMenuItem
                    onSelect={() => void navigate(`/${panel.slug}/evrak/${d.id}/surum`)}
                  >
                    <PencilLine />
                    {d.source_path ? t("Metni düzenle") : t("Yeni sürüm hazırla")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEditing(d)}>
                    <SlidersHorizontal />
                    {t("Ayarlar")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem tone="danger" onSelect={() => setArchiving(d)}>
                    <Archive />
                    {t("Arşivle")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      }),
    ];
  }, [navigate, panel.slug]);

  async function confirm(m: Mine) {
    const { error } = await supabase.rpc("ack_document", {
      p_document_id: m.id,
      p_version: m.version,
    });
    if (error?.code === "55000") {
      load();
      return toast.error(t("Bu evrakın yeni sürümü yayınlandı"), {
        description: t("Yeni sürümü açıp okuduktan sonra onaylayın."),
      });
    }
    if (error) return toast.error(t("Onay kaydedilemedi"));
    toast.success(t("Okuduğunuz kaydedildi"));
    waitingChanged();
    load();
  }

  return (
    <Page
      title={t("Evrak")}
      description={t(
        "Firmanın yönetmelik, el kitabı ve formları. Onay istenen evrakı okuyup onaylayın.",
      )}
      actions={
        manage && (
          <Button asChild>
            <Link to={`/${panel.slug}/evrak/yeni`}>
              <Plus />
              {t("Yeni evrak")}
            </Link>
          </Button>
        )
      }
    >
      {/* A narrowed list was asked for: it comes first, without my own documents above it. */}
      {mine === undefined ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : manage && view ? null : mine.length === 0 && !manage ? (
        <EmptyState title={t("Henüz evrak yok")} />
      ) : (
        <Block
          title={t("Size gönderilenler")}
          note={
            waiting
              ? t("{count} evrak onayınızı bekliyor", { count: waiting })
              : t("Onayınızı bekleyen evrak yok")
          }
          icon={FileText}
        >
          {mine.length === 0 ? (
            <p className="p-2.5 text-sm text-foreground-muted">{t("Size gönderilen evrak yok.")}</p>
          ) : (
            <Rows>
              {mine.map((m) => (
                <Row
                  key={m.id}
                  data-record={m.id}
                  lead={
                    <IconTile icon={FileText} tone={m.acked_at ? "success" : "neutral"} size="md" />
                  }
                  title={m.title}
                  detail={
                    <>
                      {m.category ? `${m.category}, ` : ""}
                      {t("sürüm {version}", { version: m.version })},{" "}
                      {dateFmt.format(new Date(m.updated_at))}
                      {m.description && <span className="block">{m.description}</span>}
                    </>
                  }
                >
                  {validity(m.valid_until)}
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={t("{title}: aç", { title: m.title })}
                    onClick={() => void openFile(m.file_path)}
                  >
                    <Eye />
                    {t("Aç")}
                  </Button>
                  {m.requires_ack &&
                    (m.acked_at ? (
                      <Badge tone="success" dot>
                        {t("Onayladınız")}
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={t("{title}: okudum, onayladım", { title: m.title })}
                        onClick={() => void confirm(m)}
                      >
                        <Check />
                        {t("Okudum, onayladım")}
                      </Button>
                    ))}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}

      {manage && view && shownDocs && <Narrowed count={shownDocs.length} />}
      {manage && (
        <DataTable
          caption={t("Evrak yönetimi")}
          title={t("Evrak yönetimi")}
          note={t("Yüklenen evrak, kimlerin gördüğü ve onay durumu")}
          data={shownDocs ?? NO_DOCS}
          loading={!docs}
          columns={columns}
          getRowId={(d) => d.id}
          search={SEARCH}
          filters={[{ column: "status", title: t("Durum"), options: STATUS_OPTIONS }]}
          empty={{ title: t("Henüz evrak eklenmedi") }}
        />
      )}

      {editing && (
        <SettingsDialog
          doc={editing}
          onClose={(saved) => {
            setEditing(null);
            if (saved) load();
          }}
        />
      )}
      {report && <ReportDialog doc={report} onClose={() => setReport(null)} />}
      {history && <HistoryDialog doc={history} onClose={() => setHistory(null)} />}
      <ConfirmDialog
        icon={<Archive />}
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t("Evrak arşive alınsın mı?")}
        description={archiving ? t("{title} kütüphaneden kalkar.", { title: archiving.title }) : ""}
        points={[
          t("Kimse onay vermek zorunda kalmaz."),
          t("Dosyalar ve onay kayıtları silinmez, yönetim listesinde görünür."),
          t("Arşivden geri alınamaz; gerekirse yeni evrak olarak ekleyin."),
        ]}
        confirmLabel={t("Arşive al")}
        tone="danger"
        onConfirm={async () => {
          const d = archiving;
          setArchiving(null);
          if (!d) return;
          const { error } = await supabase.rpc("archive_document", { p_document_id: d.id });
          if (error) return toast.error(error.message);
          toast.success(t("Evrak arşive alındı"));
          load();
        }}
      />
    </Page>
  );
}

function SettingsDialog({ doc, onClose }: { doc: Doc; onClose: (saved: boolean) => void }) {
  const [value, setValue] = useState<DocSettings>({
    title: doc.title,
    category: doc.category ?? "",
    description: doc.description ?? "",
    ack: doc.requires_ack,
    until: doc.valid_until ?? "",
    audience: doc.audience,
    targets: doc.target_ids,
  });
  const [busy, setBusy] = useState(false);

  async function save() {
    const problem = settingsProblem(value);
    if (problem) return toast.error(problem);
    setBusy(true);
    const { error } = await supabase.rpc("update_document", {
      p_document_id: doc.id,
      ...settingsParams(value),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Evrak güncellendi"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={FileText}
        title={t("Evrak ayarları")}
        description={t("Metin değişmez; yeni metin için yeni sürüm hazırlayın.")}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {t("Kaydet")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={own(save)}>
          <SettingsFields value={value} onChange={setValue} withTitle />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [rows, setRows] =
    useState<{ employee_id: string; full_name: string; acked_at: string | null }[]>();
  useEffect(() => {
    supabase
      .rpc("document_report", { p_document_id: doc.id })
      .then(({ data }) => setRows(data ?? []));
  }, [doc.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ChartColumn}
        title={t("Onay raporu: {title}", { title: doc.title })}
        description={t("Sürüm {version}", { version: doc.version })}
      >
        {rows === undefined ? (
          <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-auto text-sm">
            {rows.map((r) => (
              <li key={r.employee_id} className="flex justify-between gap-3 py-2">
                <span>{r.full_name}</span>
                <span className="text-foreground-muted">
                  {r.acked_at ? dateFmt.format(new Date(r.acked_at)) : t("Bekliyor")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const [rows, setRows] = useState<Version[]>();
  useEffect(() => {
    supabase
      .rpc("document_versions_of", { p_document_id: doc.id })
      .then(({ data }) => setRows(data ?? []));
  }, [doc.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent icon={FileClock} title={t("Sürümler: {title}", { title: doc.title })}>
        {rows === undefined ? (
          <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-auto text-sm">
            {rows.map((v) => (
              <li key={v.version} className="flex items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span>
                    {t("Sürüm {version}", { version: v.version })} ·{" "}
                    {dateFmt.format(new Date(v.created_at))}
                  </span>
                  <span className="truncate text-xs text-foreground-muted">
                    {v.file_name}
                    {v.note ? ` · ${v.note}` : ""}
                  </span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => void openFile(v.file_path)}>
                  {t("Aç")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
