/**
 * Texts the server writes itself, in the reader's language. The Turkish text is the key; a missing
 * one does not type-check. The language is always passed in: requests share this process.
 */
const LANGS = ["en", "de", "fr", "es"] as const;

/** [en, de, fr, es] */
const TEXTS = {
  "Onayınız bekleniyor": [
    "Your approval is needed",
    "Ihre Genehmigung wird benötigt",
    "Votre validation est attendue",
    "Se necesita su aprobación",
  ],
  "Onay süreniz dolmak üzere": [
    "Your approval time is running out",
    "Ihre Genehmigungsfrist läuft bald ab",
    "Votre délai de validation expire bientôt",
    "Su plazo de aprobación está por vencer",
  ],
  "Onayınız hatırlatılıyor": [
    "A reminder about your approval",
    "Erinnerung an Ihre Genehmigung",
    "Rappel de validation",
    "Recordatorio de su aprobación",
  ],
  "Bir talepte yeni mesaj var": [
    "New message on a request",
    "Neue Nachricht zu einem Antrag",
    "Nouveau message sur une demande",
    "Nuevo mensaje en una solicitud",
  ],
  "Onay size devredildi": [
    "An approval was passed to you",
    "Eine Genehmigung wurde an Sie übergeben",
    "Une validation vous a été transmise",
    "Se le ha transferido una aprobación",
  ],
  "önceki onaylayıcı süresinde karar vermedi": [
    "the previous approver did not decide in time",
    "die vorherige Person hat nicht rechtzeitig entschieden",
    "le précédent valideur n'a pas décidé à temps",
    "la persona anterior no decidió a tiempo",
  ],
  "Talebiniz onaylandı": [
    "Your request was approved",
    "Ihr Antrag wurde genehmigt",
    "Votre demande a été approuvée",
    "Su solicitud fue aprobada",
  ],
  "Talebiniz reddedildi": [
    "Your request was rejected",
    "Ihr Antrag wurde abgelehnt",
    "Votre demande a été refusée",
    "Su solicitud fue rechazada",
  ],
  "Talebiniz şartlara uymuyor": [
    "Your request does not meet the conditions",
    "Ihr Antrag erfüllt die Bedingungen nicht",
    "Votre demande ne remplit pas les conditions",
    "Su solicitud no cumple las condiciones",
  ],
  "istisna isteyebilir ya da vazgeçebilirsiniz": [
    "you can ask for an exception or withdraw",
    "Sie können eine Ausnahme beantragen oder zurückziehen",
    "vous pouvez demander une dérogation ou renoncer",
    "puede pedir una excepción o desistir",
  ],
  "şartlar sağlanmadı": [
    "the conditions were not met",
    "die Bedingungen wurden nicht erfüllt",
    "les conditions ne sont pas remplies",
    "no se cumplen las condiciones",
  ],
  "Bir taleple ilgili mesaj var": [
    "There is a message about a request",
    "Es gibt eine Nachricht zu einem Antrag",
    "Un message concerne une demande",
    "Hay un mensaje sobre una solicitud",
  ],
  "Talebinizle ilgili mesaj var": [
    "There is a message about your request",
    "Es gibt eine Nachricht zu Ihrem Antrag",
    "Un message concerne votre demande",
    "Hay un mensaje sobre su solicitud",
  ],
  "mesajı uygulamada okuyun": [
    "read the message in the app",
    "lesen Sie die Nachricht in der App",
    "lisez le message dans l'application",
    "lea el mensaje en la aplicación",
  ],
  "Yeni mesajınız var": [
    "You have a new message",
    "Sie haben eine neue Nachricht",
    "Vous avez un nouveau message",
    "Tiene un mensaje nuevo",
  ],
  "Mesajı uygulamada okuyun": [
    "Read the message in the app",
    "Lesen Sie die Nachricht in der App",
    "Lisez le message dans l'application",
    "Lea el mensaje en la aplicación",
  ],
  "Talebiniz tamamlandı": [
    "Your request is complete",
    "Ihr Antrag ist abgeschlossen",
    "Votre demande est terminée",
    "Su solicitud se ha completado",
  ],
  "Onayınızı bekleyen talep geri çekildi": [
    "A request awaiting your approval was withdrawn",
    "Ein Antrag zu Ihrer Genehmigung wurde zurückgezogen",
    "Une demande à valider a été retirée",
    "Se retiró una solicitud pendiente de su aprobación",
  ],
  "Yeni tebrikleriniz var": [
    "You have new congratulations",
    "Sie haben neue Glückwünsche",
    "Vous avez de nouvelles félicitations",
    "Tiene nuevas felicitaciones",
  ],
  "Uygulamada okuyabilirsiniz": [
    "You can read them in the app",
    "Sie können sie in der App lesen",
    "Vous pouvez les lire dans l'application",
    "Puede leerlas en la aplicación",
  ],
  "Hesap silme talebi": [
    "Account deletion request",
    "Antrag auf Kontolöschung",
    "Demande de suppression de compte",
    "Solicitud de eliminación de cuenta",
  ],
  "Bir çalışan Motivera hesabını siliyor": [
    "An employee is deleting their Motivera account",
    "Jemand aus der Belegschaft löscht sein Motivera-Konto",
    "Un salarié supprime son compte Motivera",
    "Una persona de la plantilla está eliminando su cuenta de Motivera",
  ],
  "Firma sahipliği size devredilmek isteniyor": [
    "Company ownership is being offered to you",
    "Ihnen soll die Firmeninhaberschaft übertragen werden",
    "On souhaite vous transférer la propriété de l'entreprise",
    "Quieren transferirle la titularidad de la empresa",
  ],
  "Web panelinde Firma profili sayfasından yanıtlayabilirsiniz": [
    "Answer on the Company profile page in the web panel",
    "Antworten Sie im Webportal auf der Seite Firmenprofil",
    "Répondez sur la page Profil de l'entreprise de l'espace web",
    "Responda en la página Perfil de la empresa del panel web",
  ],
  "Sahiplik devri kabul edilmedi": [
    "The ownership transfer was not accepted",
    "Die Übertragung der Inhaberschaft wurde nicht angenommen",
    "Le transfert de propriété n'a pas été accepté",
    "No se aceptó el traspaso de titularidad",
  ],
  "Firmanın sahibi sizsiniz": [
    "You are still the owner of the company",
    "Sie bleiben Inhaber der Firma",
    "Vous restez propriétaire de l'entreprise",
    "Usted sigue siendo titular de la empresa",
  ],
  "Firma sahibi değişti": [
    "The company owner changed",
    "Die Firmeninhaberschaft hat gewechselt",
    "Le propriétaire de l'entreprise a changé",
    "Cambió el titular de la empresa",
  ],
  "Sahiplik devri tamamlandı": [
    "The ownership transfer is complete",
    "Die Übertragung ist abgeschlossen",
    "Le transfert de propriété est terminé",
    "El traspaso de titularidad se ha completado",
  ],
  "Bir akış durdu": [
    "A flow has stopped",
    "Ein Ablauf wurde angehalten",
    "Un circuit s'est arrêté",
    "Un flujo se ha detenido",
  ],
  "kontrol etmeniz gerekiyor": [
    "you need to check it",
    "Sie müssen ihn prüfen",
    "vous devez le vérifier",
    "debe revisarlo",
  ],
  "Yeni duyuru": ["New announcement", "Neue Mitteilung", "Nouvelle annonce", "Nuevo anuncio"],
  "Evrakın geçerlilik süresini kontrol edin": [
    "Check the document's validity date",
    "Prüfen Sie die Gültigkeit des Dokuments",
    "Vérifiez la validité du document",
    "Revise la vigencia del documento",
  ],
  "Okumanız gereken evrak (hatırlatma)": [
    "A document to read (reminder)",
    "Ein Dokument zum Lesen (Erinnerung)",
    "Document à lire (rappel)",
    "Documento por leer (recordatorio)",
  ],
  "Size yeni görev atandı": [
    "You have been given a new task",
    "Ihnen wurde eine neue Aufgabe zugewiesen",
    "Une nouvelle tâche vous a été attribuée",
    "Se le ha asignado una tarea nueva",
  ],
  "Sizden bir işlem bekleniyor": [
    "An action is expected from you",
    "Von Ihnen wird eine Aktion erwartet",
    "Une action de votre part est attendue",
    "Se espera una acción por su parte",
  ],
  "Ayrıntı uygulamada": [
    "Details in the app",
    "Details in der App",
    "Détails dans l'application",
    "Detalles en la aplicación",
  ],
  "Bir görev sizi bekliyor": [
    "A task is waiting for you",
    "Eine Aufgabe wartet auf Sie",
    "Une tâche vous attend",
    "Una tarea le espera",
  ],
  "Süre dolmadan yanıtlayın": [
    "Answer before the time runs out",
    "Antworten Sie vor Fristende",
    "Répondez avant l'échéance",
    "Responda antes de que venza el plazo",
  ],
  "Geciken görevleriniz var": [
    "You have overdue tasks",
    "Sie haben überfällige Aufgaben",
    "Vous avez des tâches en retard",
    "Tiene tareas atrasadas",
  ],
  "Bir süreç görevine yorum yazıldı": [
    "A comment was added to a checklist task",
    "Eine Aufgabe wurde kommentiert",
    "Un commentaire a été ajouté à une tâche",
    "Se comentó una tarea de proceso",
  ],
  "Raporunuz hazır": [
    "Your report is ready",
    "Ihr Bericht ist fertig",
    "Votre rapport est prêt",
    "Su informe está listo",
  ],
  "Panelde Raporlar sayfasından açabilirsiniz": [
    "Open it on the Reports page in the panel",
    "Öffnen Sie ihn im Portal auf der Seite Berichte",
    "Ouvrez-le sur la page Rapports de l'espace",
    "Ábralo en la página Informes del panel",
  ],
  "Destek ekibi panelinize girdi": [
    "The support team entered your panel",
    "Das Support-Team hat Ihr Portal geöffnet",
    "L'équipe d'assistance est entrée dans votre espace",
    "El equipo de soporte entró en su panel",
  ],
  "Ne yapıldığını panelde Destek erişimi sayfasından görebilirsiniz": [
    "See what was done on the Support access page in the panel",
    "Was getan wurde, sehen Sie im Portal unter Supportzugriff",
    "Consultez la page Accès de l'assistance de l'espace",
    "Vea lo que se hizo en la página Acceso de soporte del panel",
  ],
  "Okumanız gereken evrak": [
    "A document to read",
    "Ein Dokument zum Lesen",
    "Document à lire",
    "Documento por leer",
  ],
  "Onayınızı bekleyen bir yönetmelik var": [
    "A policy is waiting for your confirmation",
    "Eine Richtlinie wartet auf Ihre Bestätigung",
    "Un règlement attend votre confirmation",
    "Un reglamento espera su confirmación",
  ],
  "Yönetmeliği gözden geçirme zamanı": [
    "Time to review a policy",
    "Zeit, eine Richtlinie zu überprüfen",
    "Il est temps de réviser un règlement",
    "Es hora de revisar un reglamento",
  ],
  "Yönetmelik yayınlandı": [
    "A policy was published",
    "Eine Richtlinie wurde veröffentlicht",
    "Un règlement a été publié",
    "Se publicó un reglamento",
  ],
  "Seyahat avansı kapatılmayı bekliyor": [
    "A travel advance is waiting to be settled",
    "Ein Reisevorschuss wartet auf Abrechnung",
    "Une avance de voyage attend d'être clôturée",
    "Un anticipo de viaje espera liquidación",
  ],
  "Avans ödemesi bekliyor": [
    "An advance payment is waiting",
    "Eine Vorschusszahlung steht aus",
    "Une avance attend d'être payée",
    "Hay un anticipo pendiente de pago",
  ],
  "Ayrıntı panelde": [
    "Details in the panel",
    "Details im Portal",
    "Détails dans l'espace web",
    "Detalles en el panel",
  ],
  "Performans döneminde yeni aşama": [
    "A new stage in the performance period",
    "Neue Phase im Beurteilungszeitraum",
    "Nouvelle étape de la campagne d'évaluation",
    "Nueva fase del periodo de evaluación",
  ],
  "Anket yanıtınızı bekliyor": [
    "A survey is waiting for your answer",
    "Eine Umfrage wartet auf Ihre Antwort",
    "Une enquête attend votre réponse",
    "Una encuesta espera su respuesta",
  ],
  "Yanıtınızı bekleyen bir anket var": [
    "A survey is waiting for your answer",
    "Eine Umfrage wartet auf Ihre Antwort",
    "Une enquête attend votre réponse",
    "Una encuesta espera su respuesta",
  ],
  "Sertifika süresini kontrol edin": [
    "Check the certificate's validity",
    "Prüfen Sie die Gültigkeit des Zertifikats",
    "Vérifiez la validité du certificat",
    "Revise la vigencia del certificado",
  ],
  "Seyahat avansı maaş avansına dönüştü": [
    "The travel advance became a salary advance",
    "Der Reisevorschuss wurde zum Gehaltsvorschuss",
    "L'avance de voyage est devenue une avance sur salaire",
    "El anticipo de viaje pasó a ser anticipo de sueldo",
  ],
  "Avans belgesi bekleniyor": [
    "An advance document is needed",
    "Ein Beleg zum Vorschuss wird benötigt",
    "Un justificatif d'avance est attendu",
    "Se espera el documento del anticipo",
  ],
  "IBAN değişikliği onay bekliyor": [
    "An IBAN change is waiting for approval",
    "Eine IBAN-Änderung wartet auf Genehmigung",
    "Un changement d'IBAN attend une validation",
    "Un cambio de IBAN espera aprobación",
  ],
  "Panelde Onay kutusundan bakabilirsiniz": [
    "See it in the Approvals box in the panel",
    "Sie finden sie im Portal unter Genehmigungen",
    "Consultez la boîte Validations de l'espace",
    "Consúltelo en la bandeja de aprobaciones del panel",
  ],
  "IBAN talebiniz sonuçlandı": [
    "Your IBAN request has been decided",
    "Über Ihren IBAN-Antrag wurde entschieden",
    "Votre demande d'IBAN a été traitée",
    "Su solicitud de IBAN ya está resuelta",
  ],
  "Avansınız ödendi olarak işaretlendi": [
    "Your advance was marked as paid",
    "Ihr Vorschuss wurde als bezahlt markiert",
    "Votre avance a été marquée comme payée",
    "Su anticipo se marcó como pagado",
  ],
  "Size zimmet verildi": [
    "An asset was assigned to you",
    "Ihnen wurde Inventar übergeben",
    "Du matériel vous a été remis",
    "Se le ha entregado un equipo",
  ],
  "Duyuru hatırlatması": [
    "Announcement reminder",
    "Erinnerung an eine Mitteilung",
    "Rappel d'annonce",
    "Recordatorio de anuncio",
  ],
  "Bugün kutlama var": [
    "There is something to celebrate today",
    "Heute gibt es etwas zu feiern",
    "Il y a une célébration aujourd'hui",
    "Hoy hay algo que celebrar",
  ],
  "Bugün doğum günü olan çalışma arkadaşlarınız var": [
    "Some colleagues have a birthday today",
    "Heute haben Kolleginnen und Kollegen Geburtstag",
    "Des collègues fêtent leur anniversaire aujourd'hui",
    "Hoy cumplen años algunos compañeros",
  ],
  "Aramıza yeni katılan çalışma arkadaşlarınız var": [
    "New colleagues have joined us",
    "Neue Kolleginnen und Kollegen sind dabei",
    "De nouveaux collègues nous ont rejoints",
    "Se han incorporado nuevos compañeros",
  ],
  "Bugün çalışma yıl dönümü olan arkadaşlarınız var": [
    "Some colleagues have a work anniversary today",
    "Heute haben Kolleginnen und Kollegen Dienstjubiläum",
    "Des collègues fêtent leur anniversaire d'ancienneté",
    "Hoy algunos compañeros celebran su aniversario laboral",
  ],
  "Deneme bildirimi": [
    "Test notification",
    "Testbenachrichtigung",
    "Notification de test",
    "Notificación de prueba",
  ],
  "Motivera bildirimleri bu cihazda çalışıyor": [
    "Motivera notifications work on this device",
    "Motivera-Benachrichtigungen funktionieren auf diesem Gerät",
    "Les notifications Motivera fonctionnent sur cet appareil",
    "Las notificaciones de Motivera funcionan en este dispositivo",
  ],
  Talep: ["Request", "Antrag", "Demande", "Solicitud"],
  "Yeni yorum": ["New comment", "Neuer Kommentar", "Nouveau commentaire", "Nuevo comentario"],
  görev: ["task(s)", "Aufgabe(n)", "tâche(s)", "tarea(s)"],
} satisfies Record<string, [string, string, string, string]>;

export type ServerText = keyof typeof TEXTS;

/** `lang` is user_profiles.locale; unknown or empty reads as Turkish. */
export function say(lang: string | null | undefined, text: ServerText): string {
  const i = LANGS.indexOf(lang as (typeof LANGS)[number]);
  return i < 0 ? text : TEXTS[text][i]!;
}
