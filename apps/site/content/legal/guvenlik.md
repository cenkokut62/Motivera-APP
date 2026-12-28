---
title: Güvenlik Açığı Bildirimi
version: 2.3
updated: 28 Aralık 2026
---

Motivera'da bir güvenlik açığı bulduysanız bize haber vermenizi isteriz. Bu sayfa neyi, nasıl bildirebileceğinizi ve hangi sınırlar içinde test yapabileceğinizi anlatır. Aldığımız önlemler [Güven Merkezi](/guven-merkezi)'ndedir.

## 1. Kapsam

Şu sistemlerdeki açıklar kapsam içindedir:

- motivera.app
- panel.motivera.app
- hq.motivera.app
- api.motivera.app
- Motivera mobil uygulaması

Özellikle ilgilendiğimiz konular: bir firmanın verisine başka bir firmadan erişim, yetki aşımı, kimlik doğrulama ve oturum hataları, şifreli alanların yetkisiz görüntülenmesi, sunucu tarafında kod veya sorgu çalıştırma, gizli anahtar sızıntısı.

## 2. Kapsam dışı

- Supabase, Hostinger, Cloudflare, Polar, Resend, Expo, Sentry, Spechy gibi sağlayıcıların kendi sistemleri; bunları ilgili sağlayıcıya bildirin
- Hizmet dışı bırakma, yük testi ve toplu istek gönderme
- Oltalama ve sosyal mühendislik, fiziksel erişim denemeleri
- Etkisi gösterilmeyen otomatik tarama çıktıları ve yalnızca sürüm bilgisi veren bulgular

## 3. Test kuralları

- Yalnızca kendi hesabınızda ve kendi oluşturduğunuz verilerle test yapın.
- Başkasına ait bir veriye rastlarsanız durun; veriyi kopyalamayın, değiştirmeyin, silmeyin, paylaşmayın ve bize bildirin.
- Açığı kanıtlamak için gerekenden ileri gitmeyin; kalıcı erişim bırakmayın.
- Hizmetin çalışmasını bozacak denemelerden kaçının.
- Açığı, giderilmeden ve bizimle konuşmadan yayımlamayın.

## 4. Nasıl bildirilir?

hello@motivera.app adresine **"Güvenlik bildirimi"** konusuyla yazın. Şunları eklemeniz işimizi hızlandırır:

- Etkilenen adres veya uygulama sürümü
- Adım adım nasıl tekrarlanacağı
- Olası etkisi
- Varsa ekran görüntüsü (başkalarına ait kişisel verileri kapatarak)

Makine tarafından okunabilir iletişim bilgisi: [/.well-known/security.txt](/.well-known/security.txt)

## 5. Bizden ne beklemelisiniz?

Bildirimi inceler, sonucunu size yazar, doğrulanan açıkları riskine göre sıraya alıp gideririz ve düzeltme tamamlandığında haber veririz. Sabit bir yanıt veya düzeltme süresi taahhüt etmiyoruz. Açığın kişisel verileri etkilediği anlaşılırsa ilgili firmalar gecikmeden bilgilendirilir ve KVKK'daki bildirim süreci işletilir.

## 6. İyi niyetli araştırma

Bu sayfadaki kurallara uyarak iyi niyetle yapılan araştırmayı [Kullanım Koşulları](/kullanim-kosullari)'nın 4. maddesinin ihlali saymayız ve bu nedenle hesabınızı kapatmaz, hukuki yola başvurmayız. Bu beyan yalnızca Motivera adınadır; üçüncü kişileri ve resmî makamları bağlamaz, kanuna aykırı bir eylemi hukuka uygun hale getirmez.

## 7. Ödül

Şu an para ödüllü bir programımız yok.

## 8. Kişisel veriler

Bildirimde verdiğiniz ad ve iletişim bilgisini yalnızca bildirimi değerlendirmek ve sizinle yazışmak için kullanırız. Ayrıntı: [KVKK Aydınlatma Metni](/kvkk-aydinlatma).
