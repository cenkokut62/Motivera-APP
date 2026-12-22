# Duyuru kapakları

Duyuru türüne göre otomatik gösterilen kapaklar. Anahtar (`kind`) veritabanındaki `announcements.kind` değeridir; eşleşme `covers.json` içindedir.

- Oran 16:9. SVG `viewBox` 1600x900; JPG yedekleri 1600x900.
- Görsellerde yazı yoktur; başlığı uygulama gösterir.
- Güvenli alan: ortadaki 900x900 kare (x=350..1250). Ana simge 1:1 ve 4:3 orta kırpmada korunur; dikey kırpmada kontrol edin.
- Web: panel bu SVG'leri doğrudan içe aktarır (`apps/panel/src/pages/announcement-cover.tsx`).
- Mobil: en-boy oranını koruyun (16/9), germeyin; kırpma gerekiyorsa `cover`. React Native `react-native-svg`: `preserveAspectRatio="xMidYMid slice"`. Anlık bildirim görseli gibi SVG desteklenmeyen yerlerde JPG kullanın.
