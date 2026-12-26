// Page content. Claims come from packages/shared/src/features.ts and doc §15.
export const DOCS = [
  ["kvkk-aydinlatma", "KVKK aydınlatma metni"],
  ["gizlilik-politikasi", "Gizlilik politikası"],
  ["cerez-politikasi", "Çerez politikası"],
  ["kullanim-kosullari", "Kullanım koşulları"],
  ["veri-isleme-sozlesmesi", "Veri işleme sözleşmesi"],
  ["mesafeli-satis-sozlesmesi", "Mesafeli satış sözleşmesi"],
  ["teslimat-iade", "Teslimat ve iade"],
  ["guvenlik", "Güvenlik"],
  ["guven-merkezi", "Güven merkezi"],
  ["islem-rehberi", "İşlem rehberi"],
  ["hesap-silme", "Hesap silme"],
  ["iletisim", "İletişim"],
];

// kind: what leads the module page. "shot:name" is a real panel screen, anything else is an interactive demo.
const f = (icon, name, short, title, lead, kind, blocks) => ({
  icon,
  name,
  short,
  title,
  lead,
  kind,
  blocks,
});
// block: [title, text, points, visual]
export const F = {
  akis: f(
    "Route",
    "Onay akışları",
    "Formu ve onay adımlarını kendiniz kurun",
    "Yönetmeliğiniz neyse onay akışınız o",
    "Kim onaylayacak, hangi şart aranacak, süre dolarsa talep kime gidecek. Hepsini tuvalde kurarsınız; yazılımcı beklemezsiniz.",
    "shot:akis-editoru",
    [
      [
        "Adımları görerek kurun",
        "Talep nereden başlar, nerede ayrılır, nerede biter: tek bakışta.",
        [
          "Şart, onay, bildirim ve görev adımları",
          "Süre dolarsa ne olacağı bellidir",
          "Hazır şablonla başlayıp değiştirme",
        ],
        "shot:akis-editoru:flow",
      ],
      [
        "Şartlar kendiliğinden bakılır",
        "Asgari tutar, çalışma süresi, açık avans gibi koşullar personel kartından ve yönetmelik değerlerinizden okunur.",
        ["Sağlanmazsa talep gerekçesiyle döner", "İsterseniz istisna yolu açık kalır"],
        "shot:akis-editoru:panel",
      ],
      [
        "Değer değişince akışı bozmayın",
        "Eşikler ve süreler parametredir. Yeni sürümü yayınlarsınız, süren talepler eski sürümle tamamlanır.",
        ["Sürüm geçmişi", "Her talep başladığı akış sürümüyle saklanır"],
        "shot:yonetmelikler",
      ],
    ],
  ),
  izin: f(
    "CalendarDays",
    "İzin yönetimi",
    "Bakiye, ekip takvimi ve resmî tatiller",
    "Kimin ne zaman yok olduğunu herkes aynı yerden görsün",
    "Yıllık, mazeret ve ücretsiz izin tek akışta. Bakiye kendiliğinden hesaplanır, resmî tatil izinden sayılmaz.",
    "cal",
    [
      [
        "Bakiye sorusu İK'ya gelmez",
        "Çalışan hak ettiğini, kullandığını ve kalanını telefonundan görür.",
        ["İşe giriş yıl dönümünde hak ediş", "Gün sayıları kanuni alt sınırın altına inmez"],
        "phone:izin",
      ],
      [
        "Talebin yolu bellidir",
        "Açılan her talebin nerede beklediği ve geçmişi görünür.",
        ["Geri çekme", "Gerekçeli ret"],
        "phone:talep",
      ],
    ],
  ),
  avans: f(
    "Wallet",
    "Avans",
    "Şart denetimi, taksit ve kapama",
    "Avansı deftere değil kayda yazın",
    "Tutar ve şartlar yönetmeliğinize göre denetlenir; taksitler ve kapama kayıtta kalır. Aşağıdaki hesabı deneyin.",
    "taksit",
    [
      [
        "Harcamayla kapatın",
        "Alınan avans, fişli masraf satırlarıyla kapanır.",
        ["Kalan tutar görünür", "Masraf talebine bağlanır"],
        "masraf",
      ],
      [
        "Onaylayan neye baktığını bilir",
        "Karar, açıklama ve zaman talebin geçmişine yazılır.",
        ["Ödeme ve kapama kaydı"],
        "onay:avans",
      ],
    ],
  ),
  masraf: f(
    "CreditCard",
    "Masraf",
    "Fiş, döviz ve bölüm bütçesi",
    "Fiş çekmecede değil talebin içinde",
    "Her harcama ayrı satır: kategori, tutar, KDV, döviz ve fişi. Satır ekleyip toplamı izleyin.",
    "masraf",
    [
      [
        "Bütçe aşımı sürpriz olmaz",
        "Bölümün aylık bütçesinin ne kadarı kullanıldı, raporda görünür.",
        ["Bölüm bazında aylık bütçe"],
        "rapor",
      ],
      [
        "Onaydan sonra kayıt kalır",
        "Kim onayladı, ne zaman ödendi: talebin geçmişinde.",
        ["Fiş ve fatura eki", "Dövizli satır"],
        "zincir:masraf",
      ],
    ],
  ),
  zimmet: f(
    "Tag",
    "Zimmet",
    "Etiket, teslim onayı ve tutanak",
    "Hangi bilgisayar kimde, aramadan bilin",
    "Demirbaşa etiket basın, kişiye verin, teslim onayını alın. İşten ayrılışta eksik kalmasın.",
    "shot:zimmet",
    [
      [
        "Teslim alan onaylar",
        "Çalışan teslim aldığını kendisi işaretler; tutanak hazırdır.",
        ["Tutanak yazdırma", "İade ve kullanım dışı kaydı"],
        "phone:zimmet",
      ],
      [
        "Toplu ekleyin, etiket basın",
        "Yüzlerce kalemi tek seferde içeri alın.",
        ["Kategori ve seri numarası"],
        "shot:zimmet:people",
      ],
    ],
  ),
  rapor: f(
    "ChartColumn",
    "Raporlar",
    "Hazır tablo, CSV ve zamanlama",
    "Ay sonu tablosunu elle toplamayın",
    "Hazır tabloları ekranda önizleyin, CSV olarak indirin, düzenli alacaklarınızı kaydedin.",
    "rapor",
    [
      [
        "Herkes yetkisi kadarını görür",
        "Bir rapor yalnızca o veriyi okuma yetkisi olana görünür.",
        ["Excel'de açılan CSV", "Sütun ve dönem seçimi"],
        "shot:roller:req",
      ],
      [
        "Bir kez kurun",
        "Raporu kaydedin; pazartesileri ya da ayın 1'inde hatırlatma gelsin.",
        ["Kayıtlı ve zamanlanmış rapor"],
        "shot:personel:people",
      ],
    ],
  ),
  personel: f(
    "UsersRound",
    "Personel kartı",
    "Belgeler, alan bazlı yetki, şifreli ücret",
    "Bir çalışan hakkında tek doğru kayıt",
    "Kimlik, iletişim, görev, belgeler ve geçmiş tek kartta. Kimin hangi alanı göreceğine siz karar verirsiniz.",
    "shot:personel-1",
    [
      [
        "Excel'den aktarıp başlayın",
        "Listenizi yükleyin, eksikleri ekranda tamamlayın.",
        ["Arama ve süzme", "Departman ve ekip pozisyondan gelir"],
        "shot:personel:people",
      ],
      [
        "Hassas alan herkese açık değildir",
        "Ücret, IBAN ve TCKN şifreli ve maskeli tutulur; her açılış kaydedilir.",
        ["Alan bazlı yetki", "Firmaya özel alan ekleme"],
        "shot:personel-1:req",
      ],
      [
        "Rolü bir kez tanımlayın",
        "Yetkiler role bağlıdır; kişiye rol verirsiniz.",
        ["Panel erişimi ayrı yetkidir"],
        "shot:roller:req",
      ],
    ],
  ),
  organizasyon: f(
    "Blocks",
    "Organizasyon",
    "Departman, görev ve yönetici zinciri",
    "Şemayı bir kez kurun, onaylar doğru kişiye gitsin",
    "Departman, pozisyon ve lokasyonu görsel olarak kurarsınız. Yönetici onayı bu şemadan bulunur.",
    "shot:organizasyon",
    [
      [
        "Eksikleri sistem söyler",
        "Müdürü seçilmemiş departman ya da kime bağlı olduğu belirsiz kişi görünür.",
        ["Şema ve liste görünümü", "Excel'den yapı aktarımı"],
        "shot:organizasyon:org",
      ],
      [
        "Onay zinciri şemadan gelir",
        "Kişi taşındığında akışları tek tek düzeltmezsiniz.",
        ["Vekil tanımlama", "Geçmiş atamalar kayıtlı"],
        "zincir",
      ],
    ],
  ),
  liste: f(
    "ClipboardList",
    "İşe giriş ve çıkış",
    "Görev listeleri ve hatırlatma",
    "Yeni gelenin masası ilk gün hazır olsun",
    "İşe giriş ve ayrılışta yapılacaklar kişilere dağıtılır, geciken görev hatırlatılır. Görevleri işaretleyin.",
    "liste",
    [
      [
        "Her görevin bir sahibi var",
        "Kim ne yapacak, ne yaptı: tek listede.",
        ["Görev devretme", "Gecikene hatırlatma"],
        "zincir:liste",
      ],
      [
        "Ayrılışta eksik kalmaz",
        "Kişinin üzerindeki zimmet ve açık işler görünür.",
        ["Zimmet iadesi"],
        "shot:zimmet:asset",
      ],
    ],
  ),
  egitim: f(
    "GraduationCap",
    "Eğitim ve sertifika",
    "Geçerlilik ve yenileme takibi",
    "Belgesi dolan eğitimi denetimde öğrenmeyin",
    "Kim hangi eğitimi aldı, ne zaman doluyor. Süresi dolmadan 30 gün önce kişiye ve yetkiliye bildirim gider.",
    "shot:egitimler",
    [
      [
        "Toplu katılım girin",
        "Eğitimi, tarihi ve katılanları seçin.",
        ["Geçerlilik süresi ay olarak", "Belgeler personel kartında"],
        "shot:egitimler:people",
      ],
      [
        "Yaklaşanlar önde",
        "Süresi dolan ve yaklaşan kayıtlar ayrı listelenir.",
        ["30 gün önceden bildirim"],
        "shot:egitimler:req",
      ],
    ],
  ),
  performans: f(
    "Activity",
    "Performans",
    "Hedef, 360 ve kalibrasyon",
    "Yıl sonu puanı tartışma değil kayıt olsun",
    "Dönem hedefleri, öz, yönetici ve 360 değerlendirme, ağırlıklı puan ve kalibrasyon.",
    "shot:perf-calibration",
    [
      [
        "Hedefi dönem başında yazın",
        "Hedeflerin ve yetkinliklerin ağırlığı bellidir.",
        ["Yönetici dönem açılışında sabitlenir"],
        "shot:perf-goals:req",
      ],
      [
        "Puan gerekçesiyle değişir",
        "Kalibrasyonda değiştirilen puanın gerekçesi yazılır.",
        ["Arkadaş görüşü en az üç yanıtla gösterilir"],
        "shot:perf-calibration:req",
      ],
    ],
  ),
  disiplin: f(
    "Gavel",
    "Disiplin",
    "Şifreli kayıt ve savunma süreci",
    "Hassas kayıt yalnızca yetkilinin",
    "Uyarı ve kınamalar şifreli tutulur, her açılış kaydedilir. Açıklamayı açmayı deneyin.",
    "disiplin",
    [
      [
        "Süreç adım adım",
        "Tutanak, savunma, karar ve tebliğ aynı dosyada.",
        ["Kayıt personel kartında kalır"],
        "zincir:disiplin",
      ],
      [
        "Kim baktı, belli",
        "Açıklama ancak yetkili açınca görünür.",
        ["Alan bazlı yetki"],
        "shot:roller:req",
      ],
    ],
  ),
  duyuru: f(
    "Megaphone",
    "Duyurular",
    "Zamanlı duyuru ve okundu raporu",
    "Gönderdiğiniz duyuru okundu mu, bilin",
    "Hedef kitleyi seçin, zamanlayın, telefonda nasıl görüneceğini yayınlamadan görün.",
    "shot:duyuru-editoru",
    [
      [
        "Yazarken telefonu görün",
        "Kapak, kategori ve metin mobilde göründüğü gibi önizlenir.",
        ["Hazır kapak görselleri", "Zamanlı yayın"],
        "shot:duyuru-editoru:edit",
      ],
      [
        "Okudum onayı alın",
        "Kim açtı, kim onayladı, kime hatırlatma gitmeli.",
        ["Departman ve lokasyona göre hedef", "Okumayana otomatik hatırlatma"],
        "shot:duyurular:req",
      ],
    ],
  ),
  evrak: f(
    "FileText",
    "Evrak kütüphanesi",
    "Sürümlü evrak ve okuma onayı",
    "Yönetmeliğin son hâli hep tek yerde",
    "Firma evrakı sürümlenir, kimlerin okuyacağı seçilir, onaylar kayda geçer.",
    "shot:evrak",
    [
      [
        "Eski sürüm ortada dolaşmaz",
        "Yeni sürüm yayınlanınca ilgililere yeniden okuma onayı gider.",
        ["PDF yükleme ya da editörde yazma", "Önceki sürüm geçmişte kalır"],
        "shot:evrak:req",
      ],
      [
        "Kim görecek, siz seçin",
        "Tüm firma, bölüm, lokasyon ya da tek tek kişiler.",
        ["Görenlere bildirim gider"],
        "shot:evrak:people",
      ],
    ],
  ),
  anket: f(
    "MessageSquareMore",
    "Çalışan anketi",
    "İsimsiz tavsiye puanı",
    "Ekibin ne düşündüğünü isim sormadan öğrenin",
    "Tek soruluk tavsiye anketi ve yorum. Yanıt adla birlikte saklanmaz; sonuç en az beş yanıtla açılır.",
    "shot:anketler",
    [
      [
        "Bir dakikada yanıtlanır",
        "0 ile 10 arası puan, isteyene yorum.",
        ["Hesabı olan herkese bildirim"],
        "shot:anketler:req",
      ],
      [
        "İsimsizlik kurala bağlı",
        "Beşten az yanıtta sonuç gösterilmez.",
        ["eNPS puanı"],
        "shot:anketler:people",
      ],
    ],
  ),
  sohbet: f(
    "MessageSquareText",
    "Ekip içi sohbet",
    "Panel kullanıcıları arasında",
    "İş yazışması iş yerinde kalsın",
    "Panel kullanıcıları arasında birebir ve grup konuşması. Bir mesaj yazın.",
    "sohbet",
    [
      [
        "Kişiye ya da ekibe yazın",
        "Ayrı bir uygulamaya geçmeden.",
        ["Birebir ve grup", "Yalnızca panel kullanıcıları"],
        "zincir:sohbet",
      ],
    ],
  ),
  api: f(
    "Link2",
    "Firma API",
    "Personel ve izin verisini okuyun",
    "Kendi programlarınız da aynı listeyi görsün",
    "Personel, bölüm ve izin bilgisini kendi yazılımlarınız anahtarla okur.",
    "api",
    [
      [
        "Yalnızca okuma",
        "Listeyi iki yerde tutmayın.",
        ["Anahtarla erişim", "Personel, bölüm, izin"],
        "shot:roller:req",
      ],
    ],
  ),
};
export const MENU = [
  ["Talep ve onay", ["akis", "izin", "avans", "masraf", "zimmet", "rapor"]],
  ["İnsan kaynakları", ["personel", "organizasyon", "liste", "egitim", "performans", "disiplin"]],
  ["İletişim ve evrak", ["duyuru", "evrak", "anket", "sohbet", "api"]],
];
export const PLANS = [
  {
    name: "Başlangıç",
    tag: "Talep ve izin düzenini kurmak için",
    min: 5,
    m: 110,
    y: 1122,
    list: [
      ["Route", "10 onay akışı"],
      ["CalendarDays", "İzin yönetimi"],
      ["Megaphone", "Duyuru ve okundu raporu"],
      ["FileText", "Personel belgeleri"],
      ["CloudDownload", "2 GB depolama, ayda 100 SMS"],
    ],
  },
  {
    name: "Profesyonel",
    tag: "Para, zimmet ve evrak işleri de içeride",
    min: 10,
    m: 190,
    y: 1938,
    hot: true,
    plus: "Başlangıç'taki her şey, artı:",
    list: [
      ["Wallet", "Avans ve masraf"],
      ["Blocks", "Zimmet ve evrak"],
      ["ChartColumn", "Raporlar"],
      ["GraduationCap", "Eğitim takibi"],
      ["Route", "50 onay akışı"],
      ["CloudDownload", "10 GB depolama, ayda 500 SMS"],
    ],
  },
  {
    name: "Kurumsal",
    tag: "Bütün modüller ve sınırsız akış",
    min: 25,
    m: 290,
    y: 2958,
    plus: "Profesyonel'deki her şey, artı:",
    list: [
      ["Activity", "Performans ve çalışan anketi"],
      ["Gavel", "Disiplin"],
      ["LockKeyhole", "Özel nitelikli veri"],
      ["Link2", "Firma API"],
      ["Route", "Sınırsız onay akışı"],
      ["CloudDownload", "25 GB depolama, ayda 2000 SMS"],
    ],
  },
];
export const FAQ = [
  [
    "Denemede hangi özellikler açık?",
    "14 gün boyunca bütün özellikler açıktır. Süre sonunda plan seçilmezse hesap 30 gün kilitli bekler.",
  ],
  [
    "Fiyat nasıl hesaplanır?",
    "Aktif çalışan sayısı üzerinden. Her paketin en az kişi sayısı vardır; yıllık ödemede %15 indirim uygulanır.",
  ],
  [
    "Çalışanlar web paneline girer mi?",
    "Hayır. Çalışanlar mobil uygulamayı kullanır. Web paneline yalnızca panel yetkisi verdiğiniz kişiler girer.",
  ],
  [
    "Mevcut personel listemizi aktarabilir miyiz?",
    "Evet, Excel dosyasıyla içeri alırsınız; eksik alanları ekranda tamamlarsınız.",
  ],
  [
    "Kişisel veriler nasıl korunuyor?",
    "Her firmanın verisi ayrıdır. TCKN, IBAN ve ücret şifreli tutulur, yetkiye bağlı gösterilir. Motivera veri işleyen, firmanız veri sorumlusudur.",
  ],
];
