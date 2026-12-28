// System e-mail registry. Every e-mail the system sends is declared here with its placeholders.
// HQ may change the texts (private.email_template_versions, /eposta-sablonlari/sistem); the ones here are the default
// and the fallback. Keys and placeholders stay here. Add a new e-mail or variable here first.

export interface EmailPlaceholder {
  /** Shown to HQ editors. */
  label: string;
  /** Used by the live preview. */
  example: string;
}

export interface EmailTemplate<P extends string = string> {
  name: string;
  /** Who gets it and when. */
  description: string;
  placeholders: Record<P, EmailPlaceholder>;
  subject: string;
  html: string;
  text: string;
}

const layout = (body: string) => `<!doctype html>
<html lang="tr">
<body style="margin:0;padding:0;background:#F4F3F9;font-family:'IBM Plex Sans',Arial,sans-serif;color:#06123C">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E7E6F0;border-radius:10px">
        <tr><td style="padding:32px 32px 8px;font-size:18px;font-weight:600;letter-spacing:-0.01em">Motivera</td></tr>
${body}
      </table>
    </td></tr>
  </table>
</body>
</html>
`;

/** A plain mail: title, paragraphs, one button, a closing line. Both parts from the same sentences. */
function mail(title: string, lines: string[], cta: [label: string, link: string], foot: string) {
  const row = (top: number, style: string, body: string) =>
    `        <tr><td style="padding:${top}px 32px 0;${style}">${body}</td></tr>`;
  const html = layout(
    [
      row(8, "font-size:22px;line-height:1.25;font-weight:600", title),
      ...lines.map((l) => row(16, "font-size:16px;line-height:1.5;color:#5B6178", l)),
      row(
        24,
        "",
        `<a href="${cta[1]}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">${cta[0]}</a>`,
      ),
      `        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">${foot}</td></tr>`,
    ].join("\n"),
  );
  return { html, text: [title, ...lines, `${cta[0]}: ${cta[1]}`, foot].join("\n\n") };
}

const OWNER_FOOT =
  "Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.";
const PANEL_URL = {
  label: "Abonelik sayfası",
  example: "https://panel.motivera.app/kaya-tekstil/abonelik",
};
const HQ_URL = { label: "HQ sayfası", example: "https://hq.motivera.app/odemeler" };
const FIRM = { label: "Firma adı", example: "Kaya Tekstil" };
const CODE = { label: "Referans kodu", example: "MTR-2026-8492" };
const AMOUNT = { label: "Tutar", example: "12.500,00 TL" };

export const EMAIL_TEMPLATES = {
  // Sent by Supabase Auth: through the Send Email hook when it is on (routes/email-hook.ts), otherwise by Supabase
  // from supabase/templates. A test keeps the two texts the same.
  auth_confirmation: {
    name: "E-posta doğrulama",
    description: "Panelden firma kaydı açan kişiye, adresini doğrulaması için gider.",
    placeholders: {
      actionUrl: {
        label: "Doğrulama bağlantısı",
        example: "https://panel.motivera.app/kaya-tekstil/dogrula",
      },
    },
    subject: "Motivera hesabınızı doğrulayın",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">E-posta adresinizi doğrulayın</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera hesabınızı açmak için e-posta adresinizi doğrulayın. Doğruladıktan sonra firmanızın paneline giriş yapabilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">E-postamı doğrula</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.</td></tr>`),
    text: `E-posta adresinizi doğrulayın

Motivera hesabınızı açmak için e-posta adresinizi doğrulayın. Doğruladıktan sonra firmanızın paneline giriş yapabilirsiniz.

E-postamı doğrula: {{actionUrl}}

Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.`,
  } satisfies EmailTemplate<"actionUrl">,
  auth_invite: {
    name: "HQ ekibine davet",
    description: "HQ ekibine yeni eklenen ve Motivera hesabı olmayan kişiye gider.",
    placeholders: {
      actionUrl: {
        label: "Daveti kabul etme bağlantısı",
        example: "https://hq.motivera.app/davet",
      },
    },
    subject: "Motivera'ya davet edildiniz",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Motivera'ya davet edildiniz</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera paneline yetkili olarak davet edildiniz. Daveti kabul edip şifrenizi belirleyin.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Daveti kabul et</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz. Davet bağlantısı tek kullanımlıktır ve 1 saat geçerlidir; süresi dolarsa sizi davet eden kişiden daveti yeniden göndermesini isteyin.</td></tr>`),
    text: `Motivera'ya davet edildiniz

Motivera paneline yetkili olarak davet edildiniz. Daveti kabul edip şifrenizi belirleyin.

Daveti kabul et: {{actionUrl}}

Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz. Davet bağlantısı tek kullanımlıktır ve 1 saat geçerlidir; süresi dolarsa sizi davet eden kişiden daveti yeniden göndermesini isteyin.`,
  } satisfies EmailTemplate<"actionUrl">,
  auth_recovery: {
    name: "Şifre sıfırlama",
    description: 'Giriş ekranında "Şifremi unuttum" diyen kişiye gider.',
    placeholders: {
      actionUrl: {
        label: "Yeni şifre belirleme bağlantısı",
        example: "https://panel.motivera.app/kaya-tekstil/sifre-yenile",
      },
    },
    subject: "Motivera şifre sıfırlama",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Şifrenizi sıfırlayın</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera hesabınız için şifre sıfırlama isteği aldık. Yeni şifrenizi belirlemek için aşağıdaki bağlantıyı kullanın.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Yeni şifre belirle</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.</td></tr>`),
    text: `Şifrenizi sıfırlayın

Motivera hesabınız için şifre sıfırlama isteği aldık. Yeni şifrenizi belirlemek için aşağıdaki bağlantıyı kullanın.

Yeni şifre belirle: {{actionUrl}}

Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.`,
  } satisfies EmailTemplate<"actionUrl">,
  auth_email_change: {
    name: "E-posta adresi değişikliği",
    description:
      "Hesabın e-posta adresi değişirken hem eski hem yeni adrese gider; ikisi de onaylamalıdır.",
    placeholders: {
      newEmail: { label: "Yeni e-posta adresi", example: "selin@kayatekstil.com.tr" },
      actionUrl: { label: "Onay bağlantısı", example: "https://panel.motivera.app/kaya-tekstil" },
    },
    subject: "Yeni e-posta adresinizi doğrulayın",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Yeni e-posta adresinizi doğrulayın</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera hesabınızın e-posta adresini {{newEmail}} olarak değiştirmek istediniz. Değişikliği tamamlamak için doğrulayın.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Değişikliği onayla</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.</td></tr>`),
    text: `Yeni e-posta adresinizi doğrulayın

Motivera hesabınızın e-posta adresini {{newEmail}} olarak değiştirmek istediniz. Değişikliği tamamlamak için doğrulayın.

Değişikliği onayla: {{actionUrl}}

Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.`,
  } satisfies EmailTemplate<"newEmail" | "actionUrl">,
  auth_password_changed: {
    name: "Şifre değişti bildirimi",
    description: "Hesabın şifresi değişince hesap sahibine gider.",
    placeholders: {
      email: { label: "Hesabın e-posta adresi", example: "selin@kayatekstil.com.tr" },
    },
    subject: "Motivera şifreniz değiştirildi",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Şifreniz değiştirildi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{email}} hesabınızın şifresi az önce değiştirildi.</td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu değişikliği siz yapmadıysanız hemen şifre sıfırlama yapın ve destek@motivera.app adresine yazın.</td></tr>`),
    text: `Şifreniz değiştirildi

{{email}} hesabınızın şifresi az önce değiştirildi.

Bu değişikliği siz yapmadıysanız hemen şifre sıfırlama yapın ve destek@motivera.app adresine yazın.`,
  } satisfies EmailTemplate<"email">,
  security_alert: {
    name: "Güvenlik uyarısı",
    description:
      "Kısa sürede olağandışı sayıda güvenlik olayı olunca güvenlik yetkililerine gider.",
    placeholders: {
      summary: { label: "Ne oldu", example: "Son 10 dakikada 42 hatalı giriş" },
      hqUrl: { label: "Güvenlik sayfası", example: "https://hq.motivera.app/guvenlik" },
    },
    subject: "Motivera güvenlik uyarısı",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Olağandışı bir artış var</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{summary}}.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{hqUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Güvenlik sayfasını aç</a>
        </td></tr>`),
    text: `Olağandışı bir artış var

{{summary}}.

Güvenlik sayfası: {{hqUrl}}`,
  } satisfies EmailTemplate<"summary" | "hqUrl">,
  login_locked: {
    name: "Giriş kilidi bildirimi",
    description: "Bir panel hesabında 5 hatalı giriş denemesi olunca hesap sahibine gider.",
    placeholders: {
      lockedUntil: { label: "Kilidin açılacağı zaman", example: "14.12.2026 15:30" },
      resetUrl: {
        label: "Şifre sıfırlama sayfası",
        example: "https://panel.motivera.app/sifremi-unuttum",
      },
    },
    subject: "Motivera hesabınızda hatalı giriş denemeleri",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Girişiniz geçici olarak kilitlendi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Hesabınıza art arda hatalı şifreyle giriş denendi. Güvenliğiniz için girişi {{lockedUntil}} saatine kadar durdurduk.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Denemeleri siz yapmadıysanız şifrenizi değiştirmenizi öneririz.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{resetUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Şifremi sıfırla</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu e-posta bir güvenlik bildirimidir; yanıtlamanız gerekmez.</td></tr>`),
    text: `Girişiniz geçici olarak kilitlendi

Hesabınıza art arda hatalı şifreyle giriş denendi. Güvenliğiniz için girişi {{lockedUntil}} saatine kadar durdurduk.

Denemeleri siz yapmadıysanız şifrenizi değiştirmenizi öneririz: {{resetUrl}}

Bu e-posta bir güvenlik bildirimidir; yanıtlamanız gerekmez.`,
  } satisfies EmailTemplate<"lockedUntil" | "resetUrl">,
  account_created: {
    name: "Personel hesabı açıldı",
    description:
      "Personel kartı açılınca yeni hesaba geçici kodla gider. Kod 7 gün geçerlidir; ilk girişte yeni şifre istenir. Kartta e-posta yoksa gitmez.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      code: { label: "Geçici kod (6 hane)", example: "482913" },
      loginUrl: { label: "Giriş sayfası", example: "https://panel.motivera.app/kaya-tekstil" },
    },
    subject: "{{tenantName}} personel hesabınız açıldı",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Personel hesabınız açıldı</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} firmasında personel hesabınız açıldı. Geçici kodunuz 7 gün geçerlidir:</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:28px;font-weight:600;letter-spacing:0.2em;font-family:'IBM Plex Mono',Menlo,monospace">{{code}}</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera mobil uygulamasında telefon numaranızla ya da aşağıdaki sayfada e-posta adresinizle, şifre yerine bu kodu yazarak girin. İlk girişte yeni şifre belirlemeniz istenecek.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{loginUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Giriş sayfasını aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Kodu kimseyle paylaşmayın. Motivera ve firmanız kodu hiçbir zaman sizden istemez.</td></tr>`),
    text: `Personel hesabınız açıldı

{{tenantName}} firmasında personel hesabınız açıldı. Geçici kodunuz: {{code}} (7 gün geçerli).

Motivera mobil uygulamasında telefon numaranızla ya da {{loginUrl}} adresinde e-posta adresinizle, şifre yerine bu kodu yazarak girin. İlk girişte yeni şifre belirlemeniz istenecek.

Kodu kimseyle paylaşmayın. Motivera ve firmanız kodu hiçbir zaman sizden istemez.`,
  } satisfies EmailTemplate<"tenantName" | "code" | "loginUrl">,
  member_added: {
    name: "Firmaya eklenme bildirimi",
    description:
      "Motivera hesabı olan birine yeni bir firmada personel kartı açılınca gider (e-posta ve telefon aynı hesaba ait). Kod gönderilmez; mevcut şifre geçerlidir.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      loginUrl: { label: "Giriş sayfası", example: "https://panel.motivera.app/kaya-tekstil" },
    },
    subject: "{{tenantName}} firmasına eklendiniz",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">{{tenantName}} firmasına eklendiniz</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}}, mevcut Motivera hesabınıza bir personel kartı bağladı. Mevcut şifrenizle giriş yapabilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{loginUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Giriş sayfasını aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu firmada çalışmıyorsanız firmanın İK birimine bildirin.</td></tr>`),
    text: `{{tenantName}} firmasına eklendiniz

{{tenantName}}, mevcut Motivera hesabınıza bir personel kartı bağladı. Mevcut şifrenizle giriş yapabilirsiniz: {{loginUrl}}

Bu firmada çalışmıyorsanız firmanın İK birimine bildirin.`,
  } satisfies EmailTemplate<"tenantName" | "loginUrl">,
  hq_staff_added: {
    name: "HQ ekibine eklenme bildirimi",
    description:
      "Zaten Motivera hesabı olan biri HQ ekibine eklenince ona gider. Yeni adreslere davet e-postası gider.",
    placeholders: {
      loginUrl: { label: "HQ giriş sayfası", example: "https://hq.motivera.app/giris" },
    },
    subject: "Motivera HQ ekibine eklendiniz",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">HQ ekibine eklendiniz</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Motivera HQ paneline erişiminiz açıldı. Mevcut şifrenizle giriş yapın; ilk girişte iki adımlı doğrulamayı kurmanız istenir.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{loginUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">HQ paneline giriş yap</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bunu beklemiyorsanız Motivera ekibine haber verin.</td></tr>`),
    text: `HQ ekibine eklendiniz

Motivera HQ paneline erişiminiz açıldı. Mevcut şifrenizle giriş yapın; ilk girişte iki adımlı doğrulamayı kurmanız istenir: {{loginUrl}}

Bunu beklemiyorsanız Motivera ekibine haber verin.`,
  } satisfies EmailTemplate<"loginUrl">,
  tenant_invite: {
    name: "Firma daveti",
    description:
      "HQ ekibi bir firmayı davet edince firma sahibine gider. Firma ve 14 günlük deneme, davet kabul edilince başlar.",
    placeholders: {
      ownerName: { label: "Firma sahibinin adı", example: "Selin Kaya" },
      companyName: { label: "Firma adı", example: "Kaya Tekstil" },
      inviteUrl: {
        label: "Daveti kabul etme bağlantısı",
        example: "https://panel.motivera.app/davet",
      },
    },
    subject: "{{companyName}} için Motivera davetiniz",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">{{companyName}} Motivera'ya davet edildi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{ownerName}}, {{companyName}} için bir Motivera hesabı hazırladık. Daveti kabul edip şifrenizi belirlediğinizde firmanızın paneli açılır.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">14 günlük ücretsiz deneme o an başlar. Kredi kartı istenmez.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{inviteUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Daveti kabul et</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bağlantı 7 gün geçerlidir ve size özeldir, başkasıyla paylaşmayın. Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz; hesap açılmaz. Adınızın ve e-posta adresinizin nasıl işlendiği <a href="https://motivera.app/kvkk-aydinlatma" style="color:#5B6178">KVKK Aydınlatma Metni</a>'nde yazılıdır.</td></tr>`),
    text: `{{companyName}} Motivera'ya davet edildi

Merhaba {{ownerName}}, {{companyName}} için bir Motivera hesabı hazırladık. Daveti kabul edip şifrenizi belirlediğinizde firmanızın paneli açılır.

14 günlük ücretsiz deneme o an başlar. Kredi kartı istenmez.

Daveti kabul et: {{inviteUrl}}

Bağlantı 7 gün geçerlidir ve size özeldir, başkasıyla paylaşmayın. Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz; hesap açılmaz.

Adınızın ve e-posta adresinizin nasıl işlendiği: https://motivera.app/kvkk-aydinlatma`,
  } satisfies EmailTemplate<"ownerName" | "companyName" | "inviteUrl">,
  trial_reminder: {
    name: "Deneme bitiş hatırlatması",
    description:
      "Deneme sürümündeki firmanın sahibine denemenin 7., 11., 13. ve 14. gününde gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      daysLeft: { label: "Kalan gün", example: "4" },
      endDate: { label: "Denemenin bittiği gün", example: "28 Aralık 2026" },
      billingUrl: {
        label: "Abonelik sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/abonelik",
      },
    },
    subject: "{{tenantName}}: deneme sürenizin bitmesine {{daysLeft}} gün kaldı",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Deneme sürenizin bitmesine {{daysLeft}} gün kaldı</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} için Motivera denemesi {{endDate}} tarihinde bitiyor. Bu tarihten sonra ekibiniz panele ve mobil uygulamaya giriş yapamaz.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Kesintisiz devam etmek için paketinizi seçip aboneliğinizi başlatın. Verileriniz olduğu gibi kalır.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{billingUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aboneliği başlat</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu e-postayı firmanın sahibi olduğunuz için aldınız.</td></tr>`),
    text: `Deneme sürenizin bitmesine {{daysLeft}} gün kaldı

{{tenantName}} için Motivera denemesi {{endDate}} tarihinde bitiyor. Bu tarihten sonra ekibiniz panele ve mobil uygulamaya giriş yapamaz.

Kesintisiz devam etmek için paketinizi seçip aboneliğinizi başlatın: {{billingUrl}}

Bu e-postayı firmanın sahibi olduğunuz için aldınız.`,
  } satisfies EmailTemplate<"tenantName" | "daysLeft" | "endDate" | "billingUrl">,
  transfer_reminder: {
    name: "Havale dönemi bitiş hatırlatması",
    description:
      "Havaleyle ödeyen firmanın sahibine, ödenmiş dönemin bitmesine 14, 7 ve 1 gün kala gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      daysLeft: { label: "Kalan gün", example: "7" },
      endDate: { label: "Ödenmiş dönemin son günü", example: "28 Aralık 2026" },
      billingUrl: {
        label: "Abonelik sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/abonelik",
      },
    },
    subject: "{{tenantName}}: abonelik döneminizin bitmesine {{daysLeft}} gün kaldı",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Abonelik döneminizin bitmesine {{daysLeft}} gün kaldı</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} için ödenmiş Motivera dönemi {{endDate}} tarihinde bitiyor.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Yeni dönemin ücretini havaleyle gönderdiyseniz bir şey yapmanız gerekmez; ödemeniz hesabınıza işlenince dönem uzar. Dilerseniz kartla ödemeye de geçebilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{billingUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aboneliği aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.</td></tr>`),
    text: `Abonelik döneminizin bitmesine {{daysLeft}} gün kaldı

{{tenantName}} için ödenmiş Motivera dönemi {{endDate}} tarihinde bitiyor.

Yeni dönemin ücretini havaleyle gönderdiyseniz bir şey yapmanız gerekmez; ödemeniz hesabınıza işlenince dönem uzar. Dilerseniz kartla ödemeye de geçebilirsiniz.

Aboneliği aç: {{billingUrl}}

Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.`,
  } satisfies EmailTemplate<"tenantName" | "daysLeft" | "endDate" | "billingUrl">,
  transfer_due: {
    name: "Havale ödemesi bekleniyor",
    description:
      "Havaleyle ödeyen firmanın sahibine, ödenmiş dönem bitip 7 günlük ek süre başlayınca bir kez gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      lockDate: { label: "Hesabın kilitleneceği gün", example: "4 Ocak 2027" },
      billingUrl: {
        label: "Abonelik sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/abonelik",
      },
    },
    subject: "{{tenantName}}: abonelik ödemeniz bekleniyor",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Abonelik ödemeniz bekleniyor</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} için ödenmiş Motivera dönemi bitti. Ekibiniz {{lockDate}} tarihine kadar çalışmaya devam edebilir.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Bu tarihe kadar ödeme işlenmezse hesap kilitlenir ve ekibiniz giriş yapamaz. Verileriniz silinmez.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{billingUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aboneliği aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.</td></tr>`),
    text: `Abonelik ödemeniz bekleniyor

{{tenantName}} için ödenmiş Motivera dönemi bitti. Ekibiniz {{lockDate}} tarihine kadar çalışmaya devam edebilir.

Bu tarihe kadar ödeme işlenmezse hesap kilitlenir ve ekibiniz giriş yapamaz. Verileriniz silinmez.

Aboneliği aç: {{billingUrl}}

Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.`,
  } satisfies EmailTemplate<"tenantName" | "lockDate" | "billingUrl">,
  transfer_received: {
    name: "Ödeme bildirimi alındı",
    description: "Havale ödemesini bildiren firma sahibine hemen gider.",
    placeholders: { tenantName: FIRM, code: CODE, amount: AMOUNT, billingUrl: PANEL_URL },
    subject: "{{tenantName}}: ödeme bildiriminizi aldık",
    ...mail(
      "Ödeme bildiriminizi aldık",
      [
        "{{tenantName}} için {{amount}} tutarında ödeme bildirimi aldık. Referans kodu: {{code}}",
        "Ödemeyi hesap hareketlerimizle eşleştirip sonucu e-postayla bildireceğiz.",
      ],
      ["Bildirimi görüntüle", "{{billingUrl}}"],
      OWNER_FOOT,
    ),
  } satisfies EmailTemplate<"tenantName" | "code" | "amount" | "billingUrl">,
  transfer_approved: {
    name: "Havale ödemesi onaylandı",
    description: "Motivera ekibi bildirilen ödemeyi onaylayınca firma sahibine gider.",
    placeholders: {
      tenantName: FIRM,
      code: CODE,
      untilDate: { label: "Aboneliğin geçerli olduğu son gün", example: "23 Ocak 2027" },
      billingUrl: PANEL_URL,
    },
    subject: "{{tenantName}}: ödemeniz onaylandı",
    ...mail(
      "Ödemeniz onaylandı",
      [
        "{{code}} kodlu ödemeniz onaylandı. {{tenantName}} aboneliği {{untilDate}} tarihine kadar geçerli.",
        "Faturanız belirttiğiniz e-posta adresine ayrıca iletilir.",
      ],
      ["Aboneliği aç", "{{billingUrl}}"],
      OWNER_FOOT,
    ),
  } satisfies EmailTemplate<"tenantName" | "code" | "untilDate" | "billingUrl">,
  refund_sent: {
    name: "Havale iadesi gönderildi",
    description: "Motivera ekibi bir iadeyi gönderildi olarak işaretleyince firma sahibine gider.",
    placeholders: {
      tenantName: FIRM,
      amount: { label: "İade edilen tutar", example: "1.192,00 TL" },
      sentDate: { label: "Gönderildiği gün", example: "28 Aralık 2026" },
      billingUrl: PANEL_URL,
    },
    subject: "{{tenantName}}: iadeniz gönderildi",
    ...mail(
      "İadeniz gönderildi",
      [
        "{{tenantName}} için {{amount}} tutarındaki iade {{sentDate}} tarihinde banka havalesiyle gönderildi.",
        "Tutarın hesabınıza yansıma süresi bankanıza bağlıdır.",
      ],
      ["Aboneliği aç", "{{billingUrl}}"],
      OWNER_FOOT,
    ),
  } satisfies EmailTemplate<"tenantName" | "amount" | "sentDate" | "billingUrl">,
  transfer_rejected: {
    name: "Havale ödemesi reddedildi",
    description: "Motivera ekibi bildirilen ödemeyi reddedince firma sahibine gerekçesiyle gider.",
    placeholders: {
      tenantName: FIRM,
      code: CODE,
      reason: { label: "Ret gerekçesi", example: "Ödeme hesabımıza ulaşmadı" },
      billingUrl: PANEL_URL,
    },
    subject: "{{tenantName}}: ödeme bildiriminiz onaylanmadı",
    ...mail(
      "Ödeme bildiriminiz onaylanmadı",
      [
        "{{tenantName}} için {{code}} kodlu ödeme bildirimi onaylanmadı.",
        "Gerekçe: {{reason}}",
        "Bilgileri kontrol edip abonelik sayfasından yeniden bildirebilirsiniz.",
      ],
      ["Yeniden bildir", "{{billingUrl}}"],
      OWNER_FOOT,
    ),
  } satisfies EmailTemplate<"tenantName" | "code" | "reason" | "billingUrl">,
  transfer_invoice: {
    name: "Fatura gönderimi",
    description: "Onaylanan havale ödemesinin faturası, fatura e-posta adresine PDF ekiyle gider.",
    placeholders: {
      tenantName: FIRM,
      invoiceNo: { label: "Fatura numarası", example: "MTV2026000000123" },
      billingUrl: PANEL_URL,
    },
    subject: "Motivera faturanız: {{invoiceNo}}",
    ...mail(
      "Faturanız ektedir",
      [
        "{{tenantName}} için düzenlenen {{invoiceNo}} numaralı faturayı bu e-postanın ekinde bulabilirsiniz.",
      ],
      ["Abonelik sayfası", "{{billingUrl}}"],
      "Bu e-postayı firmanın fatura adresi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.",
    ),
  } satisfies EmailTemplate<"tenantName" | "invoiceNo" | "billingUrl">,
  transfer_new_hq: {
    name: "Yeni ödeme bildirimi (ekip)",
    description:
      "Bir firma havale bildirince firma aboneliğini yönetme yetkisi olan HQ ekibine gider.",
    placeholders: { tenantName: FIRM, code: CODE, amount: AMOUNT, hqUrl: HQ_URL },
    subject: "Yeni ödeme bildirimi: {{tenantName}}, {{amount}}",
    ...mail(
      "Yeni ödeme bildirimi",
      ["{{tenantName}} {{amount}} tutarında ödeme bildirdi. Referans kodu: {{code}}"],
      ["Bildirimi incele", "{{hqUrl}}"],
      "Bu e-postayı Motivera ekibinde ödemeleri yönettiğiniz için aldınız.",
    ),
  } satisfies EmailTemplate<"tenantName" | "code" | "amount" | "hqUrl">,
  bank_account_pending: {
    name: "IBAN onay bekliyor (ekip)",
    description: "Yeni ya da değişen bir IBAN onay bekleyince IBAN onaylayabilen HQ ekibine gider.",
    placeholders: {
      bankName: { label: "Banka", example: "Test Bankası" },
      ibanEnd: { label: "IBAN'ın son dört hanesi", example: "1326" },
      changedBy: { label: "İsteyen", example: "Ece Yılmaz" },
      hqUrl: HQ_URL,
    },
    subject: "IBAN onayınızı bekliyor: {{bankName}}",
    ...mail(
      "IBAN onayınızı bekliyor",
      [
        "{{changedBy}}, {{bankName}} için bir IBAN ekledi ya da değiştirdi. Son dört hane: {{ibanEnd}}",
        "Onaylanana kadar firmalar bu IBAN'ı görmez. Bu isteği beklemiyorsanız onaylamayın, geri alın.",
      ],
      ["İsteği aç", "{{hqUrl}}"],
      "Bu e-postayı Motivera ekibinde IBAN onaylayabildiğiniz için aldınız.",
    ),
  } satisfies EmailTemplate<"bankName" | "ibanEnd" | "changedBy" | "hqUrl">,
  bank_account_changed: {
    name: "Banka hesabı değişti (ekip)",
    description:
      "Havale alınan bir IBAN eklenince ya da değişince banka hesabı yetkisi olan HQ ekibine gider.",
    placeholders: {
      bankName: { label: "Banka", example: "Test Bankası" },
      ibanEnd: { label: "IBAN'ın son dört hanesi", example: "1326" },
      changedBy: { label: "Değiştiren", example: "Ece Yılmaz" },
      hqUrl: HQ_URL,
    },
    subject: "Havale hesabı değişti: {{bankName}}",
    ...mail(
      "Havale alınan hesap değişti",
      [
        "{{changedBy}}, {{bankName}} hesabının IBAN bilgisini ekledi ya da değiştirdi. Son dört hane: {{ibanEnd}}",
        "Bu değişikliği beklemiyorsanız hesabı hemen kapatın ve ekibe haber verin.",
      ],
      ["Hesapları aç", "{{hqUrl}}"],
      "Bu e-postayı Motivera ekibinde banka hesaplarını yönettiğiniz için aldınız.",
    ),
  } satisfies EmailTemplate<"bankName" | "ibanEnd" | "changedBy" | "hqUrl">,
  locked_reminder: {
    name: "Kilitli hesap hatırlatması",
    description:
      "Kilitli firmanın sahibine kilidin 1., 15., 25. ve 29. gününde gider; 30. günden sonra veriler anonimleştirme sırasına alınır.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      queueDate: {
        label: "Verilerin anonimleştirme sırasına alınacağı gün",
        example: "13 Ocak 2027",
      },
      billingUrl: {
        label: "Abonelik sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/abonelik",
      },
    },
    subject: "{{tenantName}}: Motivera hesabınız kilitli",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Motivera hesabınız kilitli</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} hesabı kilitli; ekibiniz panele ve mobil uygulamaya giriş yapamıyor. Firma sahibi olarak giriş yapıp aboneliği başlatabilir veya verilerinizi dışa aktarabilirsiniz.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Hesap {{queueDate}} tarihine kadar açılmazsa verileriniz anonimleştirme sırasına alınır.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{billingUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aboneliği başlat</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.</td></tr>`),
    text: `Motivera hesabınız kilitli

{{tenantName}} hesabı kilitli; ekibiniz panele ve mobil uygulamaya giriş yapamıyor. Firma sahibi olarak giriş yapıp aboneliği başlatabilir veya verilerinizi dışa aktarabilirsiniz.

Hesap {{queueDate}} tarihine kadar açılmazsa verileriniz anonimleştirme sırasına alınır.

Aboneliği başlatın: {{billingUrl}}

Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.`,
  } satisfies EmailTemplate<"tenantName" | "queueDate" | "billingUrl">,
  approval_requested: {
    name: "Onay bekliyor",
    description: "Bir talep onaylayıcının kararını beklerken, onaylayıcıya gider (flow motoru).",
    placeholders: {
      recipientName: { label: "Alıcının adı", example: "Selin" },
      flowName: { label: "Talep türü", example: "Avans talebi" },
      subjectName: { label: "İlgili çalışan", example: "Burak Yıldız" },
      actionUrl: {
        label: "Açılacak sayfa (onay sayfası)",
        example: "https://panel.motivera.app/kaya-tekstil/onaylar",
      },
    },
    subject: "Onayınız bekleniyor: {{flowName}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Onayınız bekleniyor</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" kararınızı bekliyor.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aç</a>
        </td></tr>`),
    text: `Onayınız bekleniyor

Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" kararınızı bekliyor.

Aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"recipientName" | "flowName" | "subjectName" | "actionUrl">,
  approval_reminder: {
    name: "Onay hatırlatması",
    description: "Onay süresi dolmak üzereyken onaylayıcıya gider (flow motoru).",
    placeholders: {
      recipientName: { label: "Alıcının adı", example: "Selin" },
      flowName: { label: "Talep türü", example: "Avans talebi" },
      subjectName: { label: "İlgili çalışan", example: "Burak Yıldız" },
      actionUrl: {
        label: "Açılacak sayfa (onay sayfası)",
        example: "https://panel.motivera.app/kaya-tekstil/onaylar",
      },
    },
    subject: "Hatırlatma: {{flowName}} kararınızı bekliyor",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Karar süresi doluyor</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" yanıt süresi doluyor.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Aç</a>
        </td></tr>`),
    text: `Karar süresi doluyor

Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" yanıt süresi doluyor.

Aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"recipientName" | "flowName" | "subjectName" | "actionUrl">,
  flow_failed: {
    name: "Akış durdu",
    description: "Bir akış kalıcı hatayla durduğunda firma sahibine gider (flow motoru).",
    placeholders: {
      recipientName: { label: "Alıcının adı", example: "Selin" },
      flowName: { label: "Talep türü", example: "Avans talebi" },
      actionUrl: {
        label: "Panelde açılacak sayfa",
        example: "https://panel.motivera.app/kaya-tekstil/onaylar",
      },
    },
    subject: "Akış durdu: {{flowName}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Bir akış durdu</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{recipientName}}, "{{flowName}}" akışının bir çalışması hata nedeniyle durdu. Kontrol etmeniz gerekiyor.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Paneli aç</a>
        </td></tr>`),
    text: `Bir akış durdu

Merhaba {{recipientName}}, "{{flowName}}" akışının bir çalışması hata nedeniyle durdu. Kontrol etmeniz gerekiyor.

Paneli aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"recipientName" | "flowName" | "actionUrl">,
  report_ready: {
    name: "Zamanlanmış rapor",
    description:
      "Kayıtlı raporuna hatırlatma koyan kişiye, seçtiği gün gider. Dosya içermez, panel bağlantısı taşır.",
    placeholders: {
      recipientName: { label: "Alıcının adı", example: "Selin" },
      reportName: { label: "Raporun adı", example: "Aylık masraflar" },
      actionUrl: {
        label: "Raporu açan sayfa",
        example: "https://panel.motivera.app/kaya-tekstil/raporlar",
      },
    },
    subject: "Raporunuz hazır: {{reportName}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Raporunuz hazır</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{recipientName}}, "{{reportName}}" raporunuzu güncel verilerle panelde açabilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Raporu aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu hatırlatmayı Raporlar sayfasındaki "Kayıtlı raporlarım" bölümünden kapatabilirsiniz.</td></tr>`),
    text: `Raporunuz hazır

Merhaba {{recipientName}}, "{{reportName}}" raporunuzu güncel verilerle panelde açabilirsiniz.

Raporu aç: {{actionUrl}}

Bu hatırlatmayı Raporlar sayfasındaki "Kayıtlı raporlarım" bölümünden kapatabilirsiniz.`,
  } satisfies EmailTemplate<"recipientName" | "reportName" | "actionUrl">,
  chat_unread: {
    name: "Okunmamış sohbet mesajı",
    description:
      "Sohbette mesajı bir saattir okumayan panel kullanıcısına gider, günde en çok bir kez. Mesajın metni ve gönderen yazılmaz.",
    placeholders: {
      recipientName: { label: "Alıcının adı", example: "Selin" },
      actionUrl: {
        label: "Sohbeti açan sayfa",
        example: "https://panel.motivera.app/kaya-tekstil",
      },
    },
    subject: "Okunmamış mesajınız var",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Okunmamış mesajınız var</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba {{recipientName}}, ekip sohbetinde okumadığınız mesajlar var.</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Paneli aç</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu hatırlatmayı Raporlar sayfasındaki "Kayıtlı raporlarım" bölümünden kapatabilirsiniz.</td></tr>`),
    text: `Merhaba {{recipientName}}, ekip sohbetinde okumadığınız mesajlar var.

Paneli aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"recipientName" | "actionUrl">,
  support_assigned: {
    name: "Destek kaydı atandı",
    description:
      "Yeni ya da devredilen destek kaydı bir HQ çalışanına atanınca ona gider. Konu ve mesaj metni içermez.",
    placeholders: {
      ticketNumber: { label: "Kayıt numarası", example: "1042" },
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      actionUrl: { label: "Kaydı açan HQ sayfası", example: "https://hq.motivera.app/destek/1f0c" },
    },
    subject: "Destek kaydı size atandı: #{{ticketNumber}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Bir destek kaydı size atandı</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba, {{tenantName}} firmasının #{{ticketNumber}} numaralı destek kaydı sizi bekliyor.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Kaydı aç</a>
        </td></tr>`),
    text: `Bir destek kaydı size atandı

Merhaba, {{tenantName}} firmasının #{{ticketNumber}} numaralı destek kaydı sizi bekliyor.

Kaydı aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"ticketNumber" | "tenantName" | "actionUrl">,
  support_message: {
    name: "Destek kaydına firma yazdı",
    description:
      "Firma, atanmış bir destek kaydına yazdığında ve mesaj beş dakika okunmadığında sorumlu kişiye gider. Mesaj metni içermez.",
    placeholders: {
      ticketNumber: { label: "Kayıt numarası", example: "1042" },
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      actionUrl: { label: "Kaydı açan HQ sayfası", example: "https://hq.motivera.app/destek/1f0c" },
    },
    subject: "Yeni mesaj: destek kaydı #{{ticketNumber}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Firma yanıt yazdı</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba, {{tenantName}} firması #{{ticketNumber}} numaralı destek kaydına yazdı.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Mesajı oku</a>
        </td></tr>`),
    text: `Firma yanıt yazdı

Merhaba, {{tenantName}} firması #{{ticketNumber}} numaralı destek kaydına yazdı.

Mesajı oku: {{actionUrl}}`,
  } satisfies EmailTemplate<"ticketNumber" | "tenantName" | "actionUrl">,
  support_reply: {
    name: "Destek yanıtı",
    description:
      "Motivera destek ekibi yanıt yazdığında ve mesaj beş dakika okunmadığında kaydı açan kişiye gider. Mesaj metni içermez.",
    placeholders: {
      ticketNumber: { label: "Kayıt numarası", example: "1042" },
      actionUrl: {
        label: "Kaydı açan panel sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/destek/1f0c",
      },
    },
    subject: "Destek kaydınıza yanıt geldi: #{{ticketNumber}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Destek kaydınıza yanıt geldi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba, Motivera destek ekibi #{{ticketNumber}} numaralı kaydınıza yanıt yazdı.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Yanıtı oku</a>
        </td></tr>`),
    text: `Destek kaydınıza yanıt geldi

Merhaba, Motivera destek ekibi #{{ticketNumber}} numaralı kaydınıza yanıt yazdı.

Yanıtı oku: {{actionUrl}}`,
  } satisfies EmailTemplate<"ticketNumber" | "actionUrl">,
  account_deleted: {
    name: "Hesap silindi",
    description:
      "Kişinin istediği hesap silme işlemi tamamlanınca, silinmeden önceki e-posta adresine gider.",
    placeholders: {
      privacyUrl: {
        label: "KVKK aydınlatma metni",
        example: "https://motivera.app/kvkk-aydinlatma",
      },
    },
    subject: "Motivera hesabınız silindi",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Hesabınız silindi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Talebiniz üzerine Motivera giriş hesabınızı, kayıtlı telefonlarınızı, bildirimlerinizi ve profil fotoğrafınızı sildik. Bu hesapla artık giriş yapılamaz.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Personel kartınız ve talepleriniz çalıştığınız firmada, firmanın saklama süresi boyunca kalır. Bu kayıtlarla ilgili sorularınızı firmanızın İK birimine iletebilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Kişisel verileriniz hakkında bilgi: <a href="{{privacyUrl}}" style="color:#6956E5">{{privacyUrl}}</a></td></tr>`),
    text: `Hesabınız silindi

Talebiniz üzerine Motivera giriş hesabınızı, kayıtlı telefonlarınızı, bildirimlerinizi ve profil fotoğrafınızı sildik. Bu hesapla artık giriş yapılamaz.

Personel kartınız ve talepleriniz çalıştığınız firmada, firmanın saklama süresi boyunca kalır. Bu kayıtlarla ilgili sorularınızı firmanızın İK birimine iletebilirsiniz.

Kişisel verileriniz hakkında bilgi: {{privacyUrl}}`,
  } satisfies EmailTemplate<"privacyUrl">,
  owner_offer: {
    name: "Firma sahipliği teklifi",
    description: "Firma sahibi, sahipliği devretmek istediği kişiyi seçince o kişiye gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      actionUrl: {
        label: "Paneldeki Firma profili sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/firma",
      },
    },
    subject: "{{tenantName}} firmasının sahipliği size devredilmek isteniyor",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Firma sahipliği size devredilmek isteniyor</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} firmasının sahibi, sahipliği size devretmek istiyor. Kabul ederseniz panelin bütün yetkileri, abonelik ve veri kopyası sizin sorumluluğunuza geçer.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Panele girip 7 gün içinde kabul edebilir ya da reddedebilirsiniz. Yanıt vermezseniz istek kendiliğinden düşer.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Teklifi incele</a>
        </td></tr>`),
    text: `Firma sahipliği size devredilmek isteniyor

{{tenantName}} firmasının sahibi, sahipliği size devretmek istiyor. Kabul ederseniz panelin bütün yetkileri, abonelik ve veri kopyası sizin sorumluluğunuza geçer.

Panele girip 7 gün içinde kabul edebilir ya da reddedebilirsiniz. Yanıt vermezseniz istek kendiliğinden düşer.

Teklifi incele: {{actionUrl}}`,
  } satisfies EmailTemplate<"tenantName" | "actionUrl">,
  owner_changed: {
    name: "Firma sahibi değişti",
    description: "Sahiplik devri tamamlanınca eski ve yeni firma sahibine gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      actionUrl: {
        label: "Paneldeki Firma profili sayfası",
        example: "https://panel.motivera.app/kaya-tekstil/firma",
      },
    },
    subject: "{{tenantName}} firmasının sahibi değişti",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Firma sahibi değişti</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">{{tenantName}} firmasının sahipliği devredildi. Bu e-posta eski ve yeni sahibe gönderilir.</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Bu değişiklikten haberiniz yoksa hello@motivera.app adresine yazın.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Paneli aç</a>
        </td></tr>`),
    text: `Firma sahibi değişti

{{tenantName}} firmasının sahipliği devredildi. Bu e-posta eski ve yeni sahibe gönderilir.

Bu değişiklikten haberiniz yoksa hello@motivera.app adresine yazın.

Paneli aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"tenantName" | "actionUrl">,
  tenant_assigned: {
    name: "Firma sorumluluğu verildi",
    description: "Bir firma otomatik olarak ya da elle bir HQ çalışanına verilince ona gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      actionUrl: {
        label: "Firmanın HQ sayfası",
        example: "https://hq.motivera.app/firmalar/1f0c?bolum=takip",
      },
    },
    subject: "{{tenantName}} firmasının sorumlusu sizsiniz",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">Yeni bir firma size verildi</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba, {{tenantName}} firmasının HQ sorumlusu artık sizsiniz. Firmanın sayfasında not ve takip görevi ekleyebilirsiniz.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Firmayı aç</a>
        </td></tr>`),
    text: `Yeni bir firma size verildi

Merhaba, {{tenantName}} firmasının HQ sorumlusu artık sizsiniz. Firmanın sayfasında not ve takip görevi ekleyebilirsiniz.

Firmayı aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"tenantName" | "actionUrl">,
  automation_alert: {
    name: "Otomasyon kuralı bildirimi",
    description: "HQ'daki bir otomasyon kuralı çalışınca kuralda seçilen ekip üyelerine gider.",
    placeholders: {
      tenantName: { label: "Firma adı", example: "Kaya Tekstil" },
      reason: { label: "Ne oldu", example: "Denemenin bitmesine 5 günden az kaldı" },
      ruleName: { label: "Kuralın adı", example: "Denemesi biten firmayı ara" },
      actionUrl: {
        label: "Firmanın HQ sayfası",
        example: "https://hq.motivera.app/firmalar/1f0c?bolum=takip",
      },
    },
    subject: "{{tenantName}}: {{reason}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:22px;line-height:1.25;font-weight:600">{{tenantName}}</td></tr>
        <tr><td style="padding:16px 32px 0;font-size:16px;line-height:1.5;color:#5B6178">Merhaba, {{reason}}. Bu e-posta "{{ruleName}}" otomasyon kuralı çalıştığı için gönderildi.</td></tr>
        <tr><td style="padding:24px 32px 32px">
          <a href="{{actionUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Firmayı aç</a>
        </td></tr>`),
    text: `{{tenantName}}

Merhaba, {{reason}}. Bu e-posta "{{ruleName}}" otomasyon kuralı çalıştığı için gönderildi.

Firmayı aç: {{actionUrl}}`,
  } satisfies EmailTemplate<"tenantName" | "reason" | "ruleName" | "actionUrl">,
  firm_message: {
    name: "Firmaya HQ e-postası",
    description:
      "HQ ekibinin yazdığı, kurulum hatırlatması ya da otomasyon kuralı olarak firma sahibine giden e-posta.",
    placeholders: {
      subject: { label: "Konu", example: "Kurulumunuzu birlikte tamamlayalım" },
      body: { label: "Metin", example: "Merhaba Selin, kurulumunuzda birkaç adım kaldı." },
      panelUrl: { label: "Firmanın paneli", example: "https://panel.motivera.app/ege-gida/" },
    },
    subject: "{{subject}}",
    html: layout(`        <tr><td style="padding:8px 32px 0;font-size:16px;line-height:1.6;color:#06123C">{{body}}</td></tr>
        <tr><td style="padding:24px 32px 0">
          <a href="{{panelUrl}}" style="display:inline-block;background:#6956E5;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:16px;padding:12px 20px;border-radius:6px">Panele git</a>
        </td></tr>
        <tr><td style="padding:24px 32px 32px;font-size:13px;line-height:1.5;color:#5B6178">Bu adrese gelen yanıtlar okunmaz. Bize panelinizdeki Destek sayfasından yazabilirsiniz.</td></tr>`),
    text: `{{body}}

Panele git: {{panelUrl}}

Bu adrese gelen yanıtlar okunmaz. Bize panelinizdeki Destek sayfasından yazabilirsiniz.`,
  } satisfies EmailTemplate<"subject" | "body" | "panelUrl">,
} as const;

export type EmailTemplateKey = keyof typeof EMAIL_TEMPLATES;
export type EmailVars<K extends EmailTemplateKey> = Record<
  keyof (typeof EMAIL_TEMPLATES)[K]["placeholders"],
  string
>;
export type EmailContent = Pick<EmailTemplate, "subject" | "html" | "text">;

/** How HQ lists them. */
export const EMAIL_GROUPS: { title: string; keys: EmailTemplateKey[] }[] = [
  {
    title: "Hesap ve giriş",
    keys: [
      "auth_confirmation",
      "auth_recovery",
      "auth_password_changed",
      "auth_email_change",
      "login_locked",
      "account_created",
      "member_added",
      "account_deleted",
    ],
  },
  {
    title: "Firma ve abonelik",
    keys: [
      "tenant_invite",
      "trial_reminder",
      "transfer_reminder",
      "transfer_due",
      "transfer_received",
      "transfer_approved",
      "transfer_rejected",
      "transfer_invoice",
      "refund_sent",
      "transfer_new_hq",
      "bank_account_pending",
      "bank_account_changed",
      "locked_reminder",
      "owner_offer",
      "owner_changed",
      "firm_message",
    ],
  },
  {
    title: "Talepler ve raporlar",
    keys: ["approval_requested", "approval_reminder", "flow_failed", "report_ready", "chat_unread"],
  },
  { title: "Destek", keys: ["support_reply", "support_assigned", "support_message"] },
  {
    title: "HQ ekibi",
    keys: [
      "auth_invite",
      "hq_staff_added",
      "tenant_assigned",
      "automation_alert",
      "security_alert",
    ],
  },
];

/** Sent by Supabase Auth, so a change here counts only while the Send Email hook is on. */
export const isAuthEmail = (key: EmailTemplateKey) => key.startsWith("auth_");

export const EMAIL_MAX = { subject: 200, html: 100_000, text: 20_000 } as const;
const PARTS = { subject: "Konu", html: "E-posta", text: "Düz metin" } as const;

/** A mail without its link, code or written text is useless, so these may not be removed. */
const isRequired = (name: string, part: keyof EmailContent) =>
  part === "subject" ? name === "subject" : /Url$|^code$|^body$/.test(name);

/** What keeps a text from being saved or sent, in the words of the HQ editor; the BFF falls back to the default. */
export function emailProblems(key: EmailTemplateKey, content: EmailContent): string[] {
  const t: EmailTemplate = EMAIL_TEMPLATES[key];
  const out: string[] = [];
  for (const part of ["subject", "html", "text"] as const) {
    const src = content[part];
    const where = PARTS[part];
    if (!src.trim()) {
      out.push(`${where} boş olamaz.`);
      continue;
    }
    if (src.length > EMAIL_MAX[part])
      out.push(`${where} en fazla ${EMAIL_MAX[part].toLocaleString("tr-TR")} karakter olabilir.`);
    if (part === "subject" && /[\r\n]/.test(src)) out.push("Konu tek satır olmalı.");
    const used = new Set<string>();
    const rest = src.replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (field, name: string) => {
      if (Object.hasOwn(t.placeholders, name)) used.add(name);
      else out.push(`${where}: ${field} bu e-postada bilinen bir alan değil.`);
      return "";
    });
    if (/\{\{|\}\}/.test(rest)) out.push(`${where}: süslü parantezlerden biri eksik ya da fazla.`);
    for (const [name, p] of Object.entries(t.placeholders))
      if (isRequired(name, part) && !used.has(name))
        out.push(`${where}: "${p.label}" alanı bulunmalı ({{${name}}}).`);
  }
  return [...new Set(out)];
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\n/g, "<br>");

/** Fills what it knows and leaves the rest as written, so the editor can preview a half-finished text. */
export function fillEmail(content: EmailContent, vars: Record<string, string>): EmailContent {
  const fill = (src: string, esc: (s: string) => string) =>
    src.replace(/\{\{\s*(\w+)\s*\}\}/g, (field, name: string) =>
      Object.hasOwn(vars, name) ? esc(vars[name]!) : field,
    );
  return {
    subject: fill(content.subject, (s) => s),
    html: fill(content.html, escapeHtml),
    text: fill(content.text, (s) => s),
  };
}

/** The values the preview and the test mail use. */
export const emailExamples = (key: EmailTemplateKey): Record<string, string> =>
  Object.fromEntries(
    Object.entries((EMAIL_TEMPLATES[key] as EmailTemplate).placeholders).map(([name, p]) => [
      name,
      p.example,
    ]),
  );

/**
 * Replaces {{name}} with the value; HTML-escaped in the html part, where line breaks are kept. Uses the default text
 * without `content`. Throws on a text that emailProblems refuses or a missing value.
 */
export function renderEmail<K extends EmailTemplateKey>(
  key: K,
  vars: EmailVars<K>,
  content: EmailContent = EMAIL_TEMPLATES[key],
): EmailContent {
  if (emailProblems(key, content).length) throw new Error(`email ${key}: invalid text`);
  for (const name of Object.keys(EMAIL_TEMPLATES[key].placeholders))
    if ((vars as Record<string, string | undefined>)[name] === undefined)
      throw new Error(`email ${key}: missing value ${name}`);
  return fillEmail(content, vars);
}
