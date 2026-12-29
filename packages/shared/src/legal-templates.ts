import type { TenantProfileFields } from "./tenant-profile";

// Starting templates for the firm's own employee texts (doc §17, PR 2.4e). The firm is the data
// controller: HR fills the [bracketed] parts and has them reviewed before publishing.

export type LegalTextKind = "privacy_notice" | "special_consent" | "advance_consent";

export const LEGAL_TEXT_LABELS: Record<LegalTextKind, string> = {
  privacy_notice: "Çalışan aydınlatma metni",
  special_consent: "Özel nitelikli veri açık rıza metni",
  advance_consent: "Acil durum avansı belgesi açık rıza metni",
};

const PRIVACY_NOTICE = `{{firma}} ÇALIŞAN KİŞİSEL VERİLERİNİN İŞLENMESİNE İLİŞKİN AYDINLATMA METNİ

Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun ("KVKK") 10. maddesi ve Aydınlatma Yükümlülüğünün Yerine Getirilmesinde Uyulacak Usul ve Esaslar Hakkında Tebliğ uyarınca, veri sorumlusu sıfatıyla {{firma}} ("Şirket") tarafından çalışanlarımızı bilgilendirmek için hazırlanmıştır. Bu metin yalnızca bilgilendirme amaçlıdır; bir onay veya rıza beyanı değildir. İşlemelerin hiçbiri bu metnin kabulüne bağlı değildir.

1. Veri sorumlusu
{{firma}}
{{kimlik}}Adres: [Şirket adresi]
KVKK başvuruları için iletişim: [KVKK başvuruları için e-posta adresi]

2. İşlenen kişisel veriler
Kimlik (ad, soyad, T.C. kimlik numarası, doğum tarihi), iletişim (telefon, e-posta, adres), özlük ve istihdam (sicil numarası, pozisyon, departman, işe giriş tarihi, sözleşme türü), eğitim ve yetkinlik (öğrenim, yabancı dil, sertifika), finans (ücret, banka hesap bilgisi; yalnızca bordro ve ödeme işlemleri için), acil durumda aranacak kişi bilgileri, izin, avans, talep, zimmet ve belge kayıtları, mobil uygulama ve panel kullanım kayıtları (giriş zamanı, IP adresi).
Şirket ilgili özellikleri kullanıyorsa ayrıca: duyuru ve evrak okundu kayıtları, ekip içi sohbet (mesajlar, dosyalar, tepkiler, okunma ve son görülme zamanı), anket yanıtları ve oylar, performans hedefleri, puanları ve yorumları, disiplin kayıtları ile yazılı savunmanız ve imzalı taraması, doğum günü (yalnızca gün ve ay) ve iş yıl dönümü gibi otomatik kutlamalar, kutlama tebrikleri.
Şirket'in bu özellikleri etkinleştirmesi halinde özel nitelikli kişisel verileriniz de (engellilik durumu, kan grubu, sağlık muayenesi tarihi) işlenebilir; bunlar 5. bölümde ayrıca açıklanmıştır.

3. İşleme amaçları
İş sözleşmesinin kurulması ve ifası; ücret, izin, avans ve diğer özlük işlemlerinin yürütülmesi; iş sağlığı ve güvenliği, SGK ve vergi mevzuatından doğan yükümlülüklerin yerine getirilmesi; şirket içi onay, talep ve iletişim süreçlerinin yürütülmesi; zimmet ve belge yönetimi; performans değerlendirme ve disiplin süreçlerinin yürütülmesi; çalışan iletişimi ve bağlılığının desteklenmesi; bilgi güvenliğinin sağlanması; yetkili kurumların taleplerinin karşılanması.

4. Hukuki sebepler
Kişisel verileriniz KVKK m.5/2 kapsamında; kanunlarda açıkça öngörülmesi (a), iş sözleşmesinin kurulması veya ifasıyla doğrudan ilgili olması (c), Şirket'in hukuki yükümlülüğünü yerine getirmesi (ç), bir hakkın tesisi, kullanılması veya korunması (e) ve ilgili kişinin temel hak ve özgürlüklerine zarar vermemek kaydıyla Şirket'in meşru menfaati (f) sebeplerine dayanılarak işlenir.

5. Özel nitelikli kişisel veriler
Sağlık ve engellilik gibi özel nitelikli verilerinizin işlenmesi KVKK m.6 uyarınca kural olarak yasaktır. Bu veriler yalnızca; kanunlarda açıkça öngörülmesi, istihdam ve iş sağlığı ve güvenliği ile sosyal güvenlik alanlarındaki hukuki yükümlülüklerin yerine getirilmesi için zorunlu olması veya ayrıca vereceğiniz açık rıza hallerinde işlenir. Her durumda Kişisel Verileri Koruma Kurulu'nun belirlediği yeterli önlemler alınır: bu veriler şifreli saklanır ve yalnızca yetkili kişilerce görülebilir. Açık rıza ayrı bir metinle ve bu aydınlatmadan bağımsız olarak istenir; rıza vermemeniz iş ilişkinizi etkilemez.

6. Aktarım
Verileriniz, amaçlarla sınırlı olarak; yasal yükümlülükler kapsamında SGK, Gelir İdaresi Başkanlığı ve diğer yetkili kamu kurumlarına, ücret ödemeleri için bankalara, iş sağlığı ve güvenliği hizmeti alınan kuruluşlara ve İK süreçlerini yürüttüğümüz Motivera yazılım hizmetini sağlayan Cera Bilgi ve İletişim Hizmetleri Limited Şirketi'ne (veri işleyen sıfatıyla) aktarılabilir. [Başka alıcılar varsa burada belirtin.]
Motivera hizmetinin altyapısı Almanya'da (Frankfurt) bulunan sunucularda işlenir ve bazı alt hizmet sağlayıcıları Türkiye dışındadır; yurt dışına aktarım KVKK m.9 hükümlerine (yeterlilik kararı, uygun güvenceler veya kanunda sayılan diğer haller) uygun olarak yapılır. [Şirket'in kendi yurt dışı aktarımı varsa burada belirtin.]

7. Toplama yöntemi
Verileriniz işe giriş sürecinde sizden, Şirket'in İK birimi tarafından ve Motivera mobil uygulaması ile panel üzerinden elektronik ortamda ve gerektiğinde yazılı olarak toplanır. Toplamanın hukuki sebepleri 4. ve 5. bölümlerde belirtilmiştir.

8. Saklama süresi
Verileriniz iş ilişkisi süresince ve sona ermesinden sonra ilgili mevzuatta öngörülen süreler boyunca saklanır, sürenin dolmasıyla silinir, yok edilir veya anonim hale getirilir. [Şirket'in belirlediği saklama süresi varsa burada belirtin.]

9. Haklarınız ve başvuru
KVKK m.11 uyarınca; verilerinizin işlenip işlenmediğini öğrenme, işlenmişse bilgi talep etme, işlenme amacını ve amaca uygun kullanılıp kullanılmadığını öğrenme, yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme, eksik veya yanlış işlenmişse düzeltilmesini isteme, KVKK m.7 çerçevesinde silinmesini veya yok edilmesini isteme, bu işlemlerin aktarılan üçüncü kişilere bildirilmesini isteme, münhasıran otomatik sistemlerle analiz sonucu aleyhinize bir sonuç çıkmasına itiraz etme ve kanuna aykırı işleme nedeniyle zarara uğramanız halinde zararın giderilmesini talep etme haklarına sahipsiniz.
Başvurularınızı Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ'e uygun olarak yazılı veya [başvuru yöntemi: e-posta adresi veya yazılı başvuru adresi] üzerinden iletebilirsiniz. Başvurunuz en geç otuz gün içinde sonuçlandırılır. Yanıtı yetersiz bulmanız, süresinde yanıt verilmemesi veya başvurunuzun reddedilmesi halinde, yanıtı öğrendiğiniz tarihten itibaren otuz gün içinde ve her halde başvuru tarihinden itibaren altmış gün içinde Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsiniz (KVKK m.14).`;

const SPECIAL_CONSENT = `{{firma}} ÖZEL NİTELİKLİ KİŞİSEL VERİLER İÇİN AÇIK RIZA METNİ

Bu metin, çalışan aydınlatma metninden ayrıdır ve 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") m.6 kapsamında {{firma}} ("Şirket") tarafından açık rızanızı almak için hazırlanmıştır. Aydınlatma metnini ayrıca okuduğunuzu ve bu rızayı belirli bir konuya ilişkin, bilgilendirilmiş olarak ve özgür iradenizle verdiğinizi kabul edersiniz.

1. Rıza verdiğiniz veriler
Engellilik durumu ve oranı, kan grubu, periyodik sağlık muayenesi tarihi.

2. Amaç
İş sağlığı ve güvenliği önlemlerinin alınması, acil durumlarda sağlık hizmetine hızlı erişim, engelli çalışanlara yönelik yasal hak ve düzenlemelerin uygulanması. [Gerekirse ek amaç]

3. Verilerin korunması ve aktarımı
Bu veriler şifreli saklanır ve yalnızca yetkili İK çalışanları tarafından, gerektiği ölçüde görülebilir. Yukarıdaki amaçlar dışında kullanılmaz; yasal bir zorunluluk veya izniniz olmadıkça üçüncü kişilere aktarılmaz.

4. Rızanızın sonuçları ve geri alma
Rıza vermemeniz veya sonradan geri almanız iş ilişkinizi, haklarınızı ve sizinle ilgili kararları etkilemez. Rızanızı dilediğiniz zaman mobil uygulamadan geri alabilirsiniz; geri aldığınızda kayıtlı değerler silinir. Geri alma, geri alma anına kadar yapılan işlemelerin hukuka uygunluğunu etkilemez.

5. Rıza beyanı
Yukarıda belirtilen özel nitelikli kişisel verilerimin, belirtilen amaçlarla {{firma}} tarafından işlenmesine açık rızam ile onay veriyorum.`;

const ADVANCE_CONSENT = `{{firma}} ACİL DURUM AVANSI BELGESİ İÇİN AÇIK RIZA METNİ

Bu metin, çalışan aydınlatma metninden ayrıdır ve 6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") m.6 kapsamında {{firma}} ("Şirket") tarafından açık rızanızı almak için hazırlanmıştır.

1. Rıza verdiğiniz veriler
Acil durum avansı talebinizi desteklemek için kendi isteğinizle yüklediğiniz rapor, tutanak ve benzeri belgelerde yer alan sağlık bilgileri ve diğer özel nitelikli veriler.

2. Amaç
Yalnızca acil durum avansı talebinizin değerlendirilmesi ve kayda bağlanması.

3. Verilerin korunması, aktarımı ve saklanması
Belgeler şifreli saklanır, yalnızca bu yetkiye sahip İK çalışanları açabilir ve her açılış kayda geçer. Üçüncü kişilere aktarılmaz (yasal zorunluluk dışında). [Belgelerin saklanacağı süre]

4. Rıza vermeme ve geri alma
Belge yüklemek zorunda değilsiniz; belgeyi yetkiliye elden gösterebilirsiniz. Bu durum talebinizin sonucunu etkilemez. Rızanızı dilediğiniz zaman geri alabilirsiniz; geri aldığınızda yüklediğiniz belgeler silinir.

5. Rıza beyanı
Yukarıda belirtilen verilerimin belirtilen amaçla {{firma}} tarafından işlenmesine açık rızam ile onay veriyorum.`;

const TEMPLATES: Record<LegalTextKind, string> = {
  privacy_notice: PRIVACY_NOTICE,
  special_consent: SPECIAL_CONSENT,
  advance_consent: ADVANCE_CONSENT,
};

type Company = Partial<TenantProfileFields>;

/**
 * The template for this firm: its trade name (else the panel name) and the trade details on its profile.
 * Only what the profile holds is written; [bracketed] parts are left for HR.
 */
export function legalTemplate(kind: LegalTextKind, firmName: string, company: Company = {}) {
  const c = company;
  const details = [
    ["MERSİS no", c.mersis_no],
    ["Vergi dairesi ve no", c.tax_office && c.tax_no && `${c.tax_office} / ${c.tax_no}`],
    ["Ticaret sicili", [c.trade_registry_office, c.trade_registry_no].filter(Boolean).join(" / ")],
    ["KEP adresi", c.kep_address],
    ["Telefon", c.phone],
    ["Web sitesi", c.website],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}\n`)
    .join("");
  return TEMPLATES[kind]
    .replaceAll("{{firma}}", () => (c.legal_name || firmName).toLocaleUpperCase("tr-TR"))
    .replace("{{kimlik}}", () => details);
}

/** Suggested answers for the blanks the profile can answer; HR may change each one. */
export function legalDefaults(c: Company): Record<string, string> {
  // The street line often names the neighbourhood already.
  const hood = c.neighborhood && !c.address?.includes(c.neighborhood) ? c.neighborhood : null;
  const address = c.address
    ? [hood, c.address, c.postal_code, [c.district, c.province].filter(Boolean).join("/")]
        .filter(Boolean)
        .join(", ")
    : "";
  const mail = c.email || c.kep_address || "";
  const way = [c.kep_address || c.email, address].filter(Boolean).join(" veya ");
  return Object.fromEntries(
    Object.entries({
      "Şirket adresi": address,
      "KVKK başvuruları için e-posta adresi": mail,
      "başvuru yöntemi: e-posta adresi veya yazılı başvuru adresi": way,
    }).filter(([, value]) => value),
  );
}
