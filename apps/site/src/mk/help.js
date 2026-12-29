// Text of the pricing, security and help pages. One row per sentence: tr, en, de, fr, es.
// Steps follow the panel's own menu names; claims follow features.ts and the trust centre.
export const ROWS = [];
const r = (...row) => (ROWS.push(row), row[0]);

export const UI = {
  home: r("Ana sayfa", "Home", "Startseite", "Accueil", "Inicio"),
  priceTitle: r(
    "Ne ödeyeceğinizi baştan bilin",
    "Know what you will pay up front",
    "Wissen Sie vorab, was Sie zahlen",
    "Sachez d'avance ce que vous paierez",
    "Sepa de antemano lo que pagará",
  ),
  priceLead: r(
    "Çalışan başına tek kalem, vergiler dahil. 14 gün boyunca bütün özellikler açık ve kart bilgisi istenmez.",
    "One price per employee, taxes included. All features are open for 14 days and no card is asked.",
    "Ein Preis pro Mitarbeitenden, inklusive Steuern. 14 Tage lang sind alle Funktionen offen, ohne Kartendaten.",
    "Un seul prix par salarié, taxes comprises. Toutes les fonctions sont ouvertes pendant 14 jours, sans carte bancaire.",
    "Un solo precio por empleado, impuestos incluidos. Todas las funciones están abiertas 14 días y no se pide tarjeta.",
  ),
  compare: r(
    "Paketleri satır satır karşılaştırın",
    "Compare the plans line by line",
    "Pakete Zeile für Zeile vergleichen",
    "Comparez les offres ligne par ligne",
    "Compare los planes línea por línea",
  ),
  feature: r("Özellik", "Feature", "Funktion", "Fonction", "Función"),
  included: r("Var", "Included", "Enthalten", "Inclus", "Incluido"),
  missing: r("Yok", "Not included", "Nicht enthalten", "Non inclus", "No incluido"),
  minSeats: r(
    "En az kişi",
    "Minimum seats",
    "Mindestanzahl Personen",
    "Nombre minimum de personnes",
    "Mínimo de personas",
  ),
  flowCount: r(
    "Onay akışı",
    "Approval flows",
    "Genehmigungsabläufe",
    "Circuits de validation",
    "Flujos de aprobación",
  ),
  unlimited: r("Sınırsız", "Unlimited", "Unbegrenzt", "Illimité", "Ilimitado"),
  storage: r("Depolama", "Storage", "Speicher", "Stockage", "Almacenamiento"),
  sms: r("Aylık SMS", "SMS per month", "SMS pro Monat", "SMS par mois", "SMS al mes"),
  priceFaq: r(
    "Ödeme hakkında",
    "About payment",
    "Zur Bezahlung",
    "Sur le paiement",
    "Sobre el pago",
  ),
  secTitle: r(
    "Verinizi nasıl koruduğumuz",
    "How we protect your data",
    "So schützen wir Ihre Daten",
    "Comment nous protégeons vos données",
    "Cómo protegemos sus datos",
  ),
  secLead: r(
    "Her firmanın verisi ayrıdır, hassas alanlar şifrelidir ve açılan her ücret bilgisi iz bırakır.",
    "Each company's data is separate, sensitive fields are encrypted and every salary view leaves a trace.",
    "Die Daten jeder Firma sind getrennt, sensible Felder sind verschlüsselt und jeder Blick auf Gehälter hinterlässt eine Spur.",
    "Les données de chaque entreprise sont séparées, les champs sensibles sont chiffrés et chaque consultation de salaire laisse une trace.",
    "Los datos de cada empresa están separados, los campos sensibles están cifrados y cada consulta de sueldo deja rastro.",
  ),
  measures: r(
    "Bugün uygulanan önlemler",
    "Measures in place today",
    "Heute umgesetzte Maßnahmen",
    "Mesures appliquées aujourd'hui",
    "Medidas aplicadas hoy",
  ),
  where: r(
    "Veriler nerede?",
    "Where is the data?",
    "Wo liegen die Daten?",
    "Où sont les données ?",
    "¿Dónde están los datos?",
  ),
  whereText: r(
    "Veritabanı ve dosyalar Almanya'da, Frankfurt'ta tutulur. Personel verilerinde veri sorumlusu firmanızdır, Motivera veri işleyendir.",
    "The database and files are kept in Frankfurt, Germany. Your company is the data controller for employee data and Motivera is the processor.",
    "Datenbank und Dateien liegen in Frankfurt am Main. Für Personaldaten ist Ihre Firma verantwortlich, Motivera ist Auftragsverarbeiter.",
    "La base de données et les fichiers sont hébergés à Francfort, en Allemagne. Votre entreprise est responsable du traitement et Motivera sous-traitant.",
    "La base de datos y los archivos se guardan en Fráncfort, Alemania. Su empresa es la responsable de los datos y Motivera la encargada.",
  ),
  trustCenter: r(
    "Güven merkezi: yaptıklarımız ve henüz yapmadıklarımız",
    "Trust center: what we do and what we do not do yet",
    "Trust Center: was wir tun und was noch fehlt",
    "Centre de confiance : ce que nous faisons et pas encore",
    "Centro de confianza: lo que hacemos y lo que aún no",
  ),
  report: r(
    "Güvenlik açığı bildirin",
    "Report a vulnerability",
    "Sicherheitslücke melden",
    "Signaler une faille",
    "Informar de una vulnerabilidad",
  ),
  helpTitle: r("Yardım merkezi", "Help center", "Hilfecenter", "Centre d'aide", "Centro de ayuda"),
  helpLead: r(
    "Panelde ve telefonda sık yapılan işler, sık sorulan sorular.",
    "Common tasks on the panel and the phone, and frequent questions.",
    "Häufige Aufgaben im Panel und auf dem Telefon sowie häufige Fragen.",
    "Les tâches courantes sur le panneau et le téléphone, et les questions fréquentes.",
    "Tareas habituales en el panel y el teléfono, y preguntas frecuentes.",
  ),
  search: r(
    "Ne yapmak istiyorsunuz?",
    "What do you want to do?",
    "Was möchten Sie tun?",
    "Que voulez-vous faire ?",
    "¿Qué quiere hacer?",
  ),
  all: r("Tümü", "All", "Alle", "Tout", "Todo"),
  none: r(
    "Aramanıza uyan yazı yok. Bize yazın, yanıtlayalım.",
    "Nothing matches your search. Write to us and we will answer.",
    "Keine Treffer. Schreiben Sie uns, wir antworten.",
    "Aucun résultat. Écrivez-nous, nous répondrons.",
    "No hay resultados. Escríbanos y le responderemos.",
  ),
  still: r(
    "Yanıtı bulamadınız mı?",
    "Did not find the answer?",
    "Keine Antwort gefunden?",
    "Pas trouvé la réponse ?",
    "¿No encontró la respuesta?",
  ),
  stillText: r(
    "Panelde sağ üstteki sohbetten destek kaydı açın ya da hello@motivera.app adresine yazın.",
    "Open a support request from the chat at the top right of the panel, or write to hello@motivera.app.",
    "Öffnen Sie oben rechts im Panel über den Chat eine Supportanfrage oder schreiben Sie an hello@motivera.app.",
    "Ouvrez une demande d'assistance depuis la messagerie en haut à droite du panneau, ou écrivez à hello@motivera.app.",
    "Abra una solicitud de soporte desde el chat arriba a la derecha del panel o escriba a hello@motivera.app.",
  ),
};

// [label, packages from the first one that has it] — 0 Başlangıç, 1 Profesyonel, 2 Kurumsal.
export const COMPARE = [
  [
    r(
      "Talep ve onay akışları",
      "Request and approval flows",
      "Antrags- und Genehmigungsabläufe",
      "Demandes et circuits de validation",
      "Solicitudes y flujos de aprobación",
    ),
    ["flows"],
    "Route",
  ],
  [
    r(
      "İzin yönetimi",
      "Leave management",
      "Urlaubsverwaltung",
      "Gestion des congés",
      "Gestión de vacaciones",
    ),
    ["leave"],
    "CalendarDays",
  ],
  [
    r(
      "Personel kartı ve belgeler",
      "Employee records and documents",
      "Personalakte und Dokumente",
      "Dossiers et documents du personnel",
      "Fichas y documentos del personal",
    ),
    ["hr_documents"],
    "FileText",
  ],
  [
    r(
      "Duyuru ve kutlamalar",
      "Announcements and celebrations",
      "Mitteilungen und Anlässe",
      "Annonces et célébrations",
      "Anuncios y celebraciones",
    ),
    ["announcements"],
    "Megaphone",
  ],
  [
    r(
      "Avans ve masraf",
      "Advances and expenses",
      "Vorschüsse und Spesen",
      "Avances et notes de frais",
      "Anticipos y gastos",
    ),
    ["advance", "expense"],
    "Wallet",
  ],
  [
    r(
      "Zimmet takibi",
      "Asset tracking",
      "Inventarverwaltung",
      "Suivi du matériel",
      "Control de equipos",
    ),
    ["assets"],
    "Blocks",
  ],
  [
    r(
      "Evrak kütüphanesi",
      "Document library",
      "Dokumentenbibliothek",
      "Bibliothèque de documents",
      "Biblioteca de documentos",
    ),
    ["documents"],
    "Blocks",
  ],
  [
    r(
      "İşe giriş ve çıkış listeleri",
      "Onboarding and offboarding lists",
      "Checklisten für Ein- und Austritt",
      "Listes d'arrivée et de départ",
      "Listas de alta y baja",
    ),
    ["hr_checklists"],
    "CheckCheck",
  ],
  [
    r(
      "Ücret ve banka bilgileri (şifreli)",
      "Salary and bank details (encrypted)",
      "Gehalts- und Bankdaten (verschlüsselt)",
      "Salaires et coordonnées bancaires (chiffrés)",
      "Sueldo y datos bancarios (cifrados)",
    ),
    ["hr_payroll"],
    "LockKeyhole",
  ],
  [
    r(
      "Firmaya özel personel alanları",
      "Custom employee fields",
      "Eigene Personalfelder",
      "Champs personnalisés",
      "Campos propios del personal",
    ),
    ["hr_fields"],
    "Blocks",
  ],
  [
    r("Ekip içi sohbet", "Team chat", "Team-Chat", "Messagerie d'équipe", "Chat de equipo"),
    ["chat"],
    "Megaphone",
  ],
  [r("Raporlar", "Reports", "Berichte", "Rapports", "Informes"), ["reports"], "ChartColumn"],
  [
    r(
      "Eğitim ve sertifika",
      "Training and certificates",
      "Schulungen und Zertifikate",
      "Formations et certificats",
      "Formación y certificados",
    ),
    ["training"],
    "GraduationCap",
  ],
  [
    r("Performans", "Performance", "Leistungsbeurteilung", "Évaluation", "Desempeño"),
    ["performance"],
    "Activity",
  ],
  [
    r(
      "Çalışan anketi",
      "Employee survey",
      "Mitarbeiterumfrage",
      "Enquête auprès des salariés",
      "Encuesta de empleados",
    ),
    ["survey"],
    "Activity",
  ],
  [
    r(
      "Disiplin kayıtları",
      "Disciplinary records",
      "Disziplinarvorgänge",
      "Dossiers disciplinaires",
      "Registros disciplinarios",
    ),
    ["hr_discipline"],
    "Gavel",
  ],
  [
    r(
      "Özel nitelikli veriler",
      "Special category data",
      "Besondere Datenkategorien",
      "Données sensibles",
      "Datos de categorías especiales",
    ),
    ["hr_special"],
    "LockKeyhole",
  ],
  [
    r("Firma API", "Company API", "Firmen-API", "API entreprise", "API de empresa"),
    ["api"],
    "Link2",
  ],
];

export const PRICE_FAQ = [
  [
    r(
      "Deneme bitince ne olur?",
      "What happens when the trial ends?",
      "Was passiert nach der Testphase?",
      "Que se passe-t-il après l'essai ?",
      "¿Qué pasa al terminar la prueba?",
    ),
    r(
      "Paket seçmezseniz hesap kilitlenir ve 30 gün bekler. Firma Sahibi bu sürede giriş yapıp ödeme yapabilir.",
      "If you choose no plan, the account is locked and kept for 30 days. The company owner can still sign in and pay during that time.",
      "Ohne Paketwahl wird das Konto gesperrt und 30 Tage aufbewahrt. Die Firmeninhaberin oder der Firmeninhaber kann sich in dieser Zeit anmelden und bezahlen.",
      "Sans choix d'offre, le compte est verrouillé et conservé 30 jours. Le propriétaire peut se connecter et payer pendant ce délai.",
      "Si no elige un plan, la cuenta se bloquea y se conserva 30 días. El propietario puede entrar y pagar en ese plazo.",
    ),
  ],
  [
    r(
      "Kişi sayım değişirse?",
      "What if my headcount changes?",
      "Was, wenn sich die Personenzahl ändert?",
      "Et si l'effectif change ?",
      "¿Y si cambia el número de personas?",
    ),
    r(
      "Artışta fark aylık ödemede sonraki faturaya, yıllık ödemede karta yansır. Azaltma yenileme döneminde başlar.",
      "For an increase, the difference goes to the next invoice on monthly billing and to the card on yearly billing. A decrease starts at renewal.",
      "Bei Zuwachs erscheint die Differenz monatlich auf der nächsten Rechnung, jährlich auf der Karte. Eine Verringerung gilt ab der Verlängerung.",
      "En cas de hausse, la différence figure sur la facture suivante en mensuel et est débitée en annuel. Une baisse prend effet au renouvellement.",
      "Si aumenta, la diferencia va a la siguiente factura en pago mensual y a la tarjeta en pago anual. La reducción empieza en la renovación.",
    ),
  ],
  [
    r(
      "Depolama ya da SMS sınırını aşarsam?",
      "What if I exceed the storage or SMS limit?",
      "Was, wenn ich Speicher- oder SMS-Grenze überschreite?",
      "Et si je dépasse le stockage ou les SMS ?",
      "¿Y si supero el almacenamiento o los SMS?",
    ),
    r(
      "Hiçbir şey engellenmez. Firma Sahibine uyarı gider.",
      "Nothing is blocked. The company owner gets a warning.",
      "Nichts wird blockiert. Die Firmeninhaberin oder der Firmeninhaber erhält einen Hinweis.",
      "Rien n'est bloqué. Le propriétaire reçoit un avertissement.",
      "No se bloquea nada. El propietario recibe un aviso.",
    ),
  ],
  [
    r(
      "Ödemeyi kim alır, fatura nereden gelir?",
      "Who takes the payment and sends the invoice?",
      "Wer kassiert und stellt die Rechnung?",
      "Qui encaisse et envoie la facture ?",
      "¿Quién cobra y envía la factura?",
    ),
    r(
      "Ödeme Polar üzerinden alınır; sipariş onayı ve fatura, fatura e-postanıza gönderilir.",
      "Payment is taken through Polar; the order confirmation and invoice go to your billing e-mail.",
      "Die Zahlung läuft über Polar; Bestellbestätigung und Rechnung gehen an Ihre Rechnungs-E-Mail.",
      "Le paiement passe par Polar ; la confirmation et la facture sont envoyées à votre adresse de facturation.",
      "El pago se hace a través de Polar; la confirmación y la factura llegan a su correo de facturación.",
    ),
  ],
];

export const MEASURES = [
  [
    "Blocks",
    r(
      "Firmaların ayrılması",
      "Separation of companies",
      "Trennung der Firmen",
      "Séparation des entreprises",
      "Separación de empresas",
    ),
    r(
      "Veritabanında satır düzeyinde güvenlik kuralı; bir firmanın diğerini okuyamadığı otomatik testlerle denetlenir.",
      "Row-level security in the database; automated tests check that one company cannot read another.",
      "Zeilenbasierte Sicherheit in der Datenbank; automatische Tests prüfen, dass keine Firma eine andere lesen kann.",
      "Sécurité au niveau des lignes ; des tests automatiques vérifient qu'une entreprise ne peut en lire une autre.",
      "Seguridad a nivel de fila; pruebas automáticas comprueban que una empresa no pueda leer otra.",
    ),
  ],
  [
    "UserRound",
    r("Yetki", "Permissions", "Berechtigungen", "Droits d'accès", "Permisos"),
    r(
      "Rol, işlem ve alan düzeyinde. Kişi yalnızca rolünün izin verdiğini görür.",
      "By role, action and field. A person sees only what the role allows.",
      "Nach Rolle, Aktion und Feld. Jede Person sieht nur, was die Rolle erlaubt.",
      "Par rôle, action et champ. Chacun ne voit que ce que son rôle autorise.",
      "Por rol, acción y campo. Cada persona ve solo lo que su rol permite.",
    ),
  ],
  [
    "LockKeyhole",
    r(
      "Şifreli alanlar",
      "Encrypted fields",
      "Verschlüsselte Felder",
      "Champs chiffrés",
      "Campos cifrados",
    ),
    r(
      "TCKN, IBAN, maaş ve özel nitelikli veriler firma başına ayrı anahtarla AES-256 ile saklanır.",
      "ID number, IBAN, salary and special category data are stored with AES-256 under a separate key per company.",
      "Ausweisnummer, IBAN, Gehalt und besondere Daten werden je Firma mit eigenem Schlüssel per AES-256 gespeichert.",
      "Numéro d'identité, IBAN, salaire et données sensibles sont chiffrés en AES-256 avec une clé par entreprise.",
      "El número de identidad, el IBAN, el sueldo y los datos especiales se guardan con AES-256 y una clave por empresa.",
    ),
  ],
  [
    "Eye",
    r("Denetim kaydı", "Audit log", "Prüfprotokoll", "Journal d'audit", "Registro de auditoría"),
    r(
      "Şifreli bir ücret ya da banka alanı açıldığında, değeri yazılmadan kayda geçer.",
      "Opening an encrypted salary or bank field is logged, without the value.",
      "Das Öffnen eines verschlüsselten Gehalts- oder Bankfelds wird ohne den Wert protokolliert.",
      "L'ouverture d'un champ chiffré de salaire ou de banque est consignée, sans la valeur.",
      "Abrir un campo cifrado de sueldo o banco queda registrado, sin el valor.",
    ),
  ],
  [
    "MessageSquareText",
    r(
      "Destek erişimi",
      "Support access",
      "Supportzugriff",
      "Accès du support",
      "Acceso del soporte",
    ),
    r(
      "Yalnızca siz süreli izin verirseniz, en çok 1 saat; kimlik, ücret, sağlık ve disiplin bilgileri kapalıdır.",
      "Only if you grant timed permission, for at most 1 hour; identity, salary, health and disciplinary data stay closed.",
      "Nur mit Ihrer befristeten Freigabe, höchstens 1 Stunde; Ausweis-, Gehalts-, Gesundheits- und Disziplinardaten bleiben gesperrt.",
      "Uniquement avec votre autorisation temporaire, 1 heure au plus ; identité, salaire, santé et discipline restent fermés.",
      "Solo si usted lo autoriza por un tiempo, 1 hora como máximo; identidad, sueldo, salud y disciplina quedan cerrados.",
    ),
  ],
  [
    "ShieldCheck",
    r(
      "Giriş güvenliği",
      "Sign-in security",
      "Anmeldesicherheit",
      "Sécurité de connexion",
      "Seguridad de acceso",
    ),
    r(
      "Bağlantı şifrelidir, tekrarlanan hatalı girişte hesap kilitlenir, formlarda bot koruması vardır.",
      "The connection is encrypted, repeated failed sign-ins lock the account and forms have bot protection.",
      "Die Verbindung ist verschlüsselt, wiederholte Fehlversuche sperren das Konto, Formulare haben Bot-Schutz.",
      "La connexion est chiffrée, les échecs répétés verrouillent le compte et les formulaires sont protégés des robots.",
      "La conexión está cifrada, los intentos fallidos repetidos bloquean la cuenta y los formularios tienen protección antibots.",
    ),
  ],
  [
    "CloudDownload",
    r(
      "Verinizin kopyası",
      "A copy of your data",
      "Kopie Ihrer Daten",
      "Copie de vos données",
      "Copia de sus datos",
    ),
    r(
      "Firma Sahibi şifresini yeniden yazarak indirir; her indirme kayda geçer.",
      "The company owner downloads it after re-entering the password; every download is logged.",
      "Die Firmeninhaberin oder der Firmeninhaber lädt sie nach erneuter Passworteingabe herunter; jeder Download wird protokolliert.",
      "Le propriétaire la télécharge après avoir ressaisi son mot de passe ; chaque téléchargement est consigné.",
      "El propietario la descarga tras volver a escribir su contraseña; cada descarga queda registrada.",
    ),
  ],
  [
    "FileText",
    r("Silme", "Deletion", "Löschung", "Suppression", "Eliminación"),
    r(
      "Kilitli dönem bitince, Motivera ekibinin onayıyla kayıtlar, şifreleme anahtarı ve dosyalar silinir; yedekler kendi süreleri dolunca silinir.",
      "After the locked period, the Motivera team approves and records, encryption key and files are deleted; backups expire on their own schedule.",
      "Nach der Sperrzeit werden Datensätze, Schlüssel und Dateien mit Freigabe des Motivera-Teams gelöscht; Sicherungen laufen nach eigener Frist aus.",
      "Après la période de blocage, les données, la clé et les fichiers sont supprimés après validation de l'équipe Motivera ; les sauvegardes expirent à leur échéance.",
      "Tras el periodo de bloqueo, con la aprobación del equipo de Motivera, se borran los registros, la clave y los archivos; las copias caducan según su plazo.",
    ),
  ],
];

const q = (question, answer) => [question, answer];
export const HELP = [
  [
    r("Başlangıç", "Getting started", "Erste Schritte", "Premiers pas", "Primeros pasos"),
    "Route",
    [
      q(
        r(
          "Firmamı nasıl açarım?",
          "How do I open my company?",
          "Wie lege ich meine Firma an?",
          "Comment créer mon entreprise ?",
          "¿Cómo creo mi empresa?",
        ),
        r(
          "panel.motivera.app/kayit adresinde formu doldurun ve e-postanızı doğrulayın. 14 günlük deneme kart istemeden başlar.",
          "Fill in the form at panel.motivera.app/kayit and verify your e-mail. The 14-day trial starts without a card.",
          "Füllen Sie das Formular unter panel.motivera.app/kayit aus und bestätigen Sie Ihre E-Mail. Die 14-tägige Testphase startet ohne Karte.",
          "Remplissez le formulaire sur panel.motivera.app/kayit et vérifiez votre e-mail. L'essai de 14 jours commence sans carte.",
          "Rellene el formulario en panel.motivera.app/kayit y verifique su correo. La prueba de 14 días empieza sin tarjeta.",
        ),
      ),
      q(
        r(
          "Personel listemi nasıl aktarırım?",
          "How do I import my employee list?",
          "Wie importiere ich meine Personalliste?",
          "Comment importer ma liste du personnel ?",
          "¿Cómo importo mi lista de personal?",
        ),
        r(
          "Personel sayfasında Excel'den aktar'ı seçin. Hatalı satırlar önizlemede ayrı gösterilir.",
          "On the Employees page choose Import from Excel. Faulty rows are shown separately in the preview.",
          "Wählen Sie auf der Seite Mitarbeitende den Excel-Import. Fehlerhafte Zeilen werden in der Vorschau getrennt angezeigt.",
          "Sur la page Salariés, choisissez l'import Excel. Les lignes en erreur sont isolées dans l'aperçu.",
          "En la página Empleados elija importar desde Excel. Las filas con errores se muestran aparte en la vista previa.",
        ),
      ),
      q(
        r(
          "Organizasyon şemasını nasıl kurarım?",
          "How do I build the organisation chart?",
          "Wie baue ich das Organigramm auf?",
          "Comment construire l'organigramme ?",
          "¿Cómo creo el organigrama?",
        ),
        r(
          "Organizasyon sayfasında departmanları ve görevleri ekleyin, sonra kimin kime bağlı olduğunu belirleyin.",
          "On the Organisation page add departments and positions, then set who reports to whom.",
          "Legen Sie auf der Organisationsseite Abteilungen und Stellen an und bestimmen Sie, wer an wen berichtet.",
          "Sur la page Organisation, ajoutez services et postes, puis indiquez les rattachements.",
          "En la página Organización añada departamentos y puestos y defina quién depende de quién.",
        ),
      ),
    ],
  ],
  [
    r(
      "Giriş ve hesap",
      "Sign-in and account",
      "Anmeldung und Konto",
      "Connexion et compte",
      "Acceso y cuenta",
    ),
    "UserRound",
    [
      q(
        r(
          "Panele ve telefona nasıl girilir?",
          "How do I sign in on the panel and the phone?",
          "Wie melde ich mich im Panel und auf dem Telefon an?",
          "Comment me connecter au panneau et au téléphone ?",
          "¿Cómo entro en el panel y en el teléfono?",
        ),
        r(
          "Panele e-posta ve şifreyle, mobile telefon numarası ve şifreyle girilir. Mobilde ilk girişte SMS ile kod gelir.",
          "The panel uses e-mail and password, the app uses phone number and password. On the first app sign-in a code arrives by SMS.",
          "Im Panel mit E-Mail und Passwort, in der App mit Telefonnummer und Passwort. Beim ersten App-Login kommt ein Code per SMS.",
          "Le panneau utilise e-mail et mot de passe, l'application le numéro et le mot de passe. À la première connexion, un code arrive par SMS.",
          "El panel usa correo y contraseña; la app, teléfono y contraseña. En el primer acceso a la app llega un código por SMS.",
        ),
      ),
      q(
        r(
          "Şifremi unuttum, ne yapmalıyım?",
          "I forgot my password, what should I do?",
          "Passwort vergessen, was tun?",
          "Mot de passe oublié, que faire ?",
          "Olvidé mi contraseña, ¿qué hago?",
        ),
        r(
          "Giriş ekranındaki Şifremi unuttum bağlantısını kullanın. Panelde e-posta, mobilde SMS kodu gönderilir.",
          "Use Forgot password on the sign-in screen. The panel sends an e-mail, the app sends an SMS code.",
          "Nutzen Sie Passwort vergessen auf dem Anmeldebildschirm. Im Panel kommt eine E-Mail, in der App ein SMS-Code.",
          "Utilisez Mot de passe oublié sur l'écran de connexion. Le panneau envoie un e-mail, l'application un code SMS.",
          "Use He olvidado mi contraseña en la pantalla de acceso. El panel envía un correo y la app un código SMS.",
        ),
      ),
      q(
        r(
          "Dili nasıl değiştiririm?",
          "How do I change the language?",
          "Wie ändere ich die Sprache?",
          "Comment changer la langue ?",
          "¿Cómo cambio el idioma?",
        ),
        r(
          "Giriş ekranındaki ya da Profilim sayfasındaki dil kutusundan seçin. Seçim hesabınıza kaydedilir.",
          "Pick it in the language box on the sign-in screen or on My profile. The choice is saved to your account.",
          "Wählen Sie sie im Sprachfeld auf dem Anmeldebildschirm oder unter Mein Profil. Die Wahl wird im Konto gespeichert.",
          "Choisissez-la dans la liste des langues à la connexion ou dans Mon profil. Le choix est enregistré.",
          "Elíjalo en la lista de idiomas al acceder o en Mi perfil. La elección se guarda en su cuenta.",
        ),
      ),
      q(
        r(
          "Hesabımı nasıl silerim?",
          "How do I delete my account?",
          "Wie lösche ich mein Konto?",
          "Comment supprimer mon compte ?",
          "¿Cómo elimino mi cuenta?",
        ),
        r(
          "Panelde Profilim sayfasından, mobilde Hesabımı sil ekranından. Silme 7 gün sonra yapılır; bu sürede vazgeçebilirsiniz.",
          "From My profile on the panel or the Delete my account screen in the app. It happens after 7 days and you can cancel until then.",
          "Im Panel unter Mein Profil, in der App über Konto löschen. Die Löschung erfolgt nach 7 Tagen und ist bis dahin widerrufbar.",
          "Depuis Mon profil sur le panneau ou Supprimer mon compte dans l'application. Elle a lieu après 7 jours, annulable d'ici là.",
          "Desde Mi perfil en el panel o Eliminar mi cuenta en la app. Se realiza a los 7 días y puede anularla antes.",
        ),
      ),
    ],
  ],
  [
    r(
      "Talep ve onay",
      "Requests and approvals",
      "Anträge und Genehmigungen",
      "Demandes et validations",
      "Solicitudes y aprobaciones",
    ),
    "CheckCheck",
    [
      q(
        r(
          "Onay akışını nasıl kurarım?",
          "How do I set up an approval flow?",
          "Wie richte ich einen Genehmigungsablauf ein?",
          "Comment créer un circuit de validation ?",
          "¿Cómo creo un flujo de aprobación?",
        ),
        r(
          "Akışlar sayfasında hazır bir şablonu açın, adımları yönetmeliğinize göre değiştirip yayınlayın.",
          "On the Flows page open a ready template, adjust the steps to your policy and publish.",
          "Öffnen Sie auf der Seite Abläufe eine Vorlage, passen Sie die Schritte an Ihre Richtlinie an und veröffentlichen Sie.",
          "Sur la page Circuits, ouvrez un modèle, adaptez les étapes à votre règlement et publiez.",
          "En la página de flujos abra una plantilla, adapte los pasos a su normativa y publique.",
        ),
      ),
      q(
        r(
          "Bana gelen onaylar nerede?",
          "Where are the approvals waiting for me?",
          "Wo sind die Genehmigungen für mich?",
          "Où sont les validations qui m'attendent ?",
          "¿Dónde están mis aprobaciones pendientes?",
        ),
        r(
          "Onay kutusu sayfasında ve telefonunuzda. Reddederken gerekçe yazarsınız; geçmiş talepte görünür.",
          "In the Approval inbox and on your phone. When you reject you give a reason; the history stays on the request.",
          "Auf der Seite Genehmigungen und auf dem Telefon. Bei Ablehnung geben Sie einen Grund an; der Verlauf bleibt am Antrag.",
          "Dans la Boîte de validation et sur votre téléphone. Un refus demande un motif ; l'historique reste sur la demande.",
          "En la Bandeja de aprobación y en el teléfono. Al rechazar indica el motivo; el historial queda en la solicitud.",
        ),
      ),
      q(
        r(
          "İzin bakiyesi nasıl hesaplanır?",
          "How is the leave balance calculated?",
          "Wie wird der Urlaubssaldo berechnet?",
          "Comment le solde de congés est-il calculé ?",
          "¿Cómo se calcula el saldo de vacaciones?",
        ),
        r(
          "İşe giriş yıl dönümünde hak ediş işlenir, resmî tatiller izinden sayılmaz. Gün sayıları kanuni alt sınırın altına inmez.",
          "Entitlement is added on the hiring anniversary and public holidays do not count as leave. Days never fall below the legal minimum.",
          "Der Anspruch entsteht am Eintrittsjahrestag, Feiertage zählen nicht als Urlaub. Die Tage unterschreiten nie das gesetzliche Minimum.",
          "Les droits sont acquis à la date anniversaire d'embauche et les jours fériés ne comptent pas. Jamais moins que le minimum légal.",
          "El derecho se genera en el aniversario de ingreso y los festivos no cuentan. Los días nunca bajan del mínimo legal.",
        ),
      ),
    ],
  ],
  [
    r(
      "Duyuru, evrak ve zimmet",
      "Announcements, documents and assets",
      "Mitteilungen, Dokumente und Inventar",
      "Annonces, documents et matériel",
      "Anuncios, documentos y equipos",
    ),
    "Megaphone",
    [
      q(
        r(
          "Duyurunun okunduğunu nasıl görürüm?",
          "How do I see who read an announcement?",
          "Wie sehe ich, wer eine Mitteilung gelesen hat?",
          "Comment voir qui a lu une annonce ?",
          "¿Cómo veo quién leyó un anuncio?",
        ),
        r(
          "Duyurular sayfasında duyuruyu açın; okundu raporunda okuyanlar ve bekleyenler listelenir.",
          "Open the announcement on the Announcements page; the read report lists who has read it and who has not.",
          "Öffnen Sie die Mitteilung; der Lesebericht zeigt, wer gelesen hat und wer noch nicht.",
          "Ouvrez l'annonce ; le rapport de lecture liste ceux qui l'ont lue et les autres.",
          "Abra el anuncio; el informe de lectura muestra quién lo leyó y quién falta.",
        ),
      ),
      q(
        r(
          "Zimmet teslimini nasıl onaylatırım?",
          "How do I get an asset handover confirmed?",
          "Wie lasse ich eine Inventarübergabe bestätigen?",
          "Comment faire confirmer une remise de matériel ?",
          "¿Cómo confirmo la entrega de un equipo?",
        ),
        r(
          "Zimmet sayfasında kalemi kişiye atayın. Kişi teslimi onaylar; tutanak yazdırılıp PDF olarak kaydedilebilir.",
          "Assign the item to a person on the Assets page. The person confirms receipt; the handover record can be printed or saved as PDF.",
          "Weisen Sie den Gegenstand einer Person zu. Sie bestätigt den Empfang; das Protokoll lässt sich drucken oder als PDF speichern.",
          "Attribuez l'article à la personne. Elle confirme la réception ; le procès-verbal s'imprime ou s'enregistre en PDF.",
          "Asigne el artículo a la persona. Ella confirma la recepción; el acta se puede imprimir o guardar en PDF.",
        ),
      ),
    ],
  ],
  [
    r(
      "Yönetim ve abonelik",
      "Administration and billing",
      "Verwaltung und Abonnement",
      "Administration et abonnement",
      "Administración y suscripción",
    ),
    "LockKeyhole",
    [
      q(
        r(
          "Birine panel yetkisi nasıl veririm?",
          "How do I give someone panel access?",
          "Wie gebe ich jemandem Panelzugriff?",
          "Comment donner accès au panneau ?",
          "¿Cómo doy acceso al panel?",
        ),
        r(
          "Roller ve yetkiler sayfasında rol oluşturun, panel erişimini açın ve rolü kişiye verin.",
          "Create a role on Roles and permissions, turn on panel access and assign the role.",
          "Legen Sie unter Rollen und Rechte eine Rolle an, aktivieren Sie den Panelzugriff und weisen Sie sie zu.",
          "Créez un rôle dans Rôles et droits, activez l'accès au panneau et attribuez-le.",
          "Cree un rol en Roles y permisos, active el acceso al panel y asígnelo.",
        ),
      ),
      q(
        r(
          "Aboneliği nereden yönetirim?",
          "Where do I manage the subscription?",
          "Wo verwalte ich das Abonnement?",
          "Où gérer l'abonnement ?",
          "¿Dónde gestiono la suscripción?",
        ),
        r(
          "Firma Sahibi, Abonelik sayfasından paketi ve kişi sayısını seçer; faturalara oradaki yönetim bağlantısından ulaşır.",
          "The company owner picks the plan and seats on the Subscription page and reaches invoices through the management link there.",
          "Die Firmeninhaberin oder der Firmeninhaber wählt dort Paket und Personenzahl und erreicht über den Verwaltungslink die Rechnungen.",
          "Le propriétaire choisit l'offre et l'effectif sur la page Abonnement et y trouve le lien vers les factures.",
          "El propietario elige plan y personas en la página Suscripción y desde allí accede a las facturas.",
        ),
      ),
      q(
        r(
          "Destek ekibine paneli nasıl açarım?",
          "How do I let support into my panel?",
          "Wie gebe ich dem Support Zugriff?",
          "Comment ouvrir le panneau au support ?",
          "¿Cómo doy acceso al soporte?",
        ),
        r(
          "Destek erişimi sayfasından süreli izin verin. Kimin girdiğini ve ne yaptığını aynı yerde görürsünüz.",
          "Grant timed permission on the Support access page. You see there who entered and what they did.",
          "Erteilen Sie unter Supportzugriff eine befristete Freigabe. Dort sehen Sie, wer was getan hat.",
          "Accordez une autorisation temporaire dans Accès du support. Vous y voyez qui est entré et ce qui a été fait.",
          "Dé un permiso temporal en Acceso de soporte. Allí verá quién entró y qué hizo.",
        ),
      ),
    ],
  ],
];
