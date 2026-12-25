// Ready designs for the mails HQ writes to firm owners. A design is a complete HTML page with slots: the text is
// written once and also goes out as the plain-text part. E-mail programs know no CSS variables, so the brand colours
// (brand/) stand here as values. The logo is a PNG on the site: Gmail and Outlook do not show SVG.

const LOGO = "https://motivera.app/eposta/motivera-logo";
const logo = (kind: "acik" | "koyu") =>
  `<img src="${LOGO}-${kind}.png" width="120" height="26" alt="Motivera" style="display:block;border:0;font-size:18px;font-weight:600;color:${kind === "acik" ? "#FFFFFF" : "#06123C"}">`;
const button = (label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#6956E5;border-radius:6px">
              <a href="{{panel}}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none">${label}</a>
            </td></tr></table>`;
const FOOTER = `Bu e-posta {{firma}} hesabının sahibine gönderildi. Bu adrese gelen yanıtlar okunmaz; bize panelinizdeki Destek sayfasından yazabilirsiniz.`;

const page = (background: string, rows: string) => `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <meta name="color-scheme" content="light">
  <title>{{konu}}</title>
  <style>
    @media (max-width: 600px) {
      .bosluk { padding-left: 24px !important; padding-right: 24px !important; }
      .baslik { font-size: 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${background};font-family:'IBM Plex Sans',Arial,sans-serif;color:#06123C">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:8px;overflow:hidden">
${rows}
      </table>
    </td></tr>
  </table>
</body>
</html>
`;

const step = (n: number, title: string, text: string) => `            <tr>
              <td width="48" valign="top" style="padding:16px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="32" height="32" align="center" style="background:#ECE9FC;border-radius:16px;font-size:15px;font-weight:600;color:#3C2B87">${n}</td></tr></table></td>
              <td style="padding:16px 0;border-bottom:1px solid #E7E6F0;font-size:15px;line-height:1.5;color:#5B6178"><strong style="font-size:16px;color:#06123C">${title}</strong><br>${text}</td>
            </tr>`;

export interface FirmMailDesign {
  key: string;
  name: string;
  /** When to pick it. */
  hint: string;
  html: string;
}

export const FIRM_MAIL_DESIGNS: FirmMailDesign[] = [
  {
    key: "kapak",
    name: "Kapaklı",
    hint: "Önemli haberler ve hatırlatmalar",
    html: page(
      "#F4F4F7",
      `        <tr><td class="bosluk" style="background:#06123C;padding:36px 44px 40px">
          ${logo("acik")}
          <h1 class="baslik" style="margin:44px 0 0;font-size:30px;line-height:1.2;font-weight:600;letter-spacing:-0.02em;color:#FFFFFF">{{konu}}</h1>
        </td></tr>
        <tr><td style="height:4px;background:#6956E5;font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td class="bosluk" style="padding:36px 44px 0;font-size:16px;line-height:1.65">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:28px 44px 40px">
            ${button("Panele git")}
        </td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;background:#FAFAFC;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">${FOOTER}</td></tr>`,
    ),
  },
  {
    key: "adimlar",
    name: "Adım adım",
    hint: "Karşılama ve kurulum",
    html: page(
      "#F4F4F7",
      `        <tr><td class="bosluk" style="padding:36px 44px 0">
          ${logo("koyu")}
          <h1 class="baslik" style="margin:32px 0 0;font-size:28px;line-height:1.25;font-weight:600;letter-spacing:-0.02em">{{konu}}</h1>
        </td></tr>
        <tr><td class="bosluk" style="padding:16px 44px 0;font-size:16px;line-height:1.65">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 0">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E7E6F0">
${step(1, "Firma bilgileriniz", "Unvan, vergi bilgisi ve logonuz.")}
${step(2, "Organizasyonunuz", "Bölümler, ekipler ve yöneticiler.")}
${step(3, "Personeliniz", "Listenizi Excel ile tek seferde aktarın.")}
          </table>
        </td></tr>
        <tr><td class="bosluk" style="padding:28px 44px 40px">
            ${button("Kuruluma devam et")}
        </td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;background:#FAFAFC;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">${FOOTER}</td></tr>`,
    ),
  },
  {
    key: "mektup",
    name: "Mektup",
    hint: "Kişisel ve sade yazışma",
    html: page(
      "#FFFFFF",
      `        <tr><td class="bosluk" style="padding:24px 44px 24px;border-bottom:1px solid #E7E6F0">
          ${logo("koyu")}
        </td></tr>
        <tr><td class="bosluk" style="padding:32px 44px 0;font-size:17px;line-height:1.7">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:24px 44px 36px;font-size:16px"><a href="{{panel}}" style="color:#5846C0;font-weight:600">Panelinizi açın</a></td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">${FOOTER}</td></tr>`,
    ),
  },
  {
    key: "not",
    name: "Bilgi notu",
    hint: "Kısa duyuru ve değişiklikler",
    html: page(
      "#F4F4F7",
      `        <tr><td class="bosluk" style="padding:36px 44px 0">
          ${logo("koyu")}
          <h1 class="baslik" style="margin:32px 0 0;font-size:26px;line-height:1.25;font-weight:600;letter-spacing:-0.02em">{{konu}}</h1>
        </td></tr>
        <tr><td class="bosluk" style="padding:24px 44px 0">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="background:#F6F5FD;border-left:4px solid #6956E5;padding:20px 24px;font-size:16px;line-height:1.65">{{metin}}</td>
          </tr></table>
        </td></tr>
        <tr><td class="bosluk" style="padding:28px 44px 40px">
            ${button("Panelde aç")}
        </td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;background:#FAFAFC;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">${FOOTER}</td></tr>`,
    ),
  },
];
