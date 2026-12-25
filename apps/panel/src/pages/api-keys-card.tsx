import {
  Alert,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  Row,
  Rows,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { KeyRound } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

const SCOPES = {
  employees: "Personel",
  departments: "Bölümler",
  leave: "Kullanılan yıllık izinler",
} as const;
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

interface Key {
  id: string;
  name: string;
  prefix: string;
  scopes: (keyof typeof SCOPES)[];
  last_used_at: string | null;
  revoked_at: string | null;
}

/** Keys the firm's own programs use to read its data. */
export function ApiKeysCard() {
  const panel = usePanel();
  const allowed = panel.permissions.has("api.manage") && panel.features.has("api");
  const [keys, setKeys] = useState<Key[]>([]);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["employees"]);
  const [made, setMade] = useState<string>();
  const [revoking, setRevoking] = useState<Key>();

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("api_keys", { p_tenant_id: panel.tenantId });
    setKeys((data ?? []) as Key[]);
  }, [panel.tenantId]);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);
  if (!allowed) return null;

  async function create(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await supabase.rpc("create_api_key", {
      p_tenant_id: panel.tenantId,
      p_name: name,
      p_scopes: scopes,
    });
    if (error)
      return toast.error(error.code === "22023" ? error.message : "Anahtar oluşturulamadı.");
    setMade(data as string);
    setName("");
    await load();
  }

  async function revoke(id: string) {
    const { error } = await supabase.rpc("revoke_api_key", { p_id: id });
    setRevoking(undefined);
    if (error) toast.error("İptal edilemedi");
    await load();
  }

  return (
    <Block
      title="Firma API"
      icon={KeyRound}
      bodyClassName={blockBodyClass}
      note="Adres: https://api.motivera.app/firm/v1/employees, departments ya da leave. İstekte “Authorization: Bearer anahtar” başlığı gönderilir. TCKN, IBAN, maaş, doğum tarihi, kişisel telefon ve sağlık bilgisi verilmez."
    >
      {made && (
        <Alert tone="success" title="Anahtarı şimdi kopyalayın, bir daha gösterilmez">
          <code className="break-all">{made}</code>
        </Alert>
      )}
      {keys.length > 0 && (
        <Rows>
          {keys.map((k) => (
            <Row
              key={k.id}
              title={k.name}
              detail={`${k.prefix}…, ${k.scopes.map((s) => SCOPES[s]).join(", ")}. ${
                k.revoked_at
                  ? "İptal edildi"
                  : k.last_used_at
                    ? `Son kullanım ${dateFmt.format(new Date(k.last_used_at))}`
                    : "Henüz kullanılmadı"
              }`}
            >
              {!k.revoked_at && (
                <Button size="sm" variant="secondary" onClick={() => setRevoking(k)}>
                  İptal et
                </Button>
              )}
            </Row>
          ))}
        </Rows>
      )}
      <form onSubmit={create} className="flex flex-col gap-3">
        <Field label="Anahtarın adı">
          {(p) => (
            <Input
              {...p}
              maxLength={80}
              placeholder="Örn. muhasebe programı"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-2 text-sm font-medium">Okuyabileceği bilgiler</legend>
          {Object.entries(SCOPES).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={scopes.includes(value)}
                onCheckedChange={(v) =>
                  setScopes((s) => (v === true ? [...s, value] : s.filter((x) => x !== value)))
                }
              />
              {label}
            </label>
          ))}
        </fieldset>
        <Button type="submit" className="self-start" disabled={!name.trim() || !scopes.length}>
          Anahtar oluştur
        </Button>
      </form>
      <ConfirmDialog
        open={Boolean(revoking)}
        onOpenChange={(o) => !o && setRevoking(undefined)}
        title={`“${revoking?.name ?? ""}” anahtarı iptal edilsin mi?`}
        points={["Bu anahtarı kullanan program hemen veri alamaz olur."]}
        confirmLabel="İptal et"
        onConfirm={() => void revoke(revoking!.id)}
      />
    </Block>
  );
}
