1:"$Sreact.fragment"
2:"/_next/static/chunks/02cx33pvesmmn.js"
3:I[37982,["$2"],"default"]
4:I[70026,["$2"],"default"]
d:"/_next/static/chunks/0zi0cqlx2sjtn.js"
e:"/_next/static/chunks/43ix1-ojfd-je.js"
f:"/_next/static/chunks/1b5bd92vlbjqs.js"
10:I[24815,["$d","$e","$f"],"default"]
18:"ViewportBoundary"
19:I[59869,["$2"],"$18"]
1a:"MetadataBoundary"
1b:I[59869,["$2"],"$1a"]
1c:"$Sreact.suspense"
1d:I[15540,["$2"],"IconMark"]
:HL["/_next/static/chunks/0jsnpxgrye7o3.css","style"]
6:X
6:C
7:X
11:T1666,<p>Bu sayfa, Motivera&#39;nın verileri nasıl koruduğunu ve henüz tamamlamadığı işleri açıkça gösterir. Buradaki bilgiler 22 Aralık 2026 itibarıyla ürünün gerçek durumudur; planlanan işler ayrıca işaretlenir.</p>
<h2>1. Hizmeti kim işletiyor?</h2>
<p>Motivera&#39;yı Cera Bilgi ve İletişim Hizmetleri Limited Şirketi işletir. Şirket bilgileri <a href="/iletisim">İletişim</a> sayfasındadır. Firmaların personel verilerinde veri sorumlusu firmadır, Motivera veri işleyendir.</p>
<h2>2. Bugün uygulanan önlemler</h2>
<table>
<thead>
<tr>
<th>Konu</th>
<th>Uygulama</th>
</tr>
</thead>
<tbody><tr>
<td>Firmaların ayrılması</td>
<td>Her kayıt bir firmaya bağlıdır ve veritabanında satır düzeyi güvenlik kuralları uygulanır. Bir firmanın başka firmanın verisini okuyamadığı otomatik testlerle denetlenir.</td>
</tr>
<tr>
<td>Yetkilendirme</td>
<td>Yetkiler rol, işlem ve alan düzeyinde verilir. Kişi yalnızca rolünün izin verdiği veriyi görür.</td>
</tr>
<tr>
<td>Hassas alanlar</td>
<td>TCKN, IBAN, maaş, özel nitelikli veriler ve disiplin açıklamaları firma başına ayrı anahtarla şifreli (AES-256) saklanır.</td>
</tr>
<tr>
<td>Görüntüleme kaydı</td>
<td>Şifreli bir ücret veya banka alanının açılması, değeri yazılmadan denetim kaydına geçer.</td>
</tr>
<tr>
<td>Veri kopyası</td>
<td>Firma verisinin kopyasını yalnızca Firma Sahibi, şifresini yeniden yazarak indirebilir. Hassas alanlar ayrıca seçilmedikçe eklenmez; her indirme denetim kaydına geçer.</td>
</tr>
<tr>
<td>Destek erişimi</td>
<td>Destek ekibi firmanın paneline yalnızca firma süreli izin verirse girer. Her giriş gerekçe ister ve en çok 1 saat sürer; kimlik, ücret, sağlık ve disiplin bilgileri kapalıdır. Firma kimin girdiğini ve ne yaptığını panelinde görür.</td>
</tr>
<tr>
<td>İletim</td>
<td>Web sitesi, paneller ve API şifreli bağlantı (TLS) üzerinden çalışır.</td>
</tr>
<tr>
<td>Giriş güvenliği</td>
<td>Tekrarlanan hatalı girişte hesap geçici olarak kilitlenir. Giriş ve kayıt formlarında bot koruması vardır.</td>
</tr>
<tr>
<td>Geçici kodlar</td>
<td>İlk giriş ve şifre yenileme kodlarının kendisi değil, anahtarlı özeti saklanır; kodların süresi sınırlıdır.</td>
</tr>
<tr>
<td>Motivera ekibi</td>
<td>Motivera&#39;nın yönetim paneline iki adımlı doğrulama olmadan erişilemez.</td>
</tr>
<tr>
<td>Bildirimler</td>
<td>Motivera, telefon bildirimlerine kişi adı veya form değeri eklemez. Firmanın yazdığı duyuru, evrak ve görev başlıkları olduğu gibi görünür.</td>
</tr>
<tr>
<td>Kayıtlar</td>
<td>Uygulama kayıtlarına kişisel veri yazılmaması kuraldır. Yazılım hataları Sentry ile izlenir; giden alanlar izin listesiyle sınırlıdır, ekran kaydı alınmaz.</td>
</tr>
<tr>
<td>Silme</td>
<td>Kilitli dönem bitince firma verisinin silinmesini Motivera ekibi onaylar. Kayıtlar, şifreleme anahtarı ve yalnızca o firmaya ait giriş hesapları tek işlemde silinir, yüklenen dosyalar ardından saatlik çalışan görevle temizlenir. Eski veritabanı yedekleri kendi saklama süreleri dolunca silinir.</td>
</tr>
</tbody></table>
<h2>3. Veriler nerede?</h2>
<p>Veritabanı ve dosyalar Almanya&#39;da (Frankfurt) tutulur. Kullanılan tüm sağlayıcılar, amaçları ve konumları <a href="/kullanim-kosullari">Kullanım Koşulları</a> 5.4&#39;teki tek ve güncel listededir. Sağlayıcıların kendi güvenlik ve gizlilik sayfaları:</p>
<ul>
<li><a href="https://supabase.com/security">Supabase</a></li>
<li><a href="https://www.hostinger.com/legal/privacy-policy">Hostinger</a></li>
<li><a href="https://resend.com/security">Resend</a></li>
<li><a href="https://www.cloudflare.com/trust-hub/">Cloudflare</a></li>
<li><a href="https://polar.sh/legal/privacy">Polar</a></li>
<li><a href="https://expo.dev/privacy">Expo</a></li>
<li><a href="https://spechy.com/tr/legal/kvkk">Spechy</a></li>
<li><a href="https://sentry.io/trust/">Sentry</a></li>
</ul>
<h2>4. Henüz olmayanlar</h2>
<p>Karar verirken bilmeniz gerektiğini düşündüğümüz konular:</p>
<ul>
<li>Motivera&#39;nın kendisine ait ISO 27001, SOC 2 veya benzeri bağımsız bir belgesi yoktur. Sağlayıcıların belgeleri Motivera&#39;yı kapsamaz.</li>
<li>Bağımsız bir sızma testi henüz yaptırılmadı.</li>
<li>Veritabanı yedekleri şu an elle alınır; otomatik ve sürekli yedekleme planlanıyor.</li>
<li>Yurt dışındaki sağlayıcılar için aktarım dayanağının (standart sözleşme gibi) belgelenmesi sağlayıcı bazında değerlendiriliyor.</li>
<li>Yüklenen dosyalarda zararlı yazılım taraması yoktur.</li>
<li>Belirli bir erişilebilirlik oranı (SLA) taahhüt edilmez.</li>
</ul>
<p>Bu listedeki bir iş tamamlandığında sayfa güncellenir.</p>
<h2>5. Veri ihlali olursa</h2>
<p>Firma verisini etkileyen bir ihlali öğrendiğimizde Firma Sahibi&#39;ni gecikmeden bilgilendiririz ve Kurul&#39;a ve ilgili kişilere yapılacak bildirimler için gereken bilgiyi veririz. Ayrıntı: <a href="/veri-isleme-sozlesmesi">Veri İşleme Sözleşmesi</a> 6. madde.</p>
<h2>6. Belgeler</h2>
<ul>
<li><a href="/kvkk-aydinlatma">KVKK Aydınlatma Metni</a></li>
<li><a href="/gizlilik-politikasi">Gizlilik Politikası</a></li>
<li><a href="/cerez-politikasi">Çerez Politikası</a></li>
<li><a href="/veri-isleme-sozlesmesi">Veri İşleme Sözleşmesi</a></li>
<li><a href="/guvenlik">Güvenlik Açığı Bildirimi</a></li>
</ul>
<h2>7. Sorularınız</h2>
<p>Satın alma öncesi güvenlik formu veya ek bilgi için <a href="mailto:hello@motivera.app">hello@motivera.app</a>, kişisel veriler için <a href="mailto:kvkk@motivera.app">kvkk@motivera.app</a> adresine yazabilirsiniz.</p>
c:[["children",{"s":"__PAGE__","h":160,"d":{"r":["$","$1","c",{"children":[[false,["$","$L10",null,{"lang":"tr","id":"y/guven-merkezi","plans":[{"name":"Başlangıç","tagline":"İzin ve onayı düzene sokmak isteyen küçük ekipler","badge":null,"isFeatured":false,"monthlyPrice":14000,"yearlyPrice":142800,"minSeats":5,"storageGb":2,"smsPerMonth":100,"flowLimit":10,"features":["hr_documents","flows","leave","announcements"],"highlights":[]},{"name":"Profesyonel","tagline":"Süreçlerini tek panelde yürüten büyüyen şirketler","badge":"Önerilen","isFeatured":true,"monthlyPrice":19000,"yearlyPrice":193800,"minSeats":10,"storageGb":10,"smsPerMonth":500,"flowLimit":50,"features":["hr_documents","hr_checklists","hr_payroll","hr_fields","flows","leave","advance","expense","announcements","chat","documents","assets","reports","training"],"highlights":["Canlı kullanıcı eğitimi"]},{"name":"Kurumsal","tagline":"Bütün modüllere ihtiyaç duyan yapılar","badge":null,"isFeatured":false,"monthlyPrice":29000,"yearlyPrice":295800,"minSeats":25,"storageGb":25,"smsPerMonth":2000,"flowLimit":null,"features":["hr_documents","hr_checklists","hr_payroll","hr_fields","hr_discipline","hr_special","flows","leave","advance","expense","announcements","chat","documents","assets","reports","training","survey","performance","api"],"highlights":[]}],"legal":{"title":"Güven Merkezi","version":"2.3","updated":"28 Aralık 2026","html":"$11","local":false}}]],["$L12","$L13","$L14","$L15"],"$L16"]}],"p":"$@17","v":null,"s":"$7"}}]]
a:[["children",{"s":{"n":"path","t":"oc","k":"guven-merkezi","s":["mobil"]},"h":131184,"d":{"r":["$","$1","c",{"children":[[["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/0jsnpxgrye7o3.css","precedence":"next"}]],["$","html",null,{"lang":"tr","suppressHydrationWarning":true,"children":[["$","head",null,{"children":["$","script",null,{"dangerouslySetInnerHTML":{"__html":"document.documentElement.classList.toggle(\"dark\",(localStorage.getItem(\"motivera-theme\")||(matchMedia(\"(prefers-color-scheme: dark)\").matches?\"dark\":\"light\"))===\"dark\")"}}]}],["$","body",null,{"children":["$","$L3",null,{"parallelRouterKey":"children","template":["$","$L4",null,{}]}]}]]}]]}],"p":"$@b","v":null,"s":"$7"},"c":"$Qc"}]]
8:[["children",{"s":"(site)","h":262256,"d":{"r":["$","$1","c",{"children":[null,["$","$L3",null,{"parallelRouterKey":"children","template":["$","$L4",null,{}],"notFound":[[["$","title",null,{"children":"404: This page could not be found."}],["$","div",null,{"style":"$0:t:t:d:r:props:children:1:props:notFound:0:1:props:style","children":["$","div",null,{"children":[["$","style",null,{"dangerouslySetInnerHTML":{"__html":"body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}"}}],["$","h1",null,{"className":"next-error-h1","style":"$0:t:t:d:r:props:children:1:props:notFound:0:1:props:children:props:children:1:props:style","children":404}],["$","div",null,{"style":"$0:t:t:d:r:props:children:1:props:notFound:0:1:props:children:props:children:2:props:style","children":["$","h2",null,{"style":"$0:t:t:d:r:props:children:1:props:notFound:0:1:props:children:props:children:2:props:children:props:style","children":"This page could not be found."}]}]]}]}]],[]]}]]}],"p":"$@9","v":"$6","s":"$7"},"c":"$Qa"}]]
0:{"t":{"t":{"s":"","h":262224,"d":{"r":["$","$1","c",{"children":[null,["$","$L3",null,{"parallelRouterKey":"children","template":["$","$L4",null,{}],"notFound":[[["$","title",null,{"children":"404: This page could not be found."}],["$","div",null,{"style":{"fontFamily":"system-ui,\"Segoe UI\",Roboto,Helvetica,Arial,sans-serif,\"Apple Color Emoji\",\"Segoe UI Emoji\"","height":"100vh","textAlign":"center","display":"flex","flexDirection":"column","alignItems":"center","justifyContent":"center"},"children":["$","div",null,{"children":[["$","style",null,{"dangerouslySetInnerHTML":{"__html":"body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}"}}],["$","h1",null,{"className":"next-error-h1","style":{"display":"inline-block","margin":"0 20px 0 0","padding":"0 23px 0 0","fontSize":24,"fontWeight":500,"verticalAlign":"top","lineHeight":"49px"},"children":404}],["$","div",null,{"style":{"display":"inline-block"},"children":["$","h2",null,{"style":{"fontSize":14,"fontWeight":400,"lineHeight":"49px","margin":0},"children":"This page could not be found."}]}]]}]}]],[]]}]]}],"p":"$@5","v":"$6","s":"$7"},"c":"$Q8"},"h":{"r":["$","$1","h",{"children":[null,["$","$L19",null,{"children":[["$","meta","0",{"charSet":"utf-8"}],["$","meta","1",{"name":"viewport","content":"width=device-width, initial-scale=1"}]]}],["$","$L1b",null,{"children":[["$","div",null,{"hidden":true,"children":["$","$1c",null,{"name":"Next.Metadata","children":[["$","title","0",{"children":"Güven merkezi | Motivera"}],["$","meta","1",{"name":"description","content":"Personel, talep ve onay süreçleri tek panelde ve telefonda."}],["$","link","2",{"rel":"canonical","href":"https://motivera.app/guven-merkezi"}],["$","link","3",{"rel":"alternate","hrefLang":"tr","href":"https://motivera.app/guven-merkezi"}],["$","link","4",{"rel":"alternate","hrefLang":"en","href":"https://motivera.app/en/trust-center"}],["$","link","5",{"rel":"alternate","hrefLang":"de","href":"https://motivera.app/de/trust-center"}],["$","link","6",{"rel":"alternate","hrefLang":"fr","href":"https://motivera.app/fr/centre-de-confiance"}],["$","link","7",{"rel":"alternate","hrefLang":"es","href":"https://motivera.app/es/centro-de-confianza"}],["$","meta","8",{"name":"google-site-verification","content":"hUCJPcw0e8XleIGrCMYm5VY0fpAQvDK2ZxAsIewNlnM"}],["$","meta","9",{"property":"og:title","content":"Güven merkezi | Motivera"}],["$","meta","10",{"property":"og:description","content":"Personel, talep ve onay süreçleri tek panelde ve telefonda."}],["$","meta","11",{"property":"og:url","content":"https://motivera.app/guven-merkezi"}],["$","meta","12",{"property":"og:site_name","content":"Motivera"}],["$","meta","13",{"property":"og:type","content":"website"}],["$","meta","14",{"name":"twitter:card","content":"summary"}],["$","meta","15",{"name":"twitter:title","content":"Güven merkezi | Motivera"}],["$","meta","16",{"name":"twitter:description","content":"Personel, talep ve onay süreçleri tek panelde ve telefonda."}],["$","link","17",{"rel":"icon","href":"/assets/motivera-emblem.svg"}],["$","$L1d","18",{}]]}]}],null]}],["$","meta",null,{"name":"next-size-adjust","content":""}]]}],"p":"$@1e","v":null,"s":"$7"}},"u":"$@1f","b":"nM6tGYawDMWj8v0jSm2Yg"}
20:I[59869,["$2"],"OutletBoundary"]
:HL["/_next/static/chunks/2gg1zegyg1shl.css","style"]
12:["$","link","0",{"rel":"stylesheet","href":"/_next/static/chunks/2gg1zegyg1shl.css","precedence":"next"}]
13:["$","script","script-0",{"src":"/_next/static/chunks/0zi0cqlx2sjtn.js","async":true}]
14:["$","script","script-1",{"src":"/_next/static/chunks/43ix1-ojfd-je.js","async":true}]
15:["$","script","script-2",{"src":"/_next/static/chunks/1b5bd92vlbjqs.js","async":true}]
16:["$","$L20",null,{"children":["$","$1c",null,{"name":"Next.MetadataOutlet","children":"$@21"}]}]
7:300
21:null
1f:true
7:C
b:"$undefined"
9:"$undefined"
5:"$undefined"
1e:"$undefined"
17:"$undefined"
