import {
  Alert,
  Badge,
  Block,
  blockBodyClass,
  Button,
  ConfirmDialog,
  EmptyState,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@motivera/ui";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Lock,
  MessageSquareMore,
  Pencil,
  Plus,
  Trash2,
} from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { Bubble, TextEditor, useSupportTexts } from "./support-texts";

interface Row {
  id: string;
  body: string;
  enabled: boolean;
  position: number;
}
const TABLE = "support_auto_messages";

/** /destek/otomatik-mesajlar — what a firm reads right after it opens a ticket. */
export function SupportAutoMessagesPage() {
  const { rows, failed, busy, load, save, canManage, canView } = useSupportTexts<Row>(
    TABLE,
    "id, body, enabled, position",
    "position",
  );
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const change = (id: string, values: Partial<Row>) =>
    supabase.from(TABLE).update(values).eq("id", id).select("id");
  function move(from: number, to: number) {
    const next = [...rows!];
    next.splice(to, 0, ...next.splice(from, 1));
    void save(
      next.flatMap((r, i) => (r.position === i + 1 ? [] : [change(r.id, { position: i + 1 })])),
    );
  }

  return (
    <Page
      title="Otomatik mesajlar"
      description="Firma yeni bir destek kaydı açtığında, açık olan mesajlar bu sırayla kayda yazılır."
      width="narrow"
      actions={
        <>
          <Button asChild variant="ghost">
            <Link to="/destek">
              <ArrowLeft />
              Destek kayıtları
            </Link>
          </Button>
          {canManage && rows && (
            <Button onClick={() => setEditing("new")}>
              <Plus />
              Mesaj ekle
            </Button>
          )}
        </>
      }
    >
      {!canView && (
        <p className="text-sm text-foreground-muted">
          Otomatik mesajları görüntüleme yetkiniz yok.
        </p>
      )}
      {failed && (
        <Alert title="Mesajlar yüklenemedi">
          <button type="button" className="underline" onClick={() => void load()}>
            Yeniden dene
          </button>
        </Alert>
      )}
      {canView && !rows && !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Otomatik mesaj yok"
          description="Yeni destek kayıtlarında firmaya otomatik mesaj gitmez."
        />
      )}
      {rows && rows.length > 0 && (
        <>
          <div className="flex flex-col gap-4">
            {rows.map((r, i) => (
              <Block
                key={r.id}
                title={`${i + 1}. mesaj`}
                icon={MessageSquareMore}
                bodyClassName={blockBodyClass}
                action={
                  <>
                    {!r.enabled && <Badge tone="neutral">Kapalı</Badge>}
                    <Switch
                      aria-label={`${i + 1}. mesaj gönderilsin`}
                      checked={r.enabled}
                      disabled={!canManage || busy}
                      onCheckedChange={(enabled) => void save([change(r.id, { enabled })])}
                    />
                  </>
                }
              >
                <Bubble body={r.body} />
                {canManage && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${i + 1}. mesajı yukarı taşı`}
                      disabled={busy || i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${i + 1}. mesajı aşağı taşı`}
                      disabled={busy || i === rows.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(r)}>
                      <Trash2 />
                      Sil
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                      <Pencil />
                      Düzenle
                    </Button>
                  </div>
                )}
              </Block>
            ))}
          </div>
          <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
            Metinler örnek bilgilerle gösterilir. Otomatik mesaj yanıt sayılmaz: kayıt ekibin
            yanıtını beklemeye devam eder ve firmaya e-posta gitmez.
          </p>
        </>
      )}

      {canView && <AutoClose canManage={canManage} />}

      {editing && (
        <TextEditor
          heading={editing === "new" ? "Otomatik mesaj ekle" : "Mesajı düzenle"}
          initial={{ body: editing === "new" ? "" : editing.body }}
          max={1000}
          hint="Alanlar kayıt açılırken doldurulur."
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const ok = await save([
              editing === "new"
                ? supabase
                    .from(TABLE)
                    .insert({ body, position: (rows?.at(-1)?.position ?? 0) + 1 })
                    .select("id")
                : change(editing.id, { body }),
            ]);
            if (ok) {
              setEditing(null);
              toast.success("Mesaj kaydedildi");
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          title="Otomatik mesaj silinsin mi?"
          points={[
            "Yeni destek kayıtlarına bu mesaj yazılmaz.",
            "Daha önce gönderilen mesajlar kayıtlarda kalır.",
            "Bu işlem geri alınamaz.",
          ]}
          confirmLabel="Mesajı sil"
          busy={busy}
          onConfirm={async () => {
            const ok = await save([
              supabase.from(TABLE).delete().eq("id", deleting.id).select("id"),
            ]);
            if (ok) setDeleting(null);
          }}
        />
      )}
    </Page>
  );
}

const DAYS = [3, 7, 14, 30];

/** After how many days a solved ticket closes by itself. */
function AutoClose({ canManage }: { canManage: boolean }) {
  // undefined: not loaded, null: off.
  const [days, setDays] = useState<number | null>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase
      .from("support_settings")
      .select("auto_close_days")
      .single()
      .then(({ data, error }) => {
        if (!live) return;
        setFailed(!!error);
        if (data) setDays(data.auto_close_days as number | null);
      });
    return () => {
      live = false;
    };
  }, []);

  async function change(next: number | null) {
    setBusy(true);
    // A write that RLS drops returns no row.
    const { data, error } = await supabase
      .from("support_settings")
      .update({ auto_close_days: next })
      .eq("id", true)
      .select("auto_close_days");
    setBusy(false);
    if (error || !data.length) return toast.error("Kaydedilemedi, yeniden deneyin");
    setDays(next);
    toast.success(
      next ? `Çözülen kayıtlar ${next} gün sonra kapanacak` : "Otomatik kapanma kapatıldı",
    );
  }

  return (
    <Block
      title="Çözülen kayıtların kapanması"
      note="Çözüldü işaretlenen kayda bu süre içinde firma yazmazsa kayıt kendiliğinden kapanır. Firma yazarsa kayıt yeniden açılır ve süre baştan başlar."
      icon={Lock}
      bodyClassName={blockBodyClass}
    >
      {failed ? (
        <Alert>Ayar yüklenemedi, sayfayı yenileyin.</Alert>
      ) : (
        <Select
          value={days === undefined ? "" : String(days ?? "off")}
          disabled={!canManage || busy || days === undefined}
          onValueChange={(v) => void change(v === "off" ? null : Number(v))}
        >
          <SelectTrigger className="sm:max-w-64" aria-label="Çözülen kayıt ne zaman kapansın">
            <SelectValue placeholder="Yükleniyor…" />
          </SelectTrigger>
          <SelectContent>
            {DAYS.map((d) => (
              <SelectItem key={d} value={String(d)}>
                {d} gün sonra
              </SelectItem>
            ))}
            <SelectItem value="off">Kendiliğinden kapanmasın</SelectItem>
          </SelectContent>
        </Select>
      )}
    </Block>
  );
}
