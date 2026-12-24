import {
  EMAIL_GROUPS,
  EMAIL_TEMPLATES,
  type EmailTemplateKey,
  isAuthEmail,
} from "@motivera/shared";
import {
  Alert,
  type AnimatedIcon,
  Badge,
  Block,
  Button,
  OverviewSkeleton,
  Row,
  Rows,
} from "@motivera/ui";
import { ClipboardList, Headphones, House, KeyRound, Pencil, Users } from "@motivera/ui/icons";
import { Link } from "react-router";
import { useEmailHookReady, useEmailVersions, versionLine } from "../lib/system-emails";

const ICONS: Record<string, AnimatedIcon> = {
  "Hesap ve giriş": KeyRound,
  "Firma ve abonelik": House,
  "Talepler ve raporlar": ClipboardList,
  Destek: Headphones,
  "HQ ekibi": Users,
};

/** The mails the system sends by itself, each with its own editor page. */
export function SystemEmailList() {
  const { versions, failed } = useEmailVersions();
  const hookReady = useEmailHookReady();
  if (failed)
    return (
      <Alert title="E-postalar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
    );
  if (!versions) return <OverviewSkeleton />;

  const status = (key: EmailTemplateKey) => {
    const last = versions.find((v) => v.key === key);
    const changed = last && !last.is_default;
    return (
      <>
        {changed && <Badge tone="accent">Değiştirildi</Badge>}
        {isAuthEmail(key) && hookReady === false && <Badge tone="warning">Bağlantı bekliyor</Badge>}
      </>
    );
  };
  return (
    <div className="flex flex-col gap-4">
      {hookReady === false && <HookNotice />}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {EMAIL_GROUPS.map((g) => (
          <Block key={g.title} title={g.title} icon={ICONS[g.title]}>
            <Rows>
              {g.keys.map((key) => {
                const { name, description } = EMAIL_TEMPLATES[key];
                const last = versions.find((v) => v.key === key && !v.is_default);
                return (
                  <Row
                    key={key}
                    title={name}
                    detail={
                      <>
                        {description}
                        {last && <span className="block">Son değişiklik: {versionLine(last)}</span>}
                      </>
                    }
                  >
                    {status(key)}
                    <Button asChild size="sm" variant="secondary">
                      <Link to={`/eposta-sablonlari/sistem/${key}`} aria-label={`${name}: düzenle`}>
                        <Pencil />
                        Düzenle
                      </Link>
                    </Button>
                  </Row>
                );
              })}
            </Rows>
          </Block>
        ))}
      </div>
    </div>
  );
}

export const HookNotice = () => (
  <Alert tone="info" title="Giriş e-postalarının bağlantısı henüz açılmadı">
    E-posta doğrulama, şifre sıfırlama, şifre değişti bildirimi, adres değişikliği ve HQ daveti şu
    an varsayılan metinle gidiyor. Burada kaydettiğiniz metin, bağlantı açılınca kullanılmaya
    başlar.
  </Alert>
);
