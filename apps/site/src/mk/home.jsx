/** @jsxImportSource ./i18n */
"use client";
import useEmblaCarousel from "@animate-ui/react/primitives/carousel";
import { MorphingText } from "@animate-ui/react/primitives/texts/morphing";
import { lang, tr } from "./i18n/core";
import { Shine } from "@animate-ui/react/primitives/effects/shine";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { DEMOS, Durum, Onay, Phone } from "./demos";
import { F, FAQ } from "./data";
import { card, usePlans, yearlyDiscount } from "./plans";
import {
  Clip,
  Cta,
  Icon,
  Reveal,
  Scramble,
  Shot,
  Spot,
  Win,
  Words,
  scrollToY,
  useCalm,
} from "./fx";

// Each language has its own headline: word order and gender do not survive word-by-word translation.
const HERO = {
  tr: [
    ["İzin talebi", "Avans talebi", "Masraf talebi", "Zimmet teslimi"],
    "kimde bekliyor,",
    "belli.",
  ],
  en: [
    ["Leave requests", "Advance requests", "Expense claims", "Asset handovers"],
    "who has it now?",
    "Clear.",
  ],
  de: [["Urlaubsantrag", "Vorschuss", "Spesenantrag", "Inventar"], "bei wem liegt es?", "Klar."],
  fr: [["Congés", "Avances", "Notes de frais", "Matériel"], "chez qui ? C'est", "clair."],
  es: [["Vacaciones", "Anticipos", "Gastos", "Equipos"], "¿quién lo tiene?", "Claro."],
};
function HeroTitle() {
  const [i, setI] = useState(0);
  const reduced = useCalm();
  const [words, mid, done] = HERO[lang];
  useEffect(() => {
    if (reduced) return;
    const t = setInterval(() => setI((v) => (v + 1) % words.length), 3000);
    return () => clearInterval(t);
  }, [reduced, words]);
  return (
    <h1 aria-label={`${words.join(", ")}: ${mid} ${done}`}>
      <span className="line morph" aria-hidden="true">
        {reduced ? words[0] : <MorphingText text={words[i]} />}
      </span>
      <span className="line" aria-hidden="true">
        {mid}{" "}
        <span className="done">
          {done}
          <svg viewBox="0 0 200 20" preserveAspectRatio="none">
            <motion.path
              d="M3 15 C 55 4, 130 3, 197 10"
              initial={{ pathLength: reduced ? 1 : 0 }}
              animate={{ pathLength: 1 }}
              transition={{ delay: 0.9, duration: 0.7, ease: "easeOut" }}
            />
          </svg>
        </span>
      </span>
    </h1>
  );
}
const HeroActs = () => (
  <div className="acts hero-acts">
    <Cta primary className="big-btn" href="#kayit">
      14 gün ücretsiz deneyin
      <i aria-hidden="true">
        <Icon name="ArrowRight" size={18} />
      </i>
    </Cta>
    <Cta className="big-btn ghost" href="#yolculuk">
      <i aria-hidden="true">
        <svg viewBox="0 0 12 12" width="12" height="12">
          <path d="M3 1.500 10.500 6 3 10.500z" fill="currentColor" />
        </svg>
      </i>
      Nasıl çalışır
    </Cta>
  </div>
);

function Hero() {
  const ref = useRef(null);
  const reduced = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  const rotateX = useTransform(p, [0, 0.45], [reduced ? 0 : 22, 0]);
  const scale = useTransform(p, [0, 0.45], [reduced ? 1 : 0.9, 1]);
  const up = useTransform(p, [0, 1], [0, reduced ? 0 : -260]);
  const down = useTransform(p, [0, 1], [0, reduced ? 0 : -90]);
  return (
    <section className="hero" ref={ref}>
      <div className="wrap">
        <HeroTitle />
        <div className="sub">
          <Reveal delay={150}>
            <p className="lead">
              Motivera, firmanızın yönetmeliğini onay akışına çevirir. Çalışan telefondan ister,
              yönetici onaylar, İK tek panelden izler.
            </p>
          </Reveal>
          <Reveal delay={300}>
            <HeroActs />
          </Reveal>
        </div>
        <Reveal delay={450}>
          <ul className="proof">
            {[
              ["CheckCheck", "14 gün bütün özellikler açık"],
              ["CloudDownload", "Personel listesi Excel'den gelir"],
              ["ShieldCheck", "KVKK'ya göre tasarlandı"],
            ].map(([ic, t]) => (
              <li key={t}>
                <Icon name={ic} size={20} />
                {t}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
      <div className="wrap stage">
        <motion.div
          style={{ rotateX, scale, transformPerspective: 1600, transformOrigin: "50% 0" }}
        >
          <Shine
            enableOnHover={false}
            loop
            delay={1200}
            loopDelay={5000}
            duration={1800}
            color="#ffffff"
            opacity={0.5}
            className="shinebox"
          >
            <Win>
              <Shot name="akis-editoru" style={{ aspectRatio: "16/9.4" }} />
            </Win>
          </Shine>
        </motion.div>
        <motion.div className="float f1" style={{ y: up }}>
          <i className="av">AŞ</i>
          <div>
            <b>Ayşe Şahin izin istedi</b>
            <span>4–6 Ocak, 3 gün</span>
          </div>
        </motion.div>
        <motion.div className="float f2" style={{ y: down }}>
          <i className="av ok">MK</i>
          <div>
            <b>Mehmet Kaya onayladı</b>
            <span>Takvime işlendi</span>
          </div>
        </motion.div>
        <Phone className="float-phone" style={{ y: up }} shot="talep" />
      </div>
    </section>
  );
}

function Statement() {
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.45"] });
  const reduced = useCalm();
  const words = tr(
    "İzin kâğıtta, avans e-postada, zimmet birinin Excel'inde. Motivera hepsini tek hatta toplar: her talebin sahibi, sırası ve kaydı vardır.",
  ).split(" ");
  const Word = ({ w, i }) => {
    const opacity = useTransform(
      scrollYProgress,
      [i / words.length, (i + 1) / words.length],
      [reduced ? 1 : 0.12, 1],
    );
    return <motion.span style={{ opacity }}>{w} </motion.span>;
  };
  return (
    <section className="statement wrap">
      <p ref={ref}>
        {words.map((w, i) => (
          <Word key={i} w={w} i={i} />
        ))}
      </p>
    </section>
  );
}

// One request travels the whole flow; scroll scrubs the line and moves the card.
const STEPS = [
  [
    "Çalışan ister",
    "Talep telefondan açılır; form sizin kurduğunuz alanlardan oluşur.",
    "Talep açıldı",
    "Telefondan, az önce",
  ],
  [
    "Şartlar bakılır",
    "Tutar, süre ve açık avans personel kartından ve yönetmelik değerlerinizden okunur.",
    "Şartlar sağlandı",
    "Kıdem, üst sınır, açık avans",
  ],
  [
    "Yönetici karar verir",
    "Süresi belli bir onay adımı. Süre dolarsa talep sahipsiz kalmaz.",
    "Yönetici onayında",
    "Mehmet Kaya, 48 iş saati içinde",
  ],
  [
    "Muhasebe öder",
    "Ödeme ve taksitler talebin geçmişine yazılır.",
    "Ödeme kaydedildi",
    "1. taksit Ocak maaşından",
  ],
  [
    "Herkes durumu görür",
    'Süreçte, onaylandı, reddedildi. Kimse İK\'ya "ne oldu" diye sormaz.',
    "Onaylandı",
    "Çalışana bildirim gitti",
  ],
];
const NODES = [
  ["Talep", 60, 50],
  ["Şartlar", 130, 170],
  ["Yönetici", 50, 290],
  ["Muhasebe", 130, 410],
  ["Sonuç", 60, 530],
];
const PATH = "M60 50 C 60 110 130 110 130 170 S 50 230 50 290 S 130 350 130 410 S 60 470 60 530";

function Story() {
  const track = useRef(null);
  const [step, setStep] = useState(0);
  const reduced = useCalm();
  const { scrollYProgress } = useScroll({ target: track, offset: ["start start", "end end"] });
  const draw = useSpring(useTransform(scrollYProgress, [0, 0.9], [0.02, 1]), {
    stiffness: 90,
    damping: 24,
  });
  useMotionValueEvent(scrollYProgress, "change", (v) =>
    setStep(Math.min(STEPS.length - 1, Math.floor(v * STEPS.length))),
  );
  const go = (i) => {
    const top = track.current.getBoundingClientRect().top + window.scrollY;
    scrollToY(top + ((i + 0.5) / STEPS.length) * (track.current.offsetHeight - window.innerHeight));
  };
  const [, , y] = NODES[step];
  return (
    <section id="yolculuk" className="story">
      <div className="wrap head">
        <Words text="Bir talebin yolculuğu" />
        <p className="lead">Kaydırın; bir avans talebi adım adım ilerlesin.</p>
      </div>
      {reduced && (
        <ol className="wrap plain">
          {STEPS.map(([t, d]) => (
            <li key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      )}
      <div className="track" ref={track} hidden={reduced}>
        <div className="pin wrap">
          <ol className="chap">
            {STEPS.map(([t, d], i) => (
              <li key={t} className={i === step ? "on" : i < step ? "done" : ""}>
                <button onClick={() => go(i)} aria-current={i === step ? "step" : undefined}>
                  {t}
                </button>
                <p>{d}</p>
              </li>
            ))}
          </ol>
          <div className="canvas">
            <svg viewBox="0 0 460 580" aria-hidden="true">
              <path d={PATH} className="rail" />
              <motion.path d={PATH} className="flow" style={{ pathLength: reduced ? 1 : draw }} />
              {NODES.map(([n, nx, ny], i) => (
                <g
                  key={n}
                  transform={`translate(${nx} ${ny})`}
                  className={i <= step ? "node on" : "node"}
                >
                  <motion.circle r="17" animate={{ scale: i === step ? 1.25 : 1 }} />
                  {i < step && <path d="M-6 0l4 4 8-8" />}
                  {i === step && <circle className="dot" r="5" />}
                  <text y="38" textAnchor="middle">
                    {n}
                  </text>
                </g>
              ))}
            </svg>
            <motion.div
              className="ticket"
              animate={{ top: `${(Math.min(Math.max(y, 120), 460) / 580) * 100}%` }}
              transition={{ type: "spring", stiffness: 70, damping: 16 }}
              style={{ y: "-50%" }}
            >
              <div className="who">
                <i className="av">CÖ</i>
                <div>
                  <strong>Can Öztürk, maaş avansı</strong>
                  <span>18.000 ₺, 3 taksit</span>
                </div>
              </div>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={step}
                  initial={{ opacity: 0, y: 18, filter: "blur(8px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -18, filter: "blur(8px)" }}
                >
                  <b>
                    <Scramble text={STEPS[step][2]} run={step} />
                  </b>
                  <span>{STEPS[step][3]}</span>
                </motion.div>
              </AnimatePresence>
              <div className="steps5">
                {STEPS.map((_, i) => (
                  <i key={i} className={i <= step ? "on" : ""} />
                ))}
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}

const TILES = [
  ["c7", "akis", "Formu ve adımları siz kurarsınız.", <Shot name="akis-editoru" crop="flow" />],
  ["c5", "izin", "Bakiye ve ekip takvimi birlikte güncellenir.", "cal"],
  ["c5", "zimmet", "Kimde ne var, teslim alındı mı.", <Shot name="zimmet" crop="asset" />],
  [
    "c7",
    "personel",
    "Tek kayıt; hassas alanlar yetkiye bağlı.",
    <Shot name="personel" crop="people" />,
  ],
  [
    "c7",
    "duyuru",
    "Telefonda nasıl görüneceğini yazarken görün.",
    <Shot name="duyuru-editoru" crop="edit" />,
  ],
  ["c5", "avans", "Şartlar onaydan önce denetlenir.", "taksit-static"],
];
function Bento() {
  return (
    <section className="sec wrap" id="ozellikler">
      <div className="shead">
        <Words text="Her iş için ayrı ekran, hepsinde aynı düzen" />
        <Reveal>
          <p className="lead">
            Personel kartı her pakette var. Diğer modüller paketinize göre açılır.
          </p>
        </Reveal>
      </div>
      <div className="bento">
        {TILES.map(([span, k, text, vis], i) => (
          <Reveal key={k} delay={(i % 2) * 120} className={span}>
            <Spot as="a" className="tile" href={`#${k}`}>
              <div className="txt">
                <span className="ic">
                  <Icon name={F[k].icon} />
                </span>
                <h3>{F[k].name}</h3>
                <p>{text}</p>
              </div>
              <div className="media" data-morph>
                {vis === "cal" ? (
                  <DEMOS.cal />
                ) : vis === "taksit-static" ? (
                  <DEMOS.zincir v="sart" />
                ) : (
                  vis
                )}
              </div>
            </Spot>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

const SCREENS = [
  ["organizasyon", "Organizasyon yapısı"],
  ["personel-1", "Personel kartı"],
  ["evrak", "Evrak ve okuma onayı"],
  ["duyurular", "Duyurular"],
  ["egitimler", "Eğitimler"],
  ["perf-calibration", "Performans"],
  ["roller", "Roller ve yetkiler"],
];
function Screens() {
  const [ref, api] = useEmblaCarousel({ loop: true, align: "center", scale: 0.86 });
  return (
    <section className="screens">
      <div className="wrap shead">
        <Words text="Panelin içinden" />
        <div className="arrows">
          <button onClick={() => api?.scrollPrev()} aria-label="Önceki ekran">
            <Icon name="ArrowLeft" />
          </button>
          <button onClick={() => api?.scrollNext()} aria-label="Sonraki ekran">
            <Icon name="ArrowRight" />
          </button>
        </div>
      </div>
      <div className="embla" ref={ref}>
        <div className="embla__c">
          {SCREENS.map(([n, t]) => (
            <figure className="embla__s" key={n}>
              <Win>
                <Shot name={n} style={{ aspectRatio: "16/10" }} />
              </Win>
              <figcaption>{t}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

const ROLES = {
  Çalışan: [
    [{ shot: "izin" }, null],
    [
      ["İzin ve avans ister", "Formu doldurur, nerede beklediğini görür."],
      ["Duyuruyu okur", "Gerekiyorsa okudum onayı verir."],
      ["Zimmetini teslim alır", "Kendi onayıyla kayda geçer."],
    ],
  ],
  Yönetici: [
    [{ name: "Mehmet Kaya", label: "Bekleyen onay", value: "2 talep" }, <Onay />],
    [
      ["Bekleyenleri tek kutuda görür", "Onaylar ya da gerekçesiyle reddeder."],
      ["Ekip takvimine bakar", "Aynı günlerde kim izinli, karar öncesi görür."],
      ["Vekil bırakır", "Yokken onaylar beklemez."],
    ],
  ],
  İK: [
    null,
    [
      ["Akışları kurar", "Yönetmelik değişince yeni sürüm yayınlar."],
      ["Kartları yönetir", "Süresi yaklaşan evrak için bildirim alır."],
      ["Rapor alır", "Hazır tablolar, haftalık ya da aylık hatırlatma."],
    ],
  ],
};
function Roles() {
  const [role, setRole] = useState("Çalışan");
  const [screen, list] = ROLES[role];
  return (
    <section className="wrap" id="roller">
      <div className="roles">
        <div>
          <Words text="Çalışan telefonda, İK panelde" />
          <div className="pills" role="tablist">
            {Object.keys(ROLES).map((r) => (
              <button key={r} role="tab" aria-selected={r === role} onClick={() => setRole(r)}>
                {r === role && (
                  <motion.i
                    layoutId="role-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                )}
                <span>{r}</span>
              </button>
            ))}
          </div>
          <ul>
            {list.map(([b, s], i) => (
              <motion.li
                key={b}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.08 }}
              >
                <b>{b}</b>
                <span>{s}</span>
              </motion.li>
            ))}
          </ul>
        </div>
        <div className="rvis">
          <AnimatePresence mode="wait">
            <motion.div
              key={role}
              initial={{ opacity: 0, rotateY: -18, y: 30 }}
              animate={{ opacity: 1, rotateY: 0, y: 0 }}
              exit={{ opacity: 0, rotateY: 18 }}
              transition={{ duration: 0.45 }}
            >
              {screen ? (
                <Phone {...screen[0]}>{screen[1]}</Phone>
              ) : (
                <Win>
                  <Shot name="personel-1" crop="req" style={{ aspectRatio: "4/3.3" }} />
                </Win>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

// Field-level permission demo: what each role sees on the same record.
const VIEWERS = [
  ["team", "Ekip arkadaşı"],
  ["boss", "Yönetici"],
  ["payroll", "Ücret yetkilisi"],
];
const SECRETS = [
  ["TCKN", "100 000 001 46", "••• ••• ••• 46"],
  ["IBAN", "TR33 0006 1005 1978 6457 8413 26", "TR•• •••• •••• •••• •••• ••13 26"],
  ["Brüt ücret", "62.500 ₺", "••.••• ₺"],
];
const PROOFS = [
  ["LockKeyhole", "Kasada saklanır", "TCKN, IBAN ve ücret veritabanında şifreli durur."],
  ["Eye", "Her bakış iz bırakır", "Kim, hangi alanı, ne zaman açtı: denetim kaydında."],
  [
    "CloudDownload",
    "Kapıyı siz tutarsınız",
    "Verinizin tamamını istediğiniz gün panelden indirin.",
  ],
];
export function Trust() {
  const [who, setWho] = useState("boss");
  const [open, setOpen] = useState({});
  const [log, setLog] = useState([]);
  const may = who === "payroll";
  const pick = (k) => {
    setWho(k);
    setOpen({});
  };
  const show = (f) => {
    if (!open[f]) setLog((l) => [{ f, id: Date.now() }, ...l].slice(0, 3));
    setOpen((o) => ({ ...o, [f]: !o[f] }));
  };
  return (
    <section className="sec wrap" id="guven">
      <div className="vault">
        <div className="vault-copy">
          <Words text="Maaş bilgisi meraka açık değil" />
          <p className="lead">Aynı personel kartı, bakana göre değişir. Rol seçin ve deneyin.</p>
          <ul>
            {PROOFS.map(([ic, t, d]) => (
              <li key={t}>
                <span className="ic">
                  <Icon name={ic} size={20} />
                </span>
                <div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="vault-card">
          <div className="seg" role="tablist">
            {VIEWERS.map(([k, n]) => (
              <button
                key={k}
                role="tab"
                aria-selected={who === k}
                aria-pressed={who === k}
                onClick={() => pick(k)}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="who">
            <i className="av">CÖ</i>
            <div>
              <strong>Can Öztürk</strong>
              <span>Satış Uzmanı</span>
            </div>
          </div>
          <dl>
            {SECRETS.map(([f, value, mask]) => (
              <div key={f} className={open[f] ? "seen" : ""}>
                <dt>{f}</dt>
                <dd>
                  <Scramble text={open[f] ? value : mask} run={`${who}${!!open[f]}`} />
                </dd>
                {may ? (
                  <button
                    type="button"
                    onClick={() => show(f)}
                    aria-label={`${f}: ${open[f] ? "Gizle" : "Göster"}`}
                  >
                    <Icon name={open[f] ? "Lock" : "Eye"} size={17} />
                  </button>
                ) : (
                  <span className="no">
                    <Icon name="LockKeyhole" size={15} />
                    Yetki yok
                  </span>
                )}
              </div>
            ))}
          </dl>
          <div className="vault-log" aria-live="polite">
            <h4>Denetim kaydı</h4>
            {!log.length && <p>Bir alanı açtığınızda burada görünür.</p>}
            <AnimatePresence initial={false}>
              {log.map((r) => (
                <motion.p
                  key={r.id}
                  layout
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                >
                  <i />
                  <b>Elif Kaya</b> <span>{r.f}</span> <em>Görüntüledi, az önce</em>
                </motion.p>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Pricing() {
  const [yearly, setYearly] = useState(false);
  const reduced = useCalm();
  const [n, setN] = useState(25);
  const plans = usePlans();
  const off = yearlyDiscount(plans);
  const least = plans.length ? Math.min(...plans.map((p) => p.minSeats)) : 5;
  return (
    <section className="sec wrap" id="fiyat">
      <div className="shead">
        <Words text="Çalışan başına, tek kalem" />
        <div className="calc">
          <div className="seg bill">
            <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>
              Aylık
            </button>
            <Shine
              enable={!reduced}
              enableOnHover={false}
              loop
              delay={900}
              loopDelay={2600}
              duration={1100}
              color="#ffffff"
              opacity={0.75}
              className="yrshine"
            >
              <button
                type="button"
                className="yr"
                aria-pressed={yearly}
                onClick={() => setYearly(true)}
              >
                Yıllık{off && <em>{`%${off} indirim`}</em>}
              </button>
            </Shine>
          </div>
          <label>
            Kaç çalışanınız var?{" "}
            <b>
              <SlidingNumber number={n} />
            </b>
          </label>
          <input
            type="range"
            min={least}
            max="250"
            step="5"
            value={n}
            onChange={(e) => setN(+e.target.value)}
          />
        </div>
      </div>
      {!plans.length && (
        <p className="lead">Güncel fiyatlar şu an gösterilemiyor. Biraz sonra yeniden deneyin.</p>
      )}
      <div className="plans">
        {plans.map((p, i) => {
          const kurus = yearly ? p.yearlyPrice : p.monthlyPrice;
          const total = kurus * Math.max(n, p.minSeats);
          const { plus, list } = card(plans, i);
          return (
            <Reveal key={p.name} delay={i * 120}>
              <Spot className={`plan ${p.isFeatured ? "hot" : ""}`}>
                {p.isFeatured && (
                  <span className="ribbon">
                    <Icon name="CheckCheck" size={16} />
                    {lang === "tr" && p.badge ? p.badge : "Önerilen paket"}
                  </span>
                )}
                <div className="phd">
                  <h3>{p.name}</h3>
                  {lang === "tr" && <p>{p.tagline}</p>}
                </div>
                <div>
                  <span className="price">
                    ₺<Money kurus={kurus} />
                  </span>
                  <small>/ çalışan / {yearly ? "yıl" : "ay"}, vergiler dahil</small>
                </div>
                <div className="sum">
                  <span>{Math.max(n, p.minSeats)} kişi için</span>
                  <b>
                    ₺<Money kurus={total} /> / {yearly ? "yıl" : "ay"}
                  </b>
                  <small>En az {p.minSeats} kişi</small>
                </div>
                <ul>
                  {plus && <li className="plus">{plus}</li>}
                  {list.map(([ic, x]) => (
                    <li key={x}>
                      <i>
                        <Icon name={ic} size={17} />
                      </i>
                      {x}
                    </li>
                  ))}
                </ul>
                <Cta primary={p.isFeatured} href="#kayit">
                  14 gün ücretsiz deneyin
                </Cta>
              </Spot>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

const Money = ({ kurus }) => (
  <SlidingNumber
    number={kurus / 100}
    decimalPlaces={kurus % 100 ? 2 : 0}
    decimalSeparator=","
    thousandSeparator="."
  />
);

function Faq() {
  const [open, setOpen] = useState(0);
  const off = yearlyDiscount(usePlans());
  const price = off
    ? `Aktif çalışan sayısı üzerinden. Her paketin en az kişi sayısı vardır; yıllık ödemede %${off} indirim uygulanır.`
    : null;
  return (
    <section className="wrap faq" id="sss">
      <Words text="Aklınızdaki sorular" />
      <div>
        {FAQ.map(([q, a], i) => (
          <div className="q" key={q}>
            <button aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
              {q}
              <motion.i animate={{ rotate: open === i ? 45 : 0 }}>+</motion.i>
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  style={{ overflow: "hidden" }}
                >
                  <p>{(i === 1 && price) || a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Home() {
  return (
    <main>
      <Hero />
      <Statement />
      <Story />
      <Bento />
      <Screens />
      <Roles />
      <section className="sec wrap">
        <div className="shead">
          <Words text="Üç adımda ilk onay" />
          <Reveal>
            <p className="lead">Panel, neyin eksik kaldığını menünün altında size gösterir.</p>
          </Reveal>
        </div>
        <div className="three">
          {[
            ["Listenizi aktarın", "Excel dosyanızı yükleyin, personel kartları oluşsun."],
            ["Şemayı kurun", "Departmanları ve kimin kime bağlı olduğunu belirleyin."],
            ["Akışı yayınlayın", "Hazır bir şablonu açın, yönetmeliğinize göre değiştirin."],
          ].map(([t, d], i) => (
            <div key={t}>
              <motion.i
                initial={{ scaleX: 0 }}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ delay: i * 0.45, duration: 0.5, ease: "linear" }}
              />
              <Reveal delay={i * 450}>
                <span className="num">{i + 1}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </Reveal>
            </div>
          ))}
        </div>
      </section>
      <Trust />
      <Pricing />
      <Faq />
      <section className="wrap" id="kayit">
        <Clip className="cta-clip">
          <div className="cta">
            <div>
              <Words text="İlk talebi bu hafta telefondan alın" />
              <p className="lead">14 gün boyunca bütün özellikler açık.</p>
              <ul>
                {[
                  ["CloudDownload", "Personel listenizi Excel'den aktarın"],
                  ["Route", "Hazır akış şablonunu yayınlayın"],
                  ["CheckCheck", "İlk onayı telefondan verin"],
                ].map(([ic, t], i) => (
                  <motion.li
                    key={t}
                    initial={{ opacity: 0, x: -16 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: 0.3 + i * 0.25 }}
                  >
                    <i>
                      <Icon name={ic} size={18} />
                    </i>
                    {t}
                  </motion.li>
                ))}
              </ul>
              <div className="acts">
                <Cta primary className="big-btn" href="#kayit">
                  Ücretsiz deneyin
                  <i aria-hidden="true">
                    <Icon name="ArrowRight" size={18} />
                  </i>
                </Cta>
                <Cta className="big-btn ghost dark" href="#y/iletisim">
                  <i aria-hidden="true">
                    <Icon name="Phone" size={18} />
                  </i>
                  Bize ulaşın
                </Cta>
              </div>
            </div>
            <div className="cta-stack" aria-hidden="true">
              <Phone
                className="back"
                shot="izin"
                initial={{ y: 160, rotate: 0 }}
                whileInView={{ y: 70, rotate: -9 }}
                viewport={{ once: true }}
                transition={{ type: "spring", stiffness: 50 }}
              />
              <Phone
                className="front"
                shot="talepler"
                initial={{ y: 200, rotate: 0 }}
                whileInView={{ y: 40, rotate: 5 }}
                viewport={{ once: true }}
                transition={{ type: "spring", stiffness: 60, delay: 0.15 }}
              />
            </div>
          </div>
        </Clip>
      </section>
    </main>
  );
}
