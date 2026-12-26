/** @jsxImportSource ./i18n */
"use client";
// Drawn, clickable screens for modules without a screenshot. Sample data only.
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { TypingText, TypingTextCursor } from "@animate-ui/react/primitives/texts/typing";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { Icon, Scramble } from "./fx";

const Card = ({ title, note, children, className = "" }) => (
  <div className={`art ${className}`}>
    {title && <b className="t">{title}</b>}
    {children}
    {note && <p className="note">{note}</p>}
  </div>
);
const Row = ({ a, b, c, tone = "" }) => (
  <div className="r">
    <span>
      {a}
      <small>{b}</small>
    </span>
    {c && <em className={tone}>{c}</em>}
  </div>
);
const money = (n) => (
  <>
    <SlidingNumber number={n} thousandSeparator="." /> ₺
  </>
);

function Cal() {
  const rows = [
    ["Ayşe Yıldırım", 2, 5],
    ["Burak Şahin", 7, 9],
    ["Can Öztürk", 5, 7, 1],
    ["Elif Demir", 9, 12],
    ["Deniz Aksoy", 3, 4, 1],
  ];
  return (
    <Card title="Ocak 2027, Satış ekibi" note="Dolu: onaylı. Taralı: onay bekliyor.">
      <div className="tl">
        <span />
        {[4, 5, 6, 7, 8, 11, 12, 13, 14, 15].map((d) => (
          <b key={d}>{d}</b>
        ))}
      </div>
      {rows.map(([n, a, z, wait], k) => (
        <div className="tl" key={n}>
          <span>{n}</span>
          <motion.i
            className={wait ? "w" : ""}
            style={{ gridColumn: `${a}/${z}`, originX: 0 }}
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 + k * 0.1, duration: 0.5 }}
          />
        </div>
      ))}
    </Card>
  );
}
function Taksit() {
  const [tutar, setTutar] = useState(18000);
  const [n, setN] = useState(3);
  const each = Math.round(tutar / n);
  return (
    <Card note="Taksit sayısını ve üst sınırı firmanın kuralı belirler.">
      <b className="t">Maaş avansı</b>
      <div className="big">{money(tutar)}</div>
      <input
        type="range"
        min="3000"
        max="45000"
        step="1000"
        value={tutar}
        onChange={(e) => setTutar(+e.target.value)}
        aria-label="Avans tutarı"
      />
      <div className="seg">
        {[1, 2, 3, 6].map((x) => (
          <button key={x} aria-pressed={x === n} onClick={() => setN(x)}>
            {x} taksit
          </button>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {Array.from({ length: n }, (_, i) => (
          <motion.div
            key={i}
            layout
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            style={{ overflow: "hidden" }}
          >
            <Row
              a={`${i + 1}. taksit`}
              b={`${["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran"][i]} 2027 maaşından`}
              c={money(i === n - 1 ? tutar - each * (n - 1) : each)}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </Card>
  );
}
function Masraf() {
  const all = [
    ["Ulaşım", "Uçak bileti, fiş ekli", 3240],
    ["Konaklama", "1 gece, fiş ekli", 2150],
    ["Yemek", "KDV %10", 480],
    ["Taksi", "Fiş ekli", 620],
  ];
  const [count, setCount] = useState(2);
  return (
    <Card title="Ankara bayi ziyareti" note="Satış bölümü aylık bütçesinden düşülür.">
      <AnimatePresence initial={false}>
        {all.slice(0, count).map(([a, b, c]) => (
          <motion.div
            key={a}
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
          >
            <Row a={a} b={b} c={money(c)} />
          </motion.div>
        ))}
      </AnimatePresence>
      <div className="total">
        <span>Toplam</span>
        <strong>{money(all.slice(0, count).reduce((s, r) => s + r[2], 0))}</strong>
      </div>
      <button className="btn sm" onClick={() => setCount(count === all.length ? 2 : count + 1)}>
        {count === all.length ? "Baştan al" : "Satır ekle"}
      </button>
    </Card>
  );
}
function Rapor() {
  const sets = { Ekim: [48, 66, 30, 71], Kasım: [55, 74, 41, 80], Aralık: [62, 81, 34, 93] };
  const [m, setM] = useState("Aralık");
  return (
    <Card
      title="Bölüm bütçesi kullanımı"
      note="CSV olarak iner; haftalık ya da aylık hatırlatma kurarsınız."
    >
      <div className="seg">
        {Object.keys(sets).map((k) => (
          <button key={k} aria-pressed={k === m} onClick={() => setM(k)}>
            {k}
          </button>
        ))}
      </div>
      {["Satış", "Üretim", "İnsan kaynakları", "Lojistik"].map((n, i) => (
        <div className="bar2" key={n}>
          <span>{n}</span>
          <i>
            <motion.u
              initial={{ width: 0 }}
              whileInView={{ width: `${sets[m][i]}%` }}
              viewport={{ once: true }}
              transition={{ type: "spring", stiffness: 90, damping: 18 }}
            />
          </i>
          <em>
            %<SlidingNumber number={sets[m][i]} />
          </em>
        </div>
      ))}
    </Card>
  );
}
function Liste() {
  const tasks = [
    ["Sözleşme imzalatıldı", "İnsan kaynakları"],
    ["Dizüstü bilgisayar zimmetlendi", "Bilgi işlem"],
    ["İş güvenliği eğitimi", "Üretim müdürü"],
    ["Servis güzergâhı eklendi", "İdari işler"],
  ];
  const [done, setDone] = useState([0, 1]);
  return (
    <Card title="İşe giriş: Deniz Aksoy">
      <div className="meter">
        <motion.u animate={{ width: `${(done.length / tasks.length) * 100}%` }} />
      </div>
      {tasks.map(([a, b], i) => {
        const on = done.includes(i);
        return (
          <button
            className={`task ${on ? "on" : ""}`}
            key={a}
            aria-pressed={on}
            onClick={() => setDone(on ? done.filter((x) => x !== i) : [...done, i])}
          >
            <i>
              <svg viewBox="0 0 20 20">
                <motion.path
                  d="M4 10l4 4 8-8"
                  animate={{ pathLength: on ? 1 : 0 }}
                  initial={false}
                />
              </svg>
            </i>
            <span>
              {a}
              <small>{b}</small>
            </span>
          </button>
        );
      })}
    </Card>
  );
}
function Disiplin() {
  const [open, setOpen] = useState(false);
  return (
    <Card title="Disiplin kaydı" note="Her açılış kaydedilir.">
      <Row a="Yazılı uyarı" b="Karar tarihi 3 Aralık 2026" c="Tebliğ edildi" />
      <div className="r">
        <span>
          Açıklama
          <small>
            {open ? (
              <Scramble text="Vardiya giriş saati kuralı hatırlatıldı." run={1} />
            ) : (
              "••••••• ••••• ••••• ••••••"
            )}
          </small>
        </span>
        <button className="btn sm" onClick={() => setOpen(!open)}>
          {open ? "Gizle" : "Göster"}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <Row a="Görüntüleme kaydedildi" b="Elif Kaya, az önce" />
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
function Sohbet() {
  const [msgs, setMsgs] = useState([
    ["Bursa sevkiyatı yarına kaldı, müşteriye haber verelim.", "Burak"],
    ["Arıyorum. Teslim tarihini de güncellerim.", "Siz"],
  ]);
  const [text, setText] = useState("");
  return (
    <Card title="Satış ekibi">
      <div className="msgs">
        {msgs.map(([m, who], i) => (
          <motion.div
            layout
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className={`msg ${who === "Siz" ? "me" : ""}`}
            key={i}
          >
            {m}
            <small>{who}</small>
          </motion.div>
        ))}
      </div>
      <form
        className="send"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) setMsgs([...msgs.slice(-3), [text.trim(), "Siz"]]);
          setText("");
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Mesaj yazın"
          aria-label="Mesaj"
        />
        <button className="btn p sm">Gönder</button>
      </form>
    </Card>
  );
}
const Api = () => (
  <Card className="code" note="Alan adları temsilidir. API yalnızca okur.">
    <b className="t">Firma API, örnek yanıt</b>
    <pre>
      <TypingText
        inView
        inViewOnce
        duration={18}
        text={
          '{\n  "bolum": "Satış",\n  "personel": [\n    { "sicil": "S-004", "ad": "Elif Demir" },\n    { "sicil": "S-005", "ad": "Burak Şahin" }\n  ]\n}'
        }
      >
        <TypingTextCursor />
      </TypingText>
    </pre>
  </Card>
);
const CHAINS = {
  org: [
    "Bu talebi kim onaylar?",
    "Sıra organizasyon şemasından bulunur.",
    [
      ["CÖ", "Can Öztürk", "Talep eden, Satış", "İstedi"],
      ["MK", "Mehmet Kaya", "Satış Müdürü", "Sırada", "wait"],
      ["AY", "Ayşe Yıldırım", "Genel Müdür", "Sonra"],
    ],
  ],
  sart: [
    "Onaydan önce şartlar",
    "Koşulları ve sınırları firma belirler.",
    [
      ["1", "Çalışma süresi", "İşe giriş tarihinden okunur", "Sağlandı", "ok"],
      ["2", "Üst sınır", "Yönetmelik değerinden", "Sağlandı", "ok"],
      ["3", "Açık avans", "Personel kaydından", "Yok", "ok"],
    ],
  ],
  masraf: [
    "Ankara bayi ziyareti, geçmiş",
    "Kim, ne zaman: hepsi talebin içinde.",
    [
      ["BŞ", "Burak Şahin", "3 fişle talep açtı", "4 Ara"],
      ["MK", "Mehmet Kaya", "Onayladı", "5 Ara", "ok"],
      ["ZA", "Zeynep Arslan", "Ödemeyi kaydetti", "8 Ara", "ok"],
    ],
  ],
  liste: [
    "Deniz Aksoy'un ilk günü",
    "Geciken görevin sahibine hatırlatma gider.",
    [
      ["İK", "Sözleşme", "Elif Kaya", "Tamam", "ok"],
      ["Bİ", "Dizüstü bilgisayar", "Bilgi işlem", "Tamam", "ok"],
      ["ÜM", "İş güvenliği eğitimi", "Üretim müdürü", "Gecikti", "no"],
    ],
  ],
  disiplin: [
    "Dosyanın adımları",
    "Her adım tarihiyle aynı dosyada durur.",
    [
      ["1", "Tutanak", "1 Aralık", "Eklendi", "ok"],
      ["2", "Savunma", "2 Aralık", "Alındı", "ok"],
      ["3", "Karar", "3 Aralık, yazılı uyarı", "Verildi", "ok"],
      ["4", "Tebliğ", "4 Aralık", "Yapıldı", "ok"],
    ],
  ],
  sohbet: [
    "Konuşmalar",
    "Yalnızca panel yetkisi olanlar katılır.",
    [
      ["SE", "Satış ekibi", "Grup, 6 kişi", "2 yeni", "wait"],
      ["MK", "Mehmet Kaya", "Teslim tarihini güncelledim.", "09.14"],
      ["İK", "İnsan kaynakları", "Grup, 3 kişi", "Dün"],
    ],
  ],
};
function Zincir({ v = "org" }) {
  const [title, note, rows] = CHAINS[v];
  return (
    <Card title={title} note={note}>
      <div className="chain">
        {rows.map(([av, a, b, c, t], i) => (
          <motion.div
            key={a}
            className="r"
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.18 }}
          >
            <i className="av">{av}</i>
            <span>
              {a}
              <small>{b}</small>
            </span>
            <em className={t}>{c}</em>
          </motion.div>
        ))}
      </div>
    </Card>
  );
}
export const Durum = () => (
  <Card title="Taleplerim">
    <Row a="Yıllık izin" b="4–6 Ocak, 3 gün" c="Onaylandı" tone="ok" />
    <Row a="Maaş avansı" b="Yönetici onayında" c="Süreçte" tone="wait" />
    <Row a="Masraf" b="Fiş eksik" c="Reddedildi" tone="no" />
  </Card>
);
const APPROVALS = {
  izin: [
    ["Ayşe Yıldırım, yıllık izin", "11–12 Ocak, 2 gün. Aynı günlerde ekipte 1 kişi izinli."],
    ["Burak Şahin, masraf", "5.870 ₺, 3 fiş", "48 iş saati"],
  ],
  avans: [
    ["Can Öztürk, maaş avansı", "18.000 ₺, 3 taksit. Açık avansı yok."],
    ["Elif Demir, iş avansı", "7.500 ₺, fuar gideri", "24 iş saati"],
  ],
};
export function Onay({ v = "izin" }) {
  const [state, setState] = useState(null);
  const [[who, detail], [who2, detail2, due]] = APPROVALS[v];
  return (
    <Card title="Onay bekleyen">
      <Row a={who} b={detail} />
      {state ? (
        <motion.div
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="acts"
        >
          <em className={state === "Onaylandı" ? "ok" : "no"}>{state}</em>
          <button className="btn sm" onClick={() => setState(null)}>
            Geri al
          </button>
        </motion.div>
      ) : (
        <div className="acts">
          <button className="btn p sm" onClick={() => setState("Onaylandı")}>
            Onayla
          </button>
          <button className="btn sm" onClick={() => setState("Reddedildi")}>
            Reddet
          </button>
        </div>
      )}
      <Row a={who2} b={detail2} c={due} tone="wait" />
    </Card>
  );
}
// Real app screenshots where we have one; a drawn screen for the rest (app images stay Turkish).
export function Phone({ shot, name, label, value, children, ...props }) {
  if (shot)
    return (
      <motion.div {...props} className={`phone real ${props.className ?? ""}`}>
        <div>
          <img src={`/assets/m/${shot}.jpg`} alt="Motivera mobil uygulaması ekranı" />
        </div>
      </motion.div>
    );
  return (
    <motion.div {...props} className={`phone ${props.className ?? ""}`}>
      <div>
        <div className="hello">
          <span>
            Günaydın<b>{name}</b>
          </span>
          <i className="av">
            {name
              .split(" ")
              .map((w) => w[0])
              .join("")}
          </i>
        </div>
        <div className="kpi">
          <span>{label}</span>
          <b>{value}</b>
        </div>
        {children}
        <nav aria-hidden="true">
          {[
            ["LayoutDashboard", "Ana sayfa"],
            ["ClipboardList", "Talepler"],
            ["Megaphone", "Duyurular"],
            ["UserRound", "Profil"],
          ].map(([ic, t], i) => (
            <span key={t} className={i ? "" : "on"}>
              <Icon name={ic} size={18} />
              {t}
            </span>
          ))}
        </nav>
      </div>
    </motion.div>
  );
}
export const DEMOS = {
  cal: Cal,
  taksit: Taksit,
  masraf: Masraf,
  rapor: Rapor,
  liste: Liste,
  disiplin: Disiplin,
  sohbet: Sohbet,
  api: Api,
  zincir: Zincir,
  durum: Durum,
  onay: Onay,
};
