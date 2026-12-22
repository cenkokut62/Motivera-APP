# Duyuru ikonları

Duyuru türünün küçük simgesi (liste satırı, etiket, bildirim satırı). Türün büyük görseli kapaktır: `brand/announcement-covers/`. Anahtar (`kind`) ikisinde de aynıdır; eşleşme `icons.json` içindedir.

- Kare (1:1), yuvarlatılmış köşe görselin içindedir; ayrıca maske uygulamayın.
- Web: SVG (`apps/panel/src/pages/announcement-icon.tsx`).
- Mobil: PNG üçlüsü React Native/Expo çözünürlük kuralına uygundur: `motivera-ikon-<kind>.png`, `@2x`, `@3x` (aynı taban adla `require`/`Image` otomatik seçer). `-1024.png` mağaza, bildirim görseli ve büyük kullanım içindir. Vektör gerekiyorsa SVG (`react-native-svg`).
