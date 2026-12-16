// Starting templates for the firm's own employee texts (doc §17, PR 2.4e). The firm is the data
// controller: HR fills the [bracketed] parts and has them reviewed before publishing.

export type LegalTextKind = "privacy_notice" | "special_consent";

export const LEGAL_TEXT_LABELS: Record<LegalTextKind, string> = {
  privacy_notice: "Çalışan aydınlatma metni",
  special_consent: "Özel nitelikli veri açık rıza metni",
};

const PRIVACY_NOTICE = `{{firma}} ÇALIŞAN KİŞİSEL VERİLERİNİN İŞLENMESİNE İLİŞKİN AYDINLATMA METNİ

Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun ("KVKK") 10. maddesi uyarınca, veri sorumlusu sıfatıyla {{firma}} ("Şirket") tarafından çalışanlarımızı bilgilendirmek için hazırlanmıştır.

1. Veri sorumlusu
{{firma}}
Adres: [Şirket adresi]
İletişim: [KVKK başvuruları için e-posta adresi]

2. İşlenen kişisel veriler
Kimlik (ad, soyad, T.C. kimlik numarası, doğum tarihi), iletişim (telefon, e-posta, adres), özlük (sicil numarası, pozisyon, departman, işe giriş tarihi, sözleşme türü), eğitim ve yetkinlik (öğrenim, yabancı dil, sertifika), finans (ücret, banka hesap bilgisi; yalnızca bordro ve ödeme işlemleri için), acil durumda aranacak kişi bilgileri, izin, avans ve talep kayıtları, mobil uygulama ve panel kullanım kayıtları (giriş zamanı, IP adresi).

3. İşleme amaçları
İş sözleşmesinin kurulması ve ifası; ücret, izin, avans ve diğer özlük işlemlerinin yürütülmesi; iş sağlığı ve güvenliği, SGK ve vergi mevzuatından doğan yükümlülüklerin yerine getirilmesi; şirket içi onay ve iletişim süreçlerinin yürütülmesi; bilgi güvenliğinin sağlanması; yetkili kurumların taleplerinin karşılanması.

4. Hukuki sebepler
Verileriniz KVKK m.5/2 kapsamında; kanunlarda açıkça öngörülmesi (a), iş sözleşmesinin kurulması ve ifası (c), Şirket'in hukuki yükümlülüğünü yerine getirmesi (ç), bir hakkın tesisi, kullanılması veya korunması (e) ve meşru menfaat (f) sebeplerine dayanılarak işlenir. Sağlık ve engellilik gibi özel nitelikli verileriniz yalnızca ayrıca vereceğiniz açık rızayla veya kanunda öngörülen hallerde işlenir.

5. Aktarım
Verileriniz, amaçlarla sınırlı olarak; yasal yükümlülükler kapsamında SGK, Gelir İdaresi Başkanlığı ve diğer yetkili kamu kurumlarına, ücret ödemeleri için bankalara, iş sağlığı ve güvenliği hizmeti alınan kuruluşlara ve İK süreçlerini yürüttüğümüz Motivera yazılım hizmetini sağlayan Cera Bilgi ve İletişim Hizmetleri Ltd. Şti.'ne (veri işleyen sıfatıyla) aktarılabilir. [Yurt dışına aktarım varsa burada belirtin.]

6. Toplama yöntemi
Verileriniz işe giriş sürecinde sizden, Şirket'in İK birimi tarafından ve Motivera mobil uygulaması ile panel üzerinden elektronik olarak toplanır.

7. Saklama süresi
Verileriniz iş ilişkisi süresince ve sona ermesinden sonra ilgili mevzuatta öngörülen süreler boyunca saklanır, sürenin dolmasıyla silinir, yok edilir veya anonim hale getirilir.

8. Haklarınız
KVKK m.11 uyarınca; verilerinizin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, işlenme amacını ve amaca uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini, şartları oluştuğunda silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan üçüncü kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz sonucu aleyhinize bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğramanız halinde zararın giderilmesini talep etme haklarına sahipsiniz. Başvurularınızı [başvuru yöntemi: e-posta adresi veya yazılı başvuru adresi] üzerinden iletebilirsiniz.`;

const SPECIAL_CONSENT = `{{firma}} ÖZEL NİTELİKLİ KİŞİSEL VERİLER İÇİN AÇIK RIZA METNİ

Çalışan aydınlatma metnini okudum. Aşağıdaki özel nitelikli kişisel verilerimin, {{firma}} tarafından belirtilen amaçlarla işlenmesine açık rızam ile onay veriyorum.

İşlenecek veriler: engellilik durumu ve oranı, kan grubu, periyodik sağlık muayenesi tarihi.

Amaç: iş sağlığı ve güvenliği önlemlerinin alınması, acil durumlarda sağlık hizmetine hızlı erişim, engelli çalışanlara yönelik yasal hak ve düzenlemelerin uygulanması. [Gerekirse ek amaç]

Bu veriler şifreli saklanır ve yalnızca yetkili İK çalışanları tarafından görülebilir. Rıza vermemeniz iş ilişkinizi etkilemez. Rızanızı dilediğiniz zaman mobil uygulamadan geri alabilirsiniz; geri aldığınızda kayıtlı değerler silinir.`;

const TEMPLATES: Record<LegalTextKind, string> = {
  privacy_notice: PRIVACY_NOTICE,
  special_consent: SPECIAL_CONSENT,
};

/** The template with the firm's name filled in; [bracketed] parts are left for HR. */
export function legalTemplate(kind: LegalTextKind, firmName: string) {
  return TEMPLATES[kind].replaceAll("{{firma}}", firmName.toLocaleUpperCase("tr-TR"));
}
