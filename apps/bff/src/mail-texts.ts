import { EMAIL_TEMPLATES, type EmailContent, type EmailTemplateKey } from "@motivera/shared";

/**
 * System e-mail in the reader's language: the built-in Turkish page with each sentence swapped.
 * A text HQ edited is Turkish, so other languages keep the built-in wording.
 */
const LANGS = ["en", "de", "fr", "es"] as const;

/** Mail to the Motivera team, which works in Turkish. */
export const TURKISH_ONLY: ReadonlySet<EmailTemplateKey> = new Set([
  "auth_invite",
  "security_alert",
  "hq_staff_added",
  "support_assigned",
  "support_message",
  "tenant_assigned",
  "automation_alert",
  // What HQ writes to a firm is Turkish.
  "firm_message",
  "transfer_new_hq",
  "bank_account_changed",
  "bank_account_pending",
]);

/** [en, de, fr, es] */
export const MAIL_TEXTS: Record<string, [string, string, string, string]> = {
  "Motivera hesabınızı doğrulayın": [
    "Verify your Motivera account",
    "Bestätigen Sie Ihr Motivera-Konto",
    "Confirmez votre compte Motivera",
    "Verifique su cuenta de Motivera",
  ],
  "E-posta adresinizi doğrulayın": [
    "Verify your e-mail address",
    "Bestätigen Sie Ihre E-Mail-Adresse",
    "Confirmez votre adresse e-mail",
    "Verifique su dirección de correo",
  ],
  "Motivera hesabınızı açmak için e-posta adresinizi doğrulayın. Doğruladıktan sonra firmanızın paneline giriş yapabilirsiniz.":
    [
      "Verify your e-mail address to open your Motivera account. Once verified, you can sign in to your company's panel.",
      "Bestätigen Sie Ihre E-Mail-Adresse, um Ihr Motivera-Konto zu eröffnen. Danach können Sie sich im Portal Ihrer Firma anmelden.",
      "Confirmez votre adresse e-mail pour ouvrir votre compte Motivera. Vous pourrez ensuite vous connecter à l'espace de votre entreprise.",
      "Verifique su correo para abrir su cuenta de Motivera. Después podrá iniciar sesión en el panel de su empresa.",
    ],
  "E-postamı doğrula": [
    "Verify my e-mail",
    "E-Mail bestätigen",
    "Confirmer mon e-mail",
    "Verificar mi correo",
  ],
  "Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir.":
    [
      "If you did not ask for this, you can ignore this e-mail. The link works once and is valid for 1 hour.",
      "Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren. Der Link ist einmalig und 1 Stunde gültig.",
      "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail. Le lien est à usage unique et valable 1 heure.",
      "Si no lo ha solicitado, puede ignorar este correo. El enlace sirve una sola vez y caduca en 1 hora.",
    ],
  "E-postamı doğrula: {{actionUrl}}": [
    "Verify my e-mail: {{actionUrl}}",
    "E-Mail bestätigen: {{actionUrl}}",
    "Confirmer mon e-mail : {{actionUrl}}",
    "Verificar mi correo: {{actionUrl}}",
  ],
  "Daveti kabul et": [
    "Accept the invitation",
    "Einladung annehmen",
    "Accepter l'invitation",
    "Aceptar la invitación",
  ],
  "Motivera şifre sıfırlama": [
    "Motivera password reset",
    "Motivera-Passwort zurücksetzen",
    "Réinitialisation du mot de passe Motivera",
    "Restablecer la contraseña de Motivera",
  ],
  "Şifrenizi sıfırlayın": [
    "Reset your password",
    "Setzen Sie Ihr Passwort zurück",
    "Réinitialisez votre mot de passe",
    "Restablezca su contraseña",
  ],
  "Motivera hesabınız için şifre sıfırlama isteği aldık. Yeni şifrenizi belirlemek için aşağıdaki bağlantıyı kullanın.":
    [
      "We received a request to reset the password of your Motivera account. Use the link below to set a new password.",
      "Für Ihr Motivera-Konto wurde das Zurücksetzen des Passworts angefordert. Legen Sie über den folgenden Link ein neues fest.",
      "Nous avons reçu une demande de réinitialisation du mot de passe de votre compte Motivera. Utilisez le lien ci-dessous pour en définir un nouveau.",
      "Hemos recibido una solicitud para restablecer la contraseña de su cuenta de Motivera. Use el enlace para definir una nueva.",
    ],
  "Yeni şifre belirle": [
    "Set a new password",
    "Neues Passwort festlegen",
    "Définir un nouveau mot de passe",
    "Definir nueva contraseña",
  ],
  "Yeni şifre belirle: {{actionUrl}}": [
    "Set a new password: {{actionUrl}}",
    "Neues Passwort festlegen: {{actionUrl}}",
    "Définir un nouveau mot de passe : {{actionUrl}}",
    "Definir nueva contraseña: {{actionUrl}}",
  ],
  "Yeni e-posta adresinizi doğrulayın": [
    "Verify your new e-mail address",
    "Bestätigen Sie Ihre neue E-Mail-Adresse",
    "Confirmez votre nouvelle adresse e-mail",
    "Verifique su nueva dirección de correo",
  ],
  "Motivera hesabınızın e-posta adresini {{newEmail}} olarak değiştirmek istediniz. Değişikliği tamamlamak için doğrulayın.":
    [
      "You asked to change the e-mail address of your Motivera account to {{newEmail}}. Verify it to complete the change.",
      "Sie möchten die E-Mail-Adresse Ihres Motivera-Kontos in {{newEmail}} ändern. Bestätigen Sie, um die Änderung abzuschließen.",
      "Vous avez demandé à remplacer l'adresse de votre compte Motivera par {{newEmail}}. Confirmez pour terminer.",
      "Ha pedido cambiar el correo de su cuenta de Motivera a {{newEmail}}. Verifíquelo para completar el cambio.",
    ],
  "Değişikliği onayla": [
    "Confirm the change",
    "Änderung bestätigen",
    "Confirmer la modification",
    "Confirmar el cambio",
  ],
  "Değişikliği onayla: {{actionUrl}}": [
    "Confirm the change: {{actionUrl}}",
    "Änderung bestätigen: {{actionUrl}}",
    "Confirmer la modification : {{actionUrl}}",
    "Confirmar el cambio: {{actionUrl}}",
  ],
  "Motivera şifreniz değiştirildi": [
    "Your Motivera password was changed",
    "Ihr Motivera-Passwort wurde geändert",
    "Votre mot de passe Motivera a été modifié",
    "Se cambió su contraseña de Motivera",
  ],
  "Şifreniz değiştirildi": [
    "Your password was changed",
    "Ihr Passwort wurde geändert",
    "Votre mot de passe a été modifié",
    "Se cambió su contraseña",
  ],
  "{{email}} hesabınızın şifresi az önce değiştirildi.": [
    "The password of your account {{email}} has just been changed.",
    "Das Passwort Ihres Kontos {{email}} wurde gerade geändert.",
    "Le mot de passe de votre compte {{email}} vient d'être modifié.",
    "Acaba de cambiarse la contraseña de su cuenta {{email}}.",
  ],
  "Bu değişikliği siz yapmadıysanız hemen şifre sıfırlama yapın ve destek@motivera.app adresine yazın.":
    [
      "If you did not make this change, reset your password now and write to destek@motivera.app.",
      "Falls Sie das nicht waren, setzen Sie Ihr Passwort sofort zurück und schreiben Sie an destek@motivera.app.",
      "Si vous n'êtes pas à l'origine de ce changement, réinitialisez votre mot de passe et écrivez à destek@motivera.app.",
      "Si no ha sido usted, restablezca su contraseña de inmediato y escriba a destek@motivera.app.",
    ],
  "Motivera hesabınızda hatalı giriş denemeleri": [
    "Failed sign-in attempts on your Motivera account",
    "Fehlgeschlagene Anmeldeversuche bei Ihrem Motivera-Konto",
    "Tentatives de connexion échouées sur votre compte Motivera",
    "Intentos fallidos de acceso en su cuenta de Motivera",
  ],
  "Girişiniz geçici olarak kilitlendi": [
    "Your sign-in is temporarily locked",
    "Ihre Anmeldung ist vorübergehend gesperrt",
    "Votre connexion est temporairement bloquée",
    "Su acceso está bloqueado temporalmente",
  ],
  "Hesabınıza art arda hatalı şifreyle giriş denendi. Güvenliğiniz için girişi {{lockedUntil}} saatine kadar durdurduk.":
    [
      "Several sign-in attempts were made on your account with a wrong password. For your safety we have paused sign-in until {{lockedUntil}}.",
      "Bei Ihrem Konto wurde mehrfach ein falsches Passwort eingegeben. Zu Ihrer Sicherheit ist die Anmeldung bis {{lockedUntil}} gesperrt.",
      "Plusieurs tentatives avec un mot de passe erroné ont eu lieu sur votre compte. Par sécurité, la connexion est suspendue jusqu'à {{lockedUntil}}.",
      "Se intentó acceder varias veces a su cuenta con una contraseña errónea. Por seguridad, el acceso queda pausado hasta {{lockedUntil}}.",
    ],
  "Denemeleri siz yapmadıysanız şifrenizi değiştirmenizi öneririz.": [
    "If you did not make these attempts, we recommend changing your password.",
    "Wenn diese Versuche nicht von Ihnen stammen, empfehlen wir, das Passwort zu ändern.",
    "Si ces tentatives ne viennent pas de vous, nous vous conseillons de changer de mot de passe.",
    "Si no ha sido usted, le recomendamos cambiar la contraseña.",
  ],
  "Şifremi sıfırla": [
    "Reset my password",
    "Passwort zurücksetzen",
    "Réinitialiser mon mot de passe",
    "Restablecer mi contraseña",
  ],
  "Bu e-posta bir güvenlik bildirimidir; yanıtlamanız gerekmez.": [
    "This is a security notice; you do not need to reply.",
    "Dies ist ein Sicherheitshinweis; Sie müssen nicht antworten.",
    "Ceci est une notification de sécurité ; aucune réponse n'est nécessaire.",
    "Este es un aviso de seguridad; no necesita responder.",
  ],
  "Denemeleri siz yapmadıysanız şifrenizi değiştirmenizi öneririz: {{resetUrl}}": [
    "If you did not make these attempts, we recommend changing your password: {{resetUrl}}",
    "Wenn diese Versuche nicht von Ihnen stammen, ändern Sie Ihr Passwort: {{resetUrl}}",
    "Si ces tentatives ne viennent pas de vous, changez de mot de passe : {{resetUrl}}",
    "Si no ha sido usted, cambie la contraseña: {{resetUrl}}",
  ],
  "{{tenantName}} personel hesabınız açıldı": [
    "Your {{tenantName}} employee account is open",
    "Ihr Mitarbeiterkonto bei {{tenantName}} ist eröffnet",
    "Votre compte salarié {{tenantName}} est ouvert",
    "Su cuenta de empleado de {{tenantName}} está abierta",
  ],
  "Personel hesabınız açıldı": [
    "Your employee account is open",
    "Ihr Mitarbeiterkonto ist eröffnet",
    "Votre compte salarié est ouvert",
    "Su cuenta de empleado está abierta",
  ],
  "{{tenantName}} firmasında personel hesabınız açıldı. Geçici kodunuz 7 gün geçerlidir:": [
    "Your employee account at {{tenantName}} is open. Your temporary code is valid for 7 days:",
    "Ihr Mitarbeiterkonto bei {{tenantName}} ist eröffnet. Ihr vorläufiger Code ist 7 Tage gültig:",
    "Votre compte salarié chez {{tenantName}} est ouvert. Votre code provisoire est valable 7 jours :",
    "Su cuenta de empleado en {{tenantName}} está abierta. Su código temporal vale 7 días:",
  ],
  "Motivera mobil uygulamasında telefon numaranızla ya da aşağıdaki sayfada e-posta adresinizle, şifre yerine bu kodu yazarak girin. İlk girişte yeni şifre belirlemeniz istenecek.":
    [
      "Sign in to the Motivera mobile app with your phone number, or on the page below with your e-mail address, typing this code instead of a password. You will be asked to set a new password at first sign-in.",
      "Melden Sie sich in der Motivera-App mit Ihrer Telefonnummer oder auf der folgenden Seite mit Ihrer E-Mail-Adresse an und geben Sie statt des Passworts diesen Code ein. Bei der ersten Anmeldung legen Sie ein neues Passwort fest.",
      "Connectez-vous à l'application Motivera avec votre numéro de téléphone, ou sur la page ci-dessous avec votre e-mail, en saisissant ce code à la place du mot de passe. Un nouveau mot de passe vous sera demandé à la première connexion.",
      "Entre en la app de Motivera con su teléfono, o en la página de abajo con su correo, escribiendo este código en lugar de la contraseña. En el primer acceso deberá definir una nueva.",
    ],
  "Giriş sayfasını aç": [
    "Open the sign-in page",
    "Anmeldeseite öffnen",
    "Ouvrir la page de connexion",
    "Abrir la página de acceso",
  ],
  "Kodu kimseyle paylaşmayın. Motivera ve firmanız kodu hiçbir zaman sizden istemez.": [
    "Do not share the code with anyone. Motivera and your company will never ask you for it.",
    "Geben Sie den Code an niemanden weiter. Motivera und Ihre Firma fragen nie danach.",
    "Ne communiquez ce code à personne. Ni Motivera ni votre entreprise ne vous le demanderont.",
    "No comparta el código con nadie. Motivera y su empresa nunca se lo pedirán.",
  ],
  "{{tenantName}} firmasında personel hesabınız açıldı. Geçici kodunuz: {{code}} (7 gün geçerli).":
    [
      "Your employee account at {{tenantName}} is open. Your temporary code: {{code}} (valid for 7 days).",
      "Ihr Mitarbeiterkonto bei {{tenantName}} ist eröffnet. Ihr vorläufiger Code: {{code}} (7 Tage gültig).",
      "Votre compte salarié chez {{tenantName}} est ouvert. Code provisoire : {{code}} (valable 7 jours).",
      "Su cuenta de empleado en {{tenantName}} está abierta. Código temporal: {{code}} (válido 7 días).",
    ],
  "Motivera mobil uygulamasında telefon numaranızla ya da {{loginUrl}} adresinde e-posta adresinizle, şifre yerine bu kodu yazarak girin. İlk girişte yeni şifre belirlemeniz istenecek.":
    [
      "Sign in to the Motivera mobile app with your phone number, or at {{loginUrl}} with your e-mail address, typing this code instead of a password. You will be asked to set a new password at first sign-in.",
      "Melden Sie sich in der Motivera-App mit Ihrer Telefonnummer oder unter {{loginUrl}} mit Ihrer E-Mail-Adresse an, mit diesem Code statt Passwort. Bei der ersten Anmeldung legen Sie ein neues Passwort fest.",
      "Connectez-vous à l'application Motivera avec votre téléphone, ou sur {{loginUrl}} avec votre e-mail, en saisissant ce code à la place du mot de passe. Un nouveau mot de passe sera demandé à la première connexion.",
      "Entre en la app de Motivera con su teléfono, o en {{loginUrl}} con su correo, con este código en lugar de la contraseña. En el primer acceso deberá definir una nueva.",
    ],
  "{{tenantName}} firmasına eklendiniz": [
    "You were added to {{tenantName}}",
    "Sie wurden zu {{tenantName}} hinzugefügt",
    "Vous avez été ajouté à {{tenantName}}",
    "Se le ha añadido a {{tenantName}}",
  ],
  "{{tenantName}}, mevcut Motivera hesabınıza bir personel kartı bağladı. Mevcut şifrenizle giriş yapabilirsiniz.":
    [
      "{{tenantName}} linked an employee record to your existing Motivera account. You can sign in with your current password.",
      "{{tenantName}} hat Ihrem bestehenden Motivera-Konto eine Personalakte zugeordnet. Melden Sie sich mit Ihrem bisherigen Passwort an.",
      "{{tenantName}} a lié une fiche salarié à votre compte Motivera existant. Connectez-vous avec votre mot de passe actuel.",
      "{{tenantName}} ha vinculado una ficha de empleado a su cuenta de Motivera. Entre con su contraseña actual.",
    ],
  "Bu firmada çalışmıyorsanız firmanın İK birimine bildirin.": [
    "If you do not work at this company, tell its HR department.",
    "Wenn Sie nicht für diese Firma arbeiten, informieren Sie deren Personalabteilung.",
    "Si vous ne travaillez pas dans cette entreprise, prévenez son service RH.",
    "Si no trabaja en esta empresa, avise a su departamento de RR. HH.",
  ],
  "{{tenantName}}, mevcut Motivera hesabınıza bir personel kartı bağladı. Mevcut şifrenizle giriş yapabilirsiniz: {{loginUrl}}":
    [
      "{{tenantName}} linked an employee record to your existing Motivera account. You can sign in with your current password: {{loginUrl}}",
      "{{tenantName}} hat Ihrem Motivera-Konto eine Personalakte zugeordnet. Anmeldung mit Ihrem bisherigen Passwort: {{loginUrl}}",
      "{{tenantName}} a lié une fiche salarié à votre compte Motivera. Connectez-vous avec votre mot de passe actuel : {{loginUrl}}",
      "{{tenantName}} ha vinculado una ficha de empleado a su cuenta. Entre con su contraseña actual: {{loginUrl}}",
    ],
  "{{companyName}} için Motivera davetiniz": [
    "Your Motivera invitation for {{companyName}}",
    "Ihre Motivera-Einladung für {{companyName}}",
    "Votre invitation Motivera pour {{companyName}}",
    "Su invitación a Motivera para {{companyName}}",
  ],
  "{{companyName}} Motivera'ya davet edildi": [
    "{{companyName}} was invited to Motivera",
    "{{companyName}} wurde zu Motivera eingeladen",
    "{{companyName}} est invitée sur Motivera",
    "{{companyName}} ha sido invitada a Motivera",
  ],
  "Merhaba {{ownerName}}, {{companyName}} için bir Motivera hesabı hazırladık. Daveti kabul edip şifrenizi belirlediğinizde firmanızın paneli açılır.":
    [
      "Hello {{ownerName}}, we prepared a Motivera account for {{companyName}}. Your company's panel opens once you accept the invitation and set your password.",
      "Hallo {{ownerName}}, wir haben ein Motivera-Konto für {{companyName}} vorbereitet. Das Portal öffnet sich, sobald Sie die Einladung annehmen und Ihr Passwort festlegen.",
      "Bonjour {{ownerName}}, nous avons préparé un compte Motivera pour {{companyName}}. L'espace de votre entreprise s'ouvre dès que vous acceptez l'invitation et définissez votre mot de passe.",
      "Hola, {{ownerName}}: hemos preparado una cuenta de Motivera para {{companyName}}. El panel se abre al aceptar la invitación y definir su contraseña.",
    ],
  "14 günlük ücretsiz deneme o an başlar. Kredi kartı istenmez.": [
    "The 14-day free trial starts then. No credit card is needed.",
    "Dann beginnt die 14-tägige kostenlose Testphase. Eine Kreditkarte ist nicht nötig.",
    "L'essai gratuit de 14 jours commence alors. Aucune carte bancaire n'est demandée.",
    "Entonces empieza la prueba gratuita de 14 días. No se pide tarjeta.",
  ],
  "Bağlantı 7 gün geçerlidir ve size özeldir, başkasıyla paylaşmayın. Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz; hesap açılmaz. Adınızın ve e-posta adresinizin nasıl işlendiği":
    [
      "The link is valid for 7 days and is yours alone; do not share it. If you were not expecting this invitation, you can ignore the e-mail; no account is opened. How your name and e-mail address are processed is written in the",
      "Der Link ist 7 Tage gültig und nur für Sie; geben Sie ihn nicht weiter. Wenn Sie diese Einladung nicht erwartet haben, ignorieren Sie die E-Mail; es wird kein Konto eröffnet. Wie Ihr Name und Ihre E-Mail-Adresse verarbeitet werden, steht in der",
      "Le lien est valable 7 jours et vous est personnel ; ne le partagez pas. Si vous n'attendiez pas cette invitation, ignorez cet e-mail ; aucun compte n'est ouvert. Le traitement de votre nom et de votre e-mail est décrit dans la",
      "El enlace vale 7 días y es personal; no lo comparta. Si no esperaba esta invitación, ignore el correo; no se abre ninguna cuenta. El tratamiento de su nombre y correo se explica en el",
    ],
  "KVKK Aydınlatma Metni": [
    "KVKK Privacy Notice",
    "KVKK-Datenschutzhinweis",
    "Notice d'information KVKK",
    "Aviso de privacidad KVKK",
  ],
  "'nde yazılıdır.": [".", ".", ".", "."],
  "Daveti kabul et: {{inviteUrl}}": [
    "Accept the invitation: {{inviteUrl}}",
    "Einladung annehmen: {{inviteUrl}}",
    "Accepter l'invitation : {{inviteUrl}}",
    "Aceptar la invitación: {{inviteUrl}}",
  ],
  "Bağlantı 7 gün geçerlidir ve size özeldir, başkasıyla paylaşmayın. Bu daveti beklemiyorsanız e-postayı yok sayabilirsiniz; hesap açılmaz.":
    [
      "The link is valid for 7 days and is yours alone; do not share it. If you were not expecting this invitation, you can ignore the e-mail; no account is opened.",
      "Der Link ist 7 Tage gültig und nur für Sie; geben Sie ihn nicht weiter. Wenn Sie diese Einladung nicht erwartet haben, ignorieren Sie die E-Mail; es wird kein Konto eröffnet.",
      "Le lien est valable 7 jours et vous est personnel ; ne le partagez pas. Si vous n'attendiez pas cette invitation, ignorez cet e-mail ; aucun compte n'est ouvert.",
      "El enlace vale 7 días y es personal; no lo comparta. Si no esperaba esta invitación, ignore el correo; no se abre ninguna cuenta.",
    ],
  "Adınızın ve e-posta adresinizin nasıl işlendiği: https://motivera.app/kvkk-aydinlatma": [
    "How your name and e-mail address are processed: https://motivera.app/kvkk-aydinlatma",
    "So werden Ihr Name und Ihre E-Mail-Adresse verarbeitet: https://motivera.app/kvkk-aydinlatma",
    "Traitement de votre nom et de votre e-mail : https://motivera.app/kvkk-aydinlatma",
    "Tratamiento de su nombre y correo: https://motivera.app/kvkk-aydinlatma",
  ],
  "{{tenantName}}: deneme sürenizin bitmesine {{daysLeft}} gün kaldı": [
    "{{tenantName}}: {{daysLeft}} day(s) left in your trial",
    "{{tenantName}}: Ihre Testphase endet in {{daysLeft}} Tag(en)",
    "{{tenantName}} : plus que {{daysLeft}} jour(s) d'essai",
    "{{tenantName}}: quedan {{daysLeft}} día(s) de prueba",
  ],
  "Deneme sürenizin bitmesine {{daysLeft}} gün kaldı": [
    "{{daysLeft}} day(s) left in your trial",
    "Ihre Testphase endet in {{daysLeft}} Tag(en)",
    "Plus que {{daysLeft}} jour(s) d'essai",
    "Quedan {{daysLeft}} día(s) de prueba",
  ],
  "{{tenantName}} için Motivera denemesi {{endDate}} tarihinde bitiyor. Bu tarihten sonra ekibiniz panele ve mobil uygulamaya giriş yapamaz.":
    [
      "The Motivera trial for {{tenantName}} ends on {{endDate}}. After that your team cannot sign in to the panel or the mobile app.",
      "Die Motivera-Testphase für {{tenantName}} endet am {{endDate}}. Danach kann sich Ihr Team weder im Portal noch in der App anmelden.",
      "L'essai Motivera de {{tenantName}} se termine le {{endDate}}. Ensuite, votre équipe ne pourra plus se connecter à l'espace web ni à l'application.",
      "La prueba de Motivera de {{tenantName}} termina el {{endDate}}. Después su equipo no podrá entrar en el panel ni en la app.",
    ],
  "Kesintisiz devam etmek için paketinizi seçip aboneliğinizi başlatın. Verileriniz olduğu gibi kalır.":
    [
      "To continue without a break, choose your plan and start your subscription. Your data stays as it is.",
      "Um ohne Unterbrechung weiterzumachen, wählen Sie Ihren Tarif und starten Sie das Abonnement. Ihre Daten bleiben erhalten.",
      "Pour continuer sans interruption, choisissez votre offre et démarrez l'abonnement. Vos données sont conservées.",
      "Para seguir sin interrupción, elija su plan y active la suscripción. Sus datos se conservan.",
    ],
  "Aboneliği başlat": [
    "Start the subscription",
    "Abonnement starten",
    "Démarrer l'abonnement",
    "Activar la suscripción",
  ],
  "Bu e-postayı firmanın sahibi olduğunuz için aldınız.": [
    "You received this e-mail because you own the company.",
    "Sie erhalten diese E-Mail als Inhaberin oder Inhaber der Firma.",
    "Vous recevez cet e-mail en tant que propriétaire de l'entreprise.",
    "Recibe este correo por ser titular de la empresa.",
  ],
  "Kesintisiz devam etmek için paketinizi seçip aboneliğinizi başlatın: {{billingUrl}}": [
    "To continue without a break, choose your plan and start your subscription: {{billingUrl}}",
    "Um ohne Unterbrechung weiterzumachen, wählen Sie Ihren Tarif und starten Sie das Abonnement: {{billingUrl}}",
    "Pour continuer sans interruption, choisissez votre offre et abonnez-vous : {{billingUrl}}",
    "Para seguir sin interrupción, elija su plan y suscríbase: {{billingUrl}}",
  ],
  "{{tenantName}}: abonelik döneminizin bitmesine {{daysLeft}} gün kaldı": [
    "{{tenantName}}: {{daysLeft}} day(s) left in your subscription period",
    "{{tenantName}}: Ihr Abrechnungszeitraum endet in {{daysLeft}} Tag(en)",
    "{{tenantName}} : plus que {{daysLeft}} jour(s) sur votre période d'abonnement",
    "{{tenantName}}: quedan {{daysLeft}} día(s) de su periodo de suscripción",
  ],
  "Abonelik döneminizin bitmesine {{daysLeft}} gün kaldı": [
    "{{daysLeft}} day(s) left in your subscription period",
    "Ihr Abrechnungszeitraum endet in {{daysLeft}} Tag(en)",
    "Plus que {{daysLeft}} jour(s) sur votre période d'abonnement",
    "Quedan {{daysLeft}} día(s) de su periodo de suscripción",
  ],
  "{{tenantName}} için ödenmiş Motivera dönemi {{endDate}} tarihinde bitiyor.": [
    "The paid Motivera period for {{tenantName}} ends on {{endDate}}.",
    "Der bezahlte Motivera-Zeitraum für {{tenantName}} endet am {{endDate}}.",
    "La période Motivera payée de {{tenantName}} se termine le {{endDate}}.",
    "El periodo pagado de Motivera de {{tenantName}} termina el {{endDate}}.",
  ],
  "Yeni dönemin ücretini havaleyle gönderdiyseniz bir şey yapmanız gerekmez; ödemeniz hesabınıza işlenince dönem uzar. Dilerseniz kartla ödemeye de geçebilirsiniz.":
    [
      "If you have sent the fee for the new period by bank transfer, you need do nothing; the period extends once the payment is recorded. You can also switch to card payment.",
      "Wenn Sie den Betrag für den neuen Zeitraum überwiesen haben, müssen Sie nichts tun; nach der Verbuchung verlängert er sich. Sie können auch auf Kartenzahlung umstellen.",
      "Si vous avez viré le montant de la nouvelle période, vous n'avez rien à faire ; elle sera prolongée à l'enregistrement du paiement. Vous pouvez aussi passer au paiement par carte.",
      "Si ya ha enviado la transferencia del nuevo periodo, no tiene que hacer nada; se ampliará al registrar el pago. También puede pasar al pago con tarjeta.",
    ],
  "Aboneliği aç": [
    "Open the subscription",
    "Abonnement öffnen",
    "Ouvrir l'abonnement",
    "Abrir la suscripción",
  ],
  "Bu e-postayı firmanın sahibi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.":
    [
      "You received this e-mail because you own the company. If you have questions, write to hello@motivera.app.",
      "Sie erhalten diese E-Mail als Inhaberin oder Inhaber der Firma. Fragen an hello@motivera.app.",
      "Vous recevez cet e-mail en tant que propriétaire de l'entreprise. Une question : hello@motivera.app.",
      "Recibe este correo por ser titular de la empresa. Para dudas, escriba a hello@motivera.app.",
    ],
  "Aboneliği aç: {{billingUrl}}": [
    "Open the subscription: {{billingUrl}}",
    "Abonnement öffnen: {{billingUrl}}",
    "Ouvrir l'abonnement : {{billingUrl}}",
    "Abrir la suscripción: {{billingUrl}}",
  ],
  "{{tenantName}}: abonelik ödemeniz bekleniyor": [
    "{{tenantName}}: your subscription payment is due",
    "{{tenantName}}: Ihre Abonnementzahlung steht aus",
    "{{tenantName}} : le paiement de votre abonnement est attendu",
    "{{tenantName}}: pago de la suscripción pendiente",
  ],
  "Abonelik ödemeniz bekleniyor": [
    "Your subscription payment is due",
    "Ihre Abonnementzahlung steht aus",
    "Le paiement de votre abonnement est attendu",
    "Pago de la suscripción pendiente",
  ],
  "{{tenantName}} için ödenmiş Motivera dönemi bitti. Ekibiniz {{lockDate}} tarihine kadar çalışmaya devam edebilir.":
    [
      "The paid Motivera period for {{tenantName}} has ended. Your team can keep working until {{lockDate}}.",
      "Der bezahlte Motivera-Zeitraum für {{tenantName}} ist abgelaufen. Ihr Team kann bis {{lockDate}} weiterarbeiten.",
      "La période Motivera payée de {{tenantName}} est terminée. Votre équipe peut continuer jusqu'au {{lockDate}}.",
      "El periodo pagado de Motivera de {{tenantName}} ha terminado. Su equipo puede seguir hasta el {{lockDate}}.",
    ],
  "Bu tarihe kadar ödeme işlenmezse hesap kilitlenir ve ekibiniz giriş yapamaz. Verileriniz silinmez.":
    [
      "If no payment is recorded by then, the account is locked and your team cannot sign in. Your data is not deleted.",
      "Wird bis dahin keine Zahlung verbucht, wird das Konto gesperrt und Ihr Team kann sich nicht anmelden. Ihre Daten werden nicht gelöscht.",
      "Sans paiement enregistré d'ici là, le compte est verrouillé et votre équipe ne peut plus se connecter. Vos données ne sont pas supprimées.",
      "Si para entonces no se registra el pago, la cuenta se bloquea y su equipo no podrá entrar. Sus datos no se borran.",
    ],
  "{{tenantName}}: Motivera hesabınız kilitli": [
    "{{tenantName}}: your Motivera account is locked",
    "{{tenantName}}: Ihr Motivera-Konto ist gesperrt",
    "{{tenantName}} : votre compte Motivera est verrouillé",
    "{{tenantName}}: su cuenta de Motivera está bloqueada",
  ],
  "Motivera hesabınız kilitli": [
    "Your Motivera account is locked",
    "Ihr Motivera-Konto ist gesperrt",
    "Votre compte Motivera est verrouillé",
    "Su cuenta de Motivera está bloqueada",
  ],
  "{{tenantName}} hesabı kilitli; ekibiniz panele ve mobil uygulamaya giriş yapamıyor. Firma sahibi olarak giriş yapıp aboneliği başlatabilir veya verilerinizi dışa aktarabilirsiniz.":
    [
      "The {{tenantName}} account is locked; your team cannot sign in to the panel or the mobile app. As the owner you can sign in to start the subscription or export your data.",
      "Das Konto {{tenantName}} ist gesperrt; Ihr Team kann sich weder im Portal noch in der App anmelden. Als Inhaberin oder Inhaber können Sie sich anmelden, um das Abonnement zu starten oder Ihre Daten zu exportieren.",
      "Le compte {{tenantName}} est verrouillé ; votre équipe ne peut plus se connecter à l'espace web ni à l'application. En tant que propriétaire, vous pouvez vous connecter pour vous abonner ou exporter vos données.",
      "La cuenta {{tenantName}} está bloqueada; su equipo no puede entrar en el panel ni en la app. Como titular puede entrar para suscribirse o exportar sus datos.",
    ],
  "Hesap {{queueDate}} tarihine kadar açılmazsa verileriniz anonimleştirme sırasına alınır.": [
    "If the account is not reopened by {{queueDate}}, your data is queued for anonymisation.",
    "Wird das Konto nicht bis {{queueDate}} wieder freigeschaltet, werden Ihre Daten zur Anonymisierung vorgemerkt.",
    "Si le compte n'est pas rouvert avant le {{queueDate}}, vos données seront placées en file d'anonymisation.",
    "Si la cuenta no se reabre antes del {{queueDate}}, sus datos pasarán a la cola de anonimización.",
  ],
  "Aboneliği başlatın: {{billingUrl}}": [
    "Start the subscription: {{billingUrl}}",
    "Abonnement starten: {{billingUrl}}",
    "Démarrer l'abonnement : {{billingUrl}}",
    "Activar la suscripción: {{billingUrl}}",
  ],
  "Onayınız bekleniyor: {{flowName}}": [
    "Your approval is needed: {{flowName}}",
    "Ihre Genehmigung wird benötigt: {{flowName}}",
    "Votre validation est attendue : {{flowName}}",
    "Se necesita su aprobación: {{flowName}}",
  ],
  "Onayınız bekleniyor": [
    "Your approval is needed",
    "Ihre Genehmigung wird benötigt",
    "Votre validation est attendue",
    "Se necesita su aprobación",
  ],
  'Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" kararınızı bekliyor.': [
    'Hello {{recipientName}}, "{{flowName}}" for {{subjectName}} is waiting for your decision.',
    "Hallo {{recipientName}}, „{{flowName}}“ für {{subjectName}} wartet auf Ihre Entscheidung.",
    "Bonjour {{recipientName}}, « {{flowName}} » pour {{subjectName}} attend votre décision.",
    "Hola, {{recipientName}}: «{{flowName}}» de {{subjectName}} espera su decisión.",
  ],
  Aç: ["Open", "Öffnen", "Ouvrir", "Abrir"],
  "Aç: {{actionUrl}}": [
    "Open: {{actionUrl}}",
    "Öffnen: {{actionUrl}}",
    "Ouvrir : {{actionUrl}}",
    "Abrir: {{actionUrl}}",
  ],
  "Hatırlatma: {{flowName}} kararınızı bekliyor": [
    "Reminder: {{flowName}} is waiting for your decision",
    "Erinnerung: {{flowName}} wartet auf Ihre Entscheidung",
    "Rappel : {{flowName}} attend votre décision",
    "Recordatorio: {{flowName}} espera su decisión",
  ],
  "Karar süresi doluyor": [
    "The time to decide is running out",
    "Die Entscheidungsfrist läuft ab",
    "Le délai de décision expire bientôt",
    "El plazo de decisión está por vencer",
  ],
  'Merhaba {{recipientName}}, {{subjectName}} için "{{flowName}}" yanıt süresi doluyor.': [
    'Hello {{recipientName}}, the time to answer "{{flowName}}" for {{subjectName}} is running out.',
    "Hallo {{recipientName}}, die Frist für „{{flowName}}“ zu {{subjectName}} läuft ab.",
    "Bonjour {{recipientName}}, le délai de réponse à « {{flowName}} » pour {{subjectName}} expire bientôt.",
    "Hola, {{recipientName}}: vence el plazo para responder a «{{flowName}}» de {{subjectName}}.",
  ],
  "Akış durdu: {{flowName}}": [
    "A flow stopped: {{flowName}}",
    "Ablauf angehalten: {{flowName}}",
    "Circuit arrêté : {{flowName}}",
    "Flujo detenido: {{flowName}}",
  ],
  "Bir akış durdu": [
    "A flow has stopped",
    "Ein Ablauf wurde angehalten",
    "Un circuit s'est arrêté",
    "Un flujo se ha detenido",
  ],
  'Merhaba {{recipientName}}, "{{flowName}}" akışının bir çalışması hata nedeniyle durdu. Kontrol etmeniz gerekiyor.':
    [
      'Hello {{recipientName}}, a run of the flow "{{flowName}}" stopped because of an error. You need to check it.',
      "Hallo {{recipientName}}, ein Lauf des Ablaufs „{{flowName}}“ wurde wegen eines Fehlers angehalten. Bitte prüfen Sie ihn.",
      "Bonjour {{recipientName}}, une exécution du circuit « {{flowName}} » s'est arrêtée sur une erreur. Vérifiez-la.",
      "Hola, {{recipientName}}: una ejecución del flujo «{{flowName}}» se detuvo por un error. Debe revisarla.",
    ],
  "Paneli aç": ["Open the panel", "Portal öffnen", "Ouvrir l'espace web", "Abrir el panel"],
  "Paneli aç: {{actionUrl}}": [
    "Open the panel: {{actionUrl}}",
    "Portal öffnen: {{actionUrl}}",
    "Ouvrir l'espace web : {{actionUrl}}",
    "Abrir el panel: {{actionUrl}}",
  ],
  "Raporunuz hazır: {{reportName}}": [
    "Your report is ready: {{reportName}}",
    "Ihr Bericht ist fertig: {{reportName}}",
    "Votre rapport est prêt : {{reportName}}",
    "Su informe está listo: {{reportName}}",
  ],
  "Raporunuz hazır": [
    "Your report is ready",
    "Ihr Bericht ist fertig",
    "Votre rapport est prêt",
    "Su informe está listo",
  ],
  'Merhaba {{recipientName}}, "{{reportName}}" raporunuzu güncel verilerle panelde açabilirsiniz.':
    [
      'Hello {{recipientName}}, you can open your report "{{reportName}}" with current data in the panel.',
      "Hallo {{recipientName}}, Ihren Bericht „{{reportName}}“ können Sie mit aktuellen Daten im Portal öffnen.",
      "Bonjour {{recipientName}}, ouvrez votre rapport « {{reportName}} » avec les données à jour dans l'espace web.",
      "Hola, {{recipientName}}: puede abrir su informe «{{reportName}}» con datos actuales en el panel.",
    ],
  "Raporu aç": ["Open the report", "Bericht öffnen", "Ouvrir le rapport", "Abrir el informe"],
  'Bu hatırlatmayı Raporlar sayfasındaki "Kayıtlı raporlarım" bölümünden kapatabilirsiniz.': [
    'You can turn off this reminder in "My saved reports" on the Reports page.',
    "Diese Erinnerung schalten Sie auf der Seite Berichte unter „Meine gespeicherten Berichte“ ab.",
    "Désactivez ce rappel dans « Mes rapports enregistrés » sur la page Rapports.",
    "Puede desactivar este recordatorio en «Mis informes guardados», en la página Informes.",
  ],
  "Raporu aç: {{actionUrl}}": [
    "Open the report: {{actionUrl}}",
    "Bericht öffnen: {{actionUrl}}",
    "Ouvrir le rapport : {{actionUrl}}",
    "Abrir el informe: {{actionUrl}}",
  ],
  "Okunmamış mesajınız var": [
    "You have unread messages",
    "Sie haben ungelesene Nachrichten",
    "Vous avez des messages non lus",
    "Tiene mensajes sin leer",
  ],
  "Merhaba {{recipientName}}, ekip sohbetinde okumadığınız mesajlar var.": [
    "Hello {{recipientName}}, you have unread messages in the team chat.",
    "Hallo {{recipientName}}, im Teamchat warten ungelesene Nachrichten auf Sie.",
    "Bonjour {{recipientName}}, des messages non lus vous attendent dans la messagerie d'équipe.",
    "Hola, {{recipientName}}: tiene mensajes sin leer en el chat del equipo.",
  ],
  "Destek kaydınıza yanıt geldi: #{{ticketNumber}}": [
    "There is a reply on your support request: #{{ticketNumber}}",
    "Antwort auf Ihre Support-Anfrage: #{{ticketNumber}}",
    "Réponse à votre demande d'assistance : #{{ticketNumber}}",
    "Respuesta a su consulta de soporte: #{{ticketNumber}}",
  ],
  "Destek kaydınıza yanıt geldi": [
    "There is a reply on your support request",
    "Es gibt eine Antwort auf Ihre Support-Anfrage",
    "Vous avez une réponse à votre demande d'assistance",
    "Hay una respuesta a su consulta",
  ],
  "Merhaba, Motivera destek ekibi #{{ticketNumber}} numaralı kaydınıza yanıt yazdı.": [
    "Hello, the Motivera support team replied to your request #{{ticketNumber}}.",
    "Hallo, das Motivera-Support-Team hat auf Ihre Anfrage #{{ticketNumber}} geantwortet.",
    "Bonjour, l'assistance Motivera a répondu à votre demande #{{ticketNumber}}.",
    "Hola: el soporte de Motivera ha respondido a su consulta #{{ticketNumber}}.",
  ],
  "Yanıtı oku": ["Read the reply", "Antwort lesen", "Lire la réponse", "Leer la respuesta"],
  "Yanıtı oku: {{actionUrl}}": [
    "Read the reply: {{actionUrl}}",
    "Antwort lesen: {{actionUrl}}",
    "Lire la réponse : {{actionUrl}}",
    "Leer la respuesta: {{actionUrl}}",
  ],
  "Motivera hesabınız silindi": [
    "Your Motivera account was deleted",
    "Ihr Motivera-Konto wurde gelöscht",
    "Votre compte Motivera a été supprimé",
    "Su cuenta de Motivera se ha eliminado",
  ],
  "Hesabınız silindi": [
    "Your account was deleted",
    "Ihr Konto wurde gelöscht",
    "Votre compte a été supprimé",
    "Su cuenta se ha eliminado",
  ],
  "Talebiniz üzerine Motivera giriş hesabınızı, kayıtlı telefonlarınızı, bildirimlerinizi ve profil fotoğrafınızı sildik. Bu hesapla artık giriş yapılamaz.":
    [
      "At your request we deleted your Motivera sign-in account, your registered phones, your notifications and your profile photo. This account can no longer be used to sign in.",
      "Auf Ihren Wunsch haben wir Ihr Motivera-Anmeldekonto, Ihre registrierten Telefone, Ihre Benachrichtigungen und Ihr Profilfoto gelöscht. Eine Anmeldung mit diesem Konto ist nicht mehr möglich.",
      "À votre demande, nous avons supprimé votre compte de connexion Motivera, vos téléphones enregistrés, vos notifications et votre photo. Ce compte ne permet plus de se connecter.",
      "A petición suya hemos eliminado su cuenta de acceso, sus teléfonos registrados, sus notificaciones y su foto de perfil. Ya no se puede entrar con esta cuenta.",
    ],
  "Personel kartınız ve talepleriniz çalıştığınız firmada, firmanın saklama süresi boyunca kalır. Bu kayıtlarla ilgili sorularınızı firmanızın İK birimine iletebilirsiniz.":
    [
      "Your employee record and requests stay with your employer for the company's retention period. Send questions about these records to your company's HR department.",
      "Ihre Personalakte und Anträge bleiben während der Aufbewahrungsfrist bei Ihrer Firma. Fragen dazu richten Sie an deren Personalabteilung.",
      "Votre fiche salarié et vos demandes restent chez votre employeur pendant sa durée de conservation. Adressez vos questions à son service RH.",
      "Su ficha y sus solicitudes permanecen en su empresa durante el plazo de conservación. Dirija sus preguntas a RR. HH.",
    ],
  "Kişisel verileriniz hakkında bilgi:": [
    "Information about your personal data:",
    "Informationen zu Ihren personenbezogenen Daten:",
    "Informations sur vos données personnelles :",
    "Información sobre sus datos personales:",
  ],
  "Kişisel verileriniz hakkında bilgi: {{privacyUrl}}": [
    "Information about your personal data: {{privacyUrl}}",
    "Informationen zu Ihren personenbezogenen Daten: {{privacyUrl}}",
    "Informations sur vos données personnelles : {{privacyUrl}}",
    "Información sobre sus datos personales: {{privacyUrl}}",
  ],
  "{{tenantName}} firmasının sahipliği size devredilmek isteniyor": [
    "The ownership of {{tenantName}} is being offered to you",
    "Ihnen soll die Inhaberschaft von {{tenantName}} übertragen werden",
    "On souhaite vous transférer la propriété de {{tenantName}}",
    "Quieren transferirle la titularidad de {{tenantName}}",
  ],
  "Firma sahipliği size devredilmek isteniyor": [
    "Company ownership is being offered to you",
    "Ihnen soll die Firmeninhaberschaft übertragen werden",
    "On souhaite vous transférer la propriété de l'entreprise",
    "Quieren transferirle la titularidad de la empresa",
  ],
  "{{tenantName}} firmasının sahibi, sahipliği size devretmek istiyor. Kabul ederseniz panelin bütün yetkileri, abonelik ve veri kopyası sizin sorumluluğunuza geçer.":
    [
      "The owner of {{tenantName}} wants to transfer the ownership to you. If you accept, all panel permissions, the subscription and the data copy become your responsibility.",
      "Die Inhaberin oder der Inhaber von {{tenantName}} möchte Ihnen die Inhaberschaft übertragen. Mit der Annahme liegen alle Rechte im Portal, das Abonnement und die Datenkopie bei Ihnen.",
      "Le propriétaire de {{tenantName}} souhaite vous transférer la propriété. Si vous acceptez, tous les droits, l'abonnement et la copie des données relèveront de vous.",
      "La persona titular de {{tenantName}} quiere transferirle la titularidad. Si acepta, todos los permisos, la suscripción y la copia de datos pasan a ser su responsabilidad.",
    ],
  "Panele girip 7 gün içinde kabul edebilir ya da reddedebilirsiniz. Yanıt vermezseniz istek kendiliğinden düşer.":
    [
      "You can accept or refuse in the panel within 7 days. If you do not answer, the request lapses.",
      "Sie können innerhalb von 7 Tagen im Portal annehmen oder ablehnen. Ohne Antwort verfällt die Anfrage.",
      "Vous pouvez accepter ou refuser dans l'espace web sous 7 jours. Sans réponse, la demande expire.",
      "Puede aceptar o rechazar en el panel en 7 días. Si no responde, la solicitud caduca.",
    ],
  "Teklifi incele": [
    "Review the offer",
    "Angebot ansehen",
    "Examiner la demande",
    "Revisar la propuesta",
  ],
  "Teklifi incele: {{actionUrl}}": [
    "Review the offer: {{actionUrl}}",
    "Angebot ansehen: {{actionUrl}}",
    "Examiner la demande : {{actionUrl}}",
    "Revisar la propuesta: {{actionUrl}}",
  ],
  "{{tenantName}} firmasının sahibi değişti": [
    "The owner of {{tenantName}} changed",
    "Die Inhaberschaft von {{tenantName}} hat gewechselt",
    "Le propriétaire de {{tenantName}} a changé",
    "Cambió el titular de {{tenantName}}",
  ],
  "Firma sahibi değişti": [
    "The company owner changed",
    "Die Firmeninhaberschaft hat gewechselt",
    "Le propriétaire de l'entreprise a changé",
    "Cambió el titular de la empresa",
  ],
  "{{tenantName}} firmasının sahipliği devredildi. Bu e-posta eski ve yeni sahibe gönderilir.": [
    "The ownership of {{tenantName}} was transferred. This e-mail goes to the old and the new owner.",
    "Die Inhaberschaft von {{tenantName}} wurde übertragen. Diese E-Mail geht an die bisherige und die neue Person.",
    "La propriété de {{tenantName}} a été transférée. Cet e-mail est envoyé à l'ancien et au nouveau propriétaire.",
    "La titularidad de {{tenantName}} se ha transferido. Este correo se envía a la persona anterior y a la nueva.",
  ],
  "Bu değişiklikten haberiniz yoksa hello@motivera.app adresine yazın.": [
    "If you did not know of this change, write to hello@motivera.app.",
    "Wenn Ihnen diese Änderung nicht bekannt ist, schreiben Sie an hello@motivera.app.",
    "Si vous n'étiez pas informé de ce changement, écrivez à hello@motivera.app.",
    "Si no sabía de este cambio, escriba a hello@motivera.app.",
  ],
  "{{tenantName}}: ödeme bildiriminizi aldık": [
    "{{tenantName}}: we received your payment notice",
    "{{tenantName}}: Ihre Zahlungsmeldung ist eingegangen",
    "{{tenantName}} : nous avons reçu votre avis de paiement",
    "{{tenantName}}: hemos recibido su aviso de pago",
  ],
  "Ödeme bildiriminizi aldık": [
    "We received your payment notice",
    "Ihre Zahlungsmeldung ist eingegangen",
    "Nous avons reçu votre avis de paiement",
    "Hemos recibido su aviso de pago",
  ],
  "{{tenantName}} için {{amount}} tutarında ödeme bildirimi aldık. Referans kodu: {{code}}": [
    "We received a payment notice of {{amount}} for {{tenantName}}. Reference code: {{code}}",
    "Für {{tenantName}} ist eine Zahlungsmeldung über {{amount}} eingegangen. Referenzcode: {{code}}",
    "Nous avons reçu un avis de paiement de {{amount}} pour {{tenantName}}. Code de référence : {{code}}",
    "Hemos recibido un aviso de pago de {{amount}} para {{tenantName}}. Código de referencia: {{code}}",
  ],
  "Ödemeyi hesap hareketlerimizle eşleştirip sonucu e-postayla bildireceğiz.": [
    "We will match the payment with our bank statement and e-mail you the result.",
    "Wir gleichen die Zahlung mit unserem Kontoauszug ab und teilen Ihnen das Ergebnis per E-Mail mit.",
    "Nous rapprocherons le paiement de notre relevé bancaire et vous informerons du résultat par e-mail.",
    "Cotejaremos el pago con nuestro extracto bancario y le enviaremos el resultado por correo.",
  ],
  "Bildirimi görüntüle": ["View the notice", "Meldung ansehen", "Voir l'avis", "Ver el aviso"],
  "{{tenantName}}: iadeniz gönderildi": [
    "{{tenantName}}: your refund has been sent",
    "{{tenantName}}: Ihre Rückerstattung wurde gesendet",
    "{{tenantName}} : votre remboursement a été envoyé",
    "{{tenantName}}: su reembolso ha sido enviado",
  ],
  "İadeniz gönderildi": [
    "Your refund has been sent",
    "Ihre Rückerstattung wurde gesendet",
    "Votre remboursement a été envoyé",
    "Su reembolso ha sido enviado",
  ],
  "{{tenantName}} için {{amount}} tutarındaki iade {{sentDate}} tarihinde banka havalesiyle gönderildi.":
    [
      "The refund of {{amount}} for {{tenantName}} was sent by bank transfer on {{sentDate}}.",
      "Die Rückerstattung von {{amount}} für {{tenantName}} wurde am {{sentDate}} per Banküberweisung gesendet.",
      "Le remboursement de {{amount}} pour {{tenantName}} a été envoyé par virement bancaire le {{sentDate}}.",
      "El reembolso de {{amount}} para {{tenantName}} se envió por transferencia bancaria el {{sentDate}}.",
    ],
  "Tutarın hesabınıza yansıma süresi bankanıza bağlıdır.": [
    "When the amount reaches your account depends on your bank.",
    "Wann der Betrag auf Ihrem Konto eingeht, hängt von Ihrer Bank ab.",
    "Le délai d'arrivée sur votre compte dépend de votre banque.",
    "El plazo en que el importe llega a su cuenta depende de su banco.",
  ],
  "{{tenantName}}: ödemeniz onaylandı": [
    "{{tenantName}}: your payment is approved",
    "{{tenantName}}: Ihre Zahlung ist bestätigt",
    "{{tenantName}} : votre paiement est validé",
    "{{tenantName}}: su pago está aprobado",
  ],
  "Ödemeniz onaylandı": [
    "Your payment is approved",
    "Ihre Zahlung ist bestätigt",
    "Votre paiement est validé",
    "Su pago está aprobado",
  ],
  "{{code}} kodlu ödemeniz onaylandı. {{tenantName}} aboneliği {{untilDate}} tarihine kadar geçerli.":
    [
      "Your payment {{code}} is approved. The {{tenantName}} subscription is valid until {{untilDate}}.",
      "Ihre Zahlung {{code}} ist bestätigt. Das Abonnement von {{tenantName}} gilt bis {{untilDate}}.",
      "Votre paiement {{code}} est validé. L'abonnement de {{tenantName}} est valable jusqu'au {{untilDate}}.",
      "Su pago {{code}} está aprobado. La suscripción de {{tenantName}} es válida hasta el {{untilDate}}.",
    ],
  "Faturanız belirttiğiniz e-posta adresine ayrıca iletilir.": [
    "Your invoice is sent separately to the e-mail address you gave.",
    "Ihre Rechnung wird separat an die von Ihnen angegebene E-Mail-Adresse gesendet.",
    "Votre facture est envoyée séparément à l'adresse e-mail indiquée.",
    "Su factura se envía aparte a la dirección de correo que indicó.",
  ],
  "{{tenantName}}: ödeme bildiriminiz onaylanmadı": [
    "{{tenantName}}: your payment notice was not approved",
    "{{tenantName}}: Ihre Zahlungsmeldung wurde nicht bestätigt",
    "{{tenantName}} : votre avis de paiement n'a pas été validé",
    "{{tenantName}}: su aviso de pago no se aprobó",
  ],
  "Ödeme bildiriminiz onaylanmadı": [
    "Your payment notice was not approved",
    "Ihre Zahlungsmeldung wurde nicht bestätigt",
    "Votre avis de paiement n'a pas été validé",
    "Su aviso de pago no se aprobó",
  ],
  "{{tenantName}} için {{code}} kodlu ödeme bildirimi onaylanmadı.": [
    "The payment notice {{code}} for {{tenantName}} was not approved.",
    "Die Zahlungsmeldung {{code}} für {{tenantName}} wurde nicht bestätigt.",
    "L'avis de paiement {{code}} pour {{tenantName}} n'a pas été validé.",
    "El aviso de pago {{code}} de {{tenantName}} no se aprobó.",
  ],
  "Gerekçe: {{reason}}": [
    "Reason: {{reason}}",
    "Begründung: {{reason}}",
    "Motif : {{reason}}",
    "Motivo: {{reason}}",
  ],
  "Bilgileri kontrol edip abonelik sayfasından yeniden bildirebilirsiniz.": [
    "Check the details and report it again from the subscription page.",
    "Prüfen Sie die Angaben und melden Sie die Zahlung auf der Abonnementseite erneut.",
    "Vérifiez les informations et signalez à nouveau le paiement depuis la page d'abonnement.",
    "Revise los datos y vuelva a avisar desde la página de suscripción.",
  ],
  "Yeniden bildir": ["Report again", "Erneut melden", "Signaler à nouveau", "Avisar de nuevo"],
  "Motivera faturanız: {{invoiceNo}}": [
    "Your Motivera invoice: {{invoiceNo}}",
    "Ihre Motivera-Rechnung: {{invoiceNo}}",
    "Votre facture Motivera : {{invoiceNo}}",
    "Su factura de Motivera: {{invoiceNo}}",
  ],
  "Faturanız ektedir": [
    "Your invoice is attached",
    "Ihre Rechnung liegt bei",
    "Votre facture est jointe",
    "Su factura va adjunta",
  ],
  "{{tenantName}} için düzenlenen {{invoiceNo}} numaralı faturayı bu e-postanın ekinde bulabilirsiniz.":
    [
      "Invoice {{invoiceNo}} for {{tenantName}} is attached to this e-mail.",
      "Die Rechnung {{invoiceNo}} für {{tenantName}} finden Sie im Anhang dieser E-Mail.",
      "La facture {{invoiceNo}} établie pour {{tenantName}} est jointe à cet e-mail.",
      "La factura {{invoiceNo}} de {{tenantName}} va adjunta a este correo.",
    ],
  "Abonelik sayfası": [
    "Subscription page",
    "Abonnementseite",
    "Page d'abonnement",
    "Página de suscripción",
  ],
  "Bu e-postayı firmanın fatura adresi olduğunuz için aldınız. Sorunuz varsa hello@motivera.app adresine yazın.":
    [
      "You received this because this is the company's invoice address. Questions? Write to hello@motivera.app.",
      "Sie erhalten diese E-Mail, weil dies die Rechnungsadresse der Firma ist. Fragen? Schreiben Sie an hello@motivera.app.",
      "Vous recevez cet e-mail car il s'agit de l'adresse de facturation de l'entreprise. Une question ? Écrivez à hello@motivera.app.",
      "Recibe este correo porque es la dirección de facturación de la empresa. ¿Dudas? Escriba a hello@motivera.app.",
    ],
  "Bildirimi görüntüle: {{billingUrl}}": [
    "View the notice: {{billingUrl}}",
    "Meldung ansehen: {{billingUrl}}",
    "Voir l'avis : {{billingUrl}}",
    "Ver el aviso: {{billingUrl}}",
  ],
  "Yeniden bildir: {{billingUrl}}": [
    "Report again: {{billingUrl}}",
    "Erneut melden: {{billingUrl}}",
    "Signaler à nouveau : {{billingUrl}}",
    "Avisar de nuevo: {{billingUrl}}",
  ],
  "Abonelik sayfası: {{billingUrl}}": [
    "Subscription page: {{billingUrl}}",
    "Abonnementseite: {{billingUrl}}",
    "Page d'abonnement : {{billingUrl}}",
    "Página de suscripción: {{billingUrl}}",
  ],
};

/** null: send the Turkish one. */
export function translatedContent(
  key: EmailTemplateKey,
  lang: string | null | undefined,
): EmailContent | null {
  const i = LANGS.indexOf(lang as (typeof LANGS)[number]);
  if (i < 0 || TURKISH_ONLY.has(key)) return null;
  const word = (s: string) => {
    const t = s.trim();
    return Object.hasOwn(MAIL_TEXTS, t) ? s.replace(t, () => MAIL_TEXTS[t]![i]!) : s;
  };
  const source = EMAIL_TEMPLATES[key];
  return {
    subject: word(source.subject),
    html: source.html
      .replace('<html lang="tr">', `<html lang="${lang}">`)
      .replace(/>([^<>]+)</g, (_, s: string) => `>${word(s)}<`),
    text: source.text.split("\n").map(word).join("\n"),
  };
}

const MONTHS = "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık".split(
  " ",
);

/** Values the system itself writes in Turkish; the rest is people's own words. */
const WRITTEN_BY_US = new Set([
  "endDate",
  "lockDate",
  "queueDate",
  "untilDate",
  "flowName",
  "subjectName",
]);

/** A date in words, or a stand-in for a missing name. */
export function translatedValue(name: string, value: string, lang: string) {
  if (!WRITTEN_BY_US.has(name)) return value;
  const date = /^(\d{1,2}) (\p{L}+) (\d{4})$/u.exec(value);
  const month = date ? MONTHS.indexOf(date[2]!) : -1;
  if (month >= 0)
    return new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(
      Date.UTC(Number(date![3]), month, Number(date![1])),
    );
  return value === "Talep" || value === "Bir çalışan" ? (STAND_INS[value]![lang] ?? value) : value;
}

const STAND_INS: Record<string, Record<string, string>> = {
  Talep: { en: "Request", de: "Antrag", fr: "Demande", es: "Solicitud" },
  "Bir çalışan": { en: "An employee", de: "Jemand", fr: "Un salarié", es: "Una persona" },
};
