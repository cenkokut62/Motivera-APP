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
import { Link, useNavigate } from "react-router";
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
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

async function openFile(bucketPath: string) {
  const { data, error } = await supabase.storage.from("library").createSignedUrl(bucketPath, 120);
  if (error || !data) return toast.error("Dosya açılamadı");
  window.open(data.signedUrl, "_blank", "noopener");
}

function validity(validUntil: string | null) {
  const left = daysLeft(validUntil);
  if (left === null) return null;
  if (left < 0)
    return (
      <Badge tone="danger" dot>
        Süresi doldu
      </Badge>
    );
  if (left <= 30)
    return (
      <Badge tone="warning" dot>
        {left} gün kaldı
      </Badge>
    );
  return null;
}

const NO_DOCS: Doc[] = [];
const SEARCH = {
  placeholder: "Evrak veya kategori ara",
  text: (d: Doc) => `${d.title} ${d.category ?? ""}`,
};
const STATUS_OPTIONS = [
  { value: "active", label: "Yayında" },
  { value: "archived", label: "Arşivde" },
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
        header: "Evrak",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row: { original: d } }) => (
          <span className="flex min-w-64 items-center gap-3">
            <IconTile icon={FileText} />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{d.title}</span>
              <span className="text-[0.8125rem] text-foreground-muted">
                {d.category ? `${d.category}, ` : ""}sürüm {d.version}
              </span>
            </span>
          </span>
        ),
      }),
      h.accessor((d) => audienceText(d.audience, d.target_ids.length), {
        id: "audience",
        header: "Kimler görür",
        sortFn: "text",
      }),
      h.accessor((d) => (d.requires_ack ? d.acked / Math.max(d.people, 1) : -1), {
        id: "ack",
        header: "Onay",
        sortFn: "alphanumeric",
        cell: ({ row: { original: d } }) =>
          d.requires_ack ? (
            <Progress value={d.acked} max={d.people} label={`${d.title}: onaylayanlar`} />
          ) : (
            <span className="text-foreground-muted">İstenmiyor</span>
          ),
      }),
      h.accessor((d) => d.valid_until ?? "", {
        id: "valid_until",
        header: "Geçerlilik",
        sortFn: "alphanumeric",
        cell: ({ row: { original: d } }) =>
          d.valid_until ? (
            <span className="flex items-center gap-2 whitespace-nowrap">
              {dateFmt.format(new Date(`${d.valid_until}T00:00:00`))}
              {d.status === "active" && validity(d.valid_until)}
            </span>
          ) : (
            <span className="text-foreground-muted">Süresiz</span>
          ),
      }),
      h.accessor("status", {
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              Yayında
            </Badge>
          ) : (
            <Badge>Arşivde</Badge>
          ),
      }),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">İşlemler</span>,
        enableHiding: false,
        cell: ({ row: { original: d } }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${d.title}: işlemler`}>
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {d.requires_ack && (
                <DropdownMenuItem onSelect={() => setReport(d)}>
                  <ChartColumn />
                  Onay raporu
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setHistory(d)}>
                <FileClock />
                Sürümler
              </DropdownMenuItem>
              {d.status === "active" && (
                <>
                  <DropdownMenuItem
                    onSelect={() => void navigate(`/${panel.slug}/evrak/${d.id}/surum`)}
                  >
                    <PencilLine />
                    {d.source_path ? "Metni düzenle" : "Yeni sürüm hazırla"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEditing(d)}>
                    <SlidersHorizontal />
                    Ayarlar
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem tone="danger" onSelect={() => setArchiving(d)}>
                    <Archive />
                    Arşivle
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
      return toast.error("Bu evrakın yeni sürümü yayınlandı", {
        description: "Yeni sürümü açıp okuduktan sonra onaylayın.",
      });
    }
    if (error) return toast.error("Onay kaydedilemedi");
    toast.success("Okuduğunuz kaydedildi");
    waitingChanged();
    load();
  }

  return (
    <Page
      title="Evrak"
      description="Firmanın yönetmelik, el kitabı ve formları. Onay istenen evrakı okuyup onaylayın."
      actions={
        manage && (
          <Button asChild>
            <Link to={`/${panel.slug}/evrak/yeni`}>
              <Plus />
              Yeni evrak
            </Link>
          </Button>
        )
      }
    >
      {mine === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : mine.length === 0 && !manage ? (
        <EmptyState title="Henüz evrak yok" />
      ) : (
        <Block
          title="Size gönderilenler"
          note={waiting ? `${waiting} evrak onayınızı bekliyor` : "Onayınızı bekleyen evrak yok"}
          icon={FileText}
        >
          {mine.length === 0 ? (
            <p className="p-2.5 text-sm text-foreground-muted">Size gönderilen evrak yok.</p>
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
                      {m.category ? `${m.category}, ` : ""}sürüm {m.version},{" "}
                      {dateFmt.format(new Date(m.updated_at))}
                      {m.description && <span className="block">{m.description}</span>}
                    </>
                  }
                >
                  {validity(m.valid_until)}
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`${m.title}: aç`}
                    onClick={() => void openFile(m.file_path)}
                  >
                    <Eye />
                    Aç
                  </Button>
                  {m.requires_ack &&
                    (m.acked_at ? (
                      <Badge tone="success" dot>
                        Onayladınız
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`${m.title}: okudum, onayladım`}
                        onClick={() => void confirm(m)}
                      >
                        <Check />
                        Okudum, onayladım
                      </Button>
                    ))}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}

      {manage && (
        <DataTable
          caption="Evrak yönetimi"
          title="Evrak yönetimi"
          note="Yüklenen evrak, kimlerin gördüğü ve onay durumu"
          data={docs ?? NO_DOCS}
          loading={!docs}
          columns={columns}
          getRowId={(d) => d.id}
          search={SEARCH}
          filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
          empty={{ title: "Henüz evrak eklenmedi" }}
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
        title="Evrak arşive alınsın mı?"
        description={archiving ? `${archiving.title} kütüphaneden kalkar.` : ""}
        points={[
          "Kimse onay vermek zorunda kalmaz.",
          "Dosyalar ve onay kayıtları silinmez, yönetim listesinde görünür.",
          "Arşivden geri alınamaz; gerekirse yeni evrak olarak ekleyin.",
        ]}
        confirmLabel="Arşive al"
        tone="danger"
        onConfirm={async () => {
          const d = archiving;
          setArchiving(null);
          if (!d) return;
          const { error } = await supabase.rpc("archive_document", { p_document_id: d.id });
          if (error) return toast.error(error.message);
          toast.success("Evrak arşive alındı");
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
    toast.success("Evrak güncellendi");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={FileText}
        title="Evrak ayarları"
        description="Metin değişmez; yeni metin için yeni sürüm hazırlayın."
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              Kaydet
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
        title={`Onay raporu: ${doc.title}`}
        description={`Sürüm ${doc.version}`}
      >
        {rows === undefined ? (
          <p className="text-sm text-foreground-muted">Yükleniyor…</p>
        ) : (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-auto text-sm">
            {rows.map((r) => (
              <li key={r.employee_id} className="flex justify-between gap-3 py-2">
                <span>{r.full_name}</span>
                <span className="text-foreground-muted">
                  {r.acked_at ? dateFmt.format(new Date(r.acked_at)) : "Bekliyor"}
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
      <DialogContent icon={FileClock} title={`Sürümler: ${doc.title}`}>
        {rows === undefined ? (
          <p className="text-sm text-foreground-muted">Yükleniyor…</p>
        ) : (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-auto text-sm">
            {rows.map((v) => (
              <li key={v.version} className="flex items-center justify-between gap-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span>
                    Sürüm {v.version} · {dateFmt.format(new Date(v.created_at))}
                  </span>
                  <span className="truncate text-xs text-foreground-muted">
                    {v.file_name}
                    {v.note ? ` · ${v.note}` : ""}
                  </span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => void openFile(v.file_path)}>
                  Aç
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
