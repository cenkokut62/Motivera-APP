/** @jsxImportSource ./i18n */
"use client";
import { ThemeToggler } from "@animate-ui/react/primitives/effects/theme-toggler";
import TR from "country-flag-icons/string/3x2/TR";
import GB from "country-flag-icons/string/3x2/GB";
import DE from "country-flag-icons/string/3x2/DE";
import FR from "country-flag-icons/string/3x2/FR";
import ES from "country-flag-icons/string/3x2/ES";
import { PAGES } from "./extra";
import { PlansContext } from "./plans";
import { lang, LANGS, LOGIN, parse, path, setLang, tr } from "./i18n/core";
import { titleOf } from "./titles";
import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import {
  ScrollProgress,
  ScrollProgressProvider,
} from "@animate-ui/react/primitives/scroll-progress";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DOCS, F, MENU } from "./data";
import { Cta, Icon, lenis, scrollToY, Shot, useLenis } from "./fx";
import { DEMOS } from "./demos";
import { Home } from "./home";
import { Feature, Legal } from "./pages";

const Brand = () => (
  <a className="brand" href="#home">
    <img className="e" src="/assets/motivera-emblem.svg" alt="" />
    <img className="w l" src="/assets/motivera-logo-on-light.svg" alt="Motivera" />
    <img className="w d" src="/assets/motivera-logo-on-dark.svg" alt="Motivera" />
  </a>
);

const FLAGS = { tr: TR, en: GB, de: DE, fr: FR, es: ES };
const Flag = ({ l }) => (
  <span className="flag" aria-hidden="true" dangerouslySetInnerHTML={{ __html: FLAGS[l] }} />
);
function LangPick({ onLang, up }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const off = (e) =>
      (e.type === "keydown" ? e.key === "Escape" : !ref.current.contains(e.target)) &&
      setOpen(false);
    addEventListener("pointerdown", off);
    addEventListener("keydown", off);
    return () => {
      removeEventListener("pointerdown", off);
      removeEventListener("keydown", off);
    };
  }, [open]);
  return (
    <div className={`lang ${up ? "up" : ""}`} ref={ref}>
      <button
        type="button"
        className="tool"
        aria-expanded={open}
        aria-label="Dil seçin"
        onClick={() => setOpen(!open)}
      >
        <Flag l={lang} />
        <b>{lang.toUpperCase()}</b>
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            initial={{ opacity: 0, y: up ? 8 : -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
          >
            {LANGS.map(([l, name]) => (
              <li key={l}>
                <button
                  type="button"
                  lang={l}
                  aria-current={l === lang}
                  onClick={() => {
                    setOpen(false);
                    onLang(l);
                  }}
                >
                  <Flag l={l} />
                  {name}
                  {l === lang && <Icon name="Check" size={16} />}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
const readTheme = () => (document.documentElement.classList.contains("dark") ? "dark" : "light");
function ThemeButton({ theme, setTheme }) {
  return (
    <ThemeToggler
      theme={theme}
      resolvedTheme={theme}
      direction="ttb"
      setTheme={(v) => {
        setTheme(v);
        document.documentElement.classList.toggle("dark", v === "dark");
        localStorage.setItem("motivera-theme", v);
      }}
    >
      {({ resolved, toggleTheme }) => (
        <button
          type="button"
          className="tool round"
          aria-label={resolved === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
          onClick={() => toggleTheme(resolved === "dark" ? "light" : "dark")}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.i
              key={resolved}
              initial={{ rotate: -90, scale: 0, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: 90, scale: 0, opacity: 0 }}
            >
              <Icon name={resolved === "dark" ? "Sun" : "Moon"} size={20} />
            </motion.i>
          </AnimatePresence>
        </button>
      )}
    </ThemeToggler>
  );
}

const item = { hidden: { opacity: 0, y: 10 }, show: { opacity: 1, y: 0 } };
const Item = ({ href, icon, title, text, onHover }) => (
  <HighlightItem value={href + title}>
    <motion.a variants={item} className="mi" href={href} onPointerEnter={onHover} onFocus={onHover}>
      <i>
        <Icon name={icon} size={20} />
      </i>
      <div>
        <b>{title}</b>
        <span>{text}</span>
      </div>
    </motion.a>
  </HighlightItem>
);
const Col = ({ title, children }) => (
  <motion.div variants={{ show: { transition: { staggerChildren: 0.035 } } }}>
    <h4>{title}</h4>
    {children}
  </motion.div>
);

function ProductMenu() {
  const [peek, setPeek] = useState("akis");
  const f = F[peek];
  const [kind, name] = f.kind.split(":");
  const Demo = DEMOS[kind];
  return (
    <div className="mgrid prod">
      {MENU.map(([h, ks]) => (
        <Col key={h} title={h}>
          {ks.map((k) => (
            <Item
              key={k}
              href={`#${k}`}
              icon={F[k].icon}
              title={F[k].name}
              text={F[k].short}
              onHover={() => setPeek(k)}
            />
          ))}
        </Col>
      ))}
      <a className="peek" href={`#${peek}`}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={peek}
            initial={{ opacity: 0, scale: 0.94, filter: "blur(8px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0 }}
          >
            <h3>{f.name}</h3>
            <p>{f.short}.</p>
            <div className="peek-media">{kind === "shot" ? <Shot name={name} /> : <Demo />}</div>
          </motion.div>
        </AnimatePresence>
      </a>
    </div>
  );
}
const SOL = [
  [
    "Rolünüze göre",
    [
      ["#personel", "UsersRound", "İK ekibi", "Kart, izin, belge ve onay tek yerde"],
      ["#akis", "CheckCheck", "Yöneticiler", "Bekleyen onaylar ve ekip takvimi"],
      ["#avans", "Wallet", "Muhasebe", "Avans, masraf ve ödeme kaydı"],
    ],
  ],
  [
    "İhtiyacınıza göre",
    [
      ["#akis", "Route", "Kağıt formdan kurtulmak", "Talebi telefondan alın"],
      ["#evrak", "BookText", "Yönetmeliği herkese okutmak", "Sürümlü evrak ve onay"],
      ["#liste", "ClipboardList", "İşe giriş ve çıkışı toplamak", "Görevler ve zimmet"],
    ],
  ],
];
const RES = [
  [
    "Yardım",
    [
      ["#y/islem-rehberi", "BookText", "İşlem rehberi", "Sık yapılan işler adım adım"],
      ["#sss", "Info", "Sık sorulan sorular", "Deneme, fiyat ve veri"],
      ["#y/iletisim", "Phone", "İletişim", "+90 850 450 0712"],
    ],
  ],
  [
    "Güven",
    [
      ["#y/guven-merkezi", "ShieldCheck", "Güven merkezi", "Altyapı ve uyum"],
      ["#y/guvenlik", "Lock", "Güvenlik", "Açık bildirimi ve önlemler"],
      ["#y/kvkk-aydinlatma", "FileText", "KVKK", "Aydınlatma metni"],
    ],
  ],
];
const Simple = ({ cols, side }) => (
  <div className="mgrid two">
    {cols.map(([h, list]) => (
      <Col key={h} title={h}>
        {list.map(([href, icon, t, d]) => (
          <Item key={t} href={href} icon={icon} title={t} text={d} />
        ))}
      </Col>
    ))}
    {side}
  </div>
);
const MENUS = {
  urun: ["Ürün", () => <ProductMenu />],
  cozum: [
    "Çözümler",
    () => (
      <Simple
        cols={SOL}
        side={
          <a className="peek" href="#roller">
            <h3>Ekibiniz telefondan, siz panelden</h3>
            <p>Aynı kayıt, iki ekran.</p>
            <div className="peek-media">
              <DEMOS.durum />
            </div>
          </a>
        }
      />
    ),
  ],
  kaynak: [
    "Kaynaklar",
    () => (
      <Simple
        cols={RES}
        side={
          <a className="peek" href="#guven">
            <h3>Veriniz sizin</h3>
            <p>Motivera veri işleyen, firmanız veri sorumlusudur.</p>
            <img className="emb" src="/assets/motivera-emblem.svg" alt="" />
          </a>
        }
      />
    ),
  ],
};

function Header({ route, onLang }) {
  const [theme, setTheme] = useState("light");
  useEffect(() => setTheme(readTheme()), []);
  const [open, setOpen] = useState(null);
  const [solid, setSolid] = useState(false);
  const timer = useRef();
  const hover = (id, ms) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(id), ms);
  };
  useEffect(() => setOpen(null), [route]);
  useEffect(() => {
    const s = () => setSolid(window.scrollY > 8);
    const k = (e) => e.key === "Escape" && setOpen(null);
    addEventListener("scroll", s, { passive: true });
    addEventListener("keydown", k);
    return () => {
      removeEventListener("scroll", s);
      removeEventListener("keydown", k);
    };
  }, []);
  useEffect(() => {
    if (open === "mob") lenis?.stop();
    else lenis?.start();
  }, [open]);
  const Panel = open && open !== "mob" ? MENUS[open][1] : null;
  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            className="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(null)}
          />
        )}
      </AnimatePresence>
      <header
        className={solid || open ? "line" : ""}
        onPointerLeave={(e) => e.pointerType === "mouse" && hover(null, 180)}
      >
        <div className="wrap bar">
          <Brand />
          <nav aria-label="Ana menü">
            <Highlight hover className="navhl" controlledItems mode="children" exitDelay={120}>
              {Object.entries(MENUS).map(([id, [label]]) => (
                <HighlightItem key={id} value={id}>
                  <button
                    aria-expanded={open === id}
                    onPointerEnter={(e) => e.pointerType === "mouse" && hover(id, open ? 40 : 110)}
                    onClick={() => {
                      clearTimeout(timer.current);
                      setOpen(id);
                    }}
                  >
                    {label}
                    <motion.i animate={{ rotate: open === id ? 225 : 45 }} />
                  </button>
                </HighlightItem>
              ))}
              {[
                ["#guven", "Güvenlik"],
                ["#fiyat", "Fiyatlar"],
              ].map(([h, l]) => (
                <HighlightItem key={h} value={h}>
                  <a href={h} onPointerEnter={() => hover(null, 80)}>
                    {l}
                  </a>
                </HighlightItem>
              ))}
            </Highlight>
          </nav>
          <div className="tools">
            <LangPick onLang={onLang} />
            <ThemeButton theme={theme} setTheme={setTheme} />
          </div>
          <a className="login" href={LOGIN}>
            <Icon name="UserRound" size={18} />
            Giriş yap
          </a>
          <a className="btn d" href="#kayit">
            <ShimmeringText
              key={theme}
              text="Ücretsiz deneyin"
              color="var(--on-d)"
              shimmeringColor="#8A68E8"
              duration={1.6}
            />
            <Icon name="ArrowRight" size={18} />
          </a>
          <button
            className="burger"
            aria-expanded={open === "mob"}
            onClick={() => setOpen(open === "mob" ? null : "mob")}
          >
            {open === "mob" ? "Kapat" : "Menü"}
          </button>
        </div>
        <AnimatePresence>
          {open && (
            <motion.div
              className="mega"
              key="mega"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0, 0, 1] }}
              onPointerEnter={() => clearTimeout(timer.current)}
              data-lenis-prevent
            >
              <div className="wrap">
                <Highlight hover className="mihl" controlledItems mode="children" exitDelay={80}>
                  <motion.div
                    key={open}
                    initial="hidden"
                    animate="show"
                    variants={{ show: { transition: { staggerChildren: 0.05 } } }}
                  >
                    {Panel ? (
                      <Panel />
                    ) : (
                      <>
                        <ProductMenu />
                        <div className="mob">
                          <a className="btn" href="#guven">
                            Güvenlik
                          </a>
                          <a className="btn" href="#fiyat">
                            Fiyatlar
                          </a>
                          <a className="btn" href="#sss">
                            Sorular
                          </a>
                          <a className="btn" href={LOGIN}>
                            <Icon name="UserRound" size={18} />
                            Giriş yap
                          </a>
                          <a className="btn p" href="#kayit">
                            14 gün ücretsiz deneyin
                          </a>
                        </div>
                      </>
                    )}
                  </motion.div>
                </Highlight>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>
    </>
  );
}

// Brand marks are drawn here; only accounts that exist are listed.
const SOCIAL = [
  [
    "LinkedIn",
    "https://www.linkedin.com/company/motiverapp/",
    <path
      d="M5.3 9.5h3v9.7h-3zM6.8 4.7a1.75 1.75 0 1 1 0 3.5 1.75 1.75 0 0 1 0-3.500zM10.400 9.500h2.900v1.300c.400-.800 1.500-1.600 3-1.600 3.100 0 3.400 2 3.400 4.600v5.400h-3v-4.900c0-1.200 0-2.600-1.600-2.600s-1.800 1.200-1.800 2.500v5h-2.900z"
      fill="currentColor"
    />,
  ],
  [
    "Instagram",
    "https://www.instagram.com/motiverapp/",
    <g fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="4" y="4" width="16" height="16" rx="5" />
      <circle cx="12" cy="12" r="3.6" />
      <path d="M16.6 7.4h.01" strokeWidth="2.6" strokeLinecap="round" />
    </g>,
  ],
  [
    "X",
    "https://x.com/motiverapp",
    <path
      d="M4.5 4.5h4.2l3.8 5.2 4.500-5.200h1.900l-5.500 6.400 6.100 8.600h-4.200l-4.100-5.700-4.900 5.700H4.400l6-6.900z"
      fill="currentColor"
    />,
  ],
];
const COLS = [
  [
    "Ürün",
    [
      ...["akis", "izin", "masraf", "zimmet", "personel"].map((k) => [k, F[k].name]),
      ["ozellikler", "Tüm modüller"],
    ],
  ],
  [
    "Keşfedin",
    [
      ["yolculuk", "Nasıl çalışır"],
      ["roller", "Roller"],
      ["guven", "Güvenlik"],
      ["fiyat", "Fiyatlar"],
      ["sss", "Sık sorulanlar"],
    ],
  ],
  [
    "Yasal",
    [
      ...["kvkk-aydinlatma", "gizlilik-politikasi", "kullanim-kosullari", "cerez-politikasi"]
        .map((id) => DOCS.find(([k]) => k === id))
        .filter(Boolean)
        .map(([k, n]) => [`y/${k}`, n]),
      ["y/islem-rehberi", "İşlem rehberi"],
      ["y/iletisim", "İletişim"],
      [`y/${DOCS[0][0]}`, "Tüm metinler"],
    ],
  ],
];
// The wordmark is the logo file itself used as a mask; the light follows the pointer.
function Sign() {
  return (
    <div
      className="wrap sign"
      aria-hidden="true"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      <i />
      <i />
    </div>
  );
}
function Footer({ onLang }) {
  return (
    <footer>
      <div className="wrap fgrid">
        <div>
          <img className="flogo" src="/assets/motivera-logo-on-dark.svg" alt="Motivera" />
          <p>Personel, talep ve onay süreçleri tek panelde ve telefonda.</p>
          <div className="social">
            {SOCIAL.map(([n, url, g]) => (
              <a key={n} href={url} target="_blank" rel="noopener noreferrer" aria-label={n}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  {g}
                </svg>
              </a>
            ))}
          </div>
        </div>
        {COLS.map(([h, links]) => (
          <div key={h}>
            <h4>{h}</h4>
            {links.map(([k, l]) => (
              <a key={l} href={`#${k}`}>
                {l}
              </a>
            ))}
          </div>
        ))}
      </div>
      <div className="wrap contact">
        {[
          ["Phone", "Telefon", "+90 850 450 0712", "tel:+908504500712"],
          ["MessageSquareText", "E-posta", "hello@motivera.app", "mailto:hello@motivera.app"],
          ["Info", "Tüm iletişim bilgileri", "İletişim sayfası", "#y/iletisim"],
        ].map(([ic, t, v, href]) => (
          <a key={t} href={href}>
            <i>
              <Icon name={ic} size={20} />
            </i>
            <div>
              <span>{t}</span>
              <b>{v}</b>
            </div>
          </a>
        ))}
      </div>
      <Sign />
      <div className="wrap copy">
        <span>© 2026 Cera Bilgi ve İletişim Hizmetleri Ltd. Şti.</span>
        <LangPick onLang={onLang} up />
        <button type="button" onClick={() => scrollToY(0)}>
          Başa dön <Icon name="ArrowUp" size={16} />
        </button>
      </div>
    </footer>
  );
}

const read = () => parse(location.pathname).id;
const kindOf = (r) =>
  r.startsWith("y/") ? "legal" : F[r] ? "feature" : PAGES[r] ? "page" : "home";
const STEPS = [
  ["AŞ", "Ayşe Şahin izin istedi", "4–6 Ocak, 3 gün"],
  ["MK", "Mehmet Kaya onayladı", "Yönetici onayı"],
  ["✓", "Takvime işlendi", "Bakiye güncellendi"],
];
function Try() {
  return (
    <section id="kayit" className="wrap">
      <div className="try">
        <div>
          <h2>Kendi firmanızda deneyin</h2>
          <p>
            14 gün boyunca bütün özellikler açık. Personel listenizi Excel'den aktarıp ilk akışı
            aynı gün yayınlayabilirsiniz.
          </p>
          <div className="acts">
            <Cta primary className="big-btn" href="#kayit">
              14 gün ücretsiz deneyin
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
        <ol aria-hidden="true">
          {STEPS.map(([a, t, d], i) => (
            <motion.li
              key={t}
              initial={{ opacity: 0, x: 60 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.25 + i * 0.45, type: "spring", stiffness: 90, damping: 16 }}
            >
              <i className={`av ${i === 2 ? "ok" : ""}`}>{a}</i>
              <div>
                <b>{t}</b>
                <span>{d}</span>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
/** @param {{ lang: string, id: string, legal?: any, plans?: import("@motivera/shared").PublicPlan[] }} props */
export default function Site({ lang: first, id, legal, plans = [] }) {
  const [route, setRoute] = useState(id);
  const [shown, setL] = useState(first);
  // Set while rendering: every child reads it, on the server and in the browser.
  setLang(shown);
  const nav = useRef(null);
  useLenis();
  const onLang = (l) => {
    // A legal page carries only its own language: load the other one.
    if (kindOf(route) === "legal") return location.assign(path(route, l));
    const y = window.scrollY;
    history.pushState(null, "", path(read(), l));
    flushSync(() => {
      setLang(l);
      setL(l);
    });
    scrollToY(y, true);
  };
  useEffect(() => {
    document.title = titleOf(route, shown);
  }, [route, shown]);
  useEffect(() => {
    history.scrollRestoration = "manual";
    let clicked = null;
    const place = (r, y) => {
      if (y !== undefined) return scrollToY(y, true);
      const el = kindOf(r) === "home" && r !== "home" && document.getElementById(r);
      scrollToY(el || 0, !el);
    };
    const change = (y) => {
      const { id: r, lang: l } = parse(location.pathname);
      const sameLang = l === lang;
      if (!sameLang) {
        setLang(l);
        setL(l);
      }
      if (sameLang && kindOf(r) === "home" && document.getElementById("yolculuk")) {
        setRoute(r);
        return place(r, y);
      }
      const swap = () => {
        flushSync(() => setRoute(r));
        if (clicked) clicked.style.viewTransitionName = "";
        place(r, y);
        const target = document.querySelector("main [data-morph]");
        if (clicked && target) target.style.viewTransitionName = "morph";
      };
      if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches)
        return swap();
      document.startViewTransition(swap).finished.finally(() => {
        clicked = null;
        document.querySelectorAll("[data-morph]").forEach((e) => (e.style.viewTransitionName = ""));
      });
    };
    nav.current = change;
    // Same-site links become history entries; modified clicks and other origins are left to the browser.
    const click = (e) => {
      const a = e.target.closest?.("a[href^='/']");
      if (
        !a ||
        e.defaultPrevented ||
        e.button ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        a.target
      )
        return;
      // Legal texts come with their page, so those are normal page loads.
      if (kindOf(read()) === "legal" || kindOf(parse(a.pathname).id) === "legal") return;
      e.preventDefault();
      if (a.pathname === location.pathname) return place(read());
      clicked = a.querySelector("[data-morph]");
      if (clicked) clicked.style.viewTransitionName = "morph";
      history.replaceState({ y: window.scrollY }, "");
      history.pushState(null, "", a.pathname);
      change();
    };
    const pop = (e) => change(e.state?.y);
    addEventListener("popstate", pop);
    document.addEventListener("click", click);
    if (kindOf(read()) === "home" && read() !== "home") setTimeout(() => place(read()), 100);
    return () => {
      removeEventListener("popstate", pop);
      document.removeEventListener("click", click);
    };
  }, []);
  const kind = kindOf(route);
  const Page = PAGES[route];
  return (
    <MotionConfig reducedMotion="user">
      <PlansContext value={plans}>
        <ScrollProgressProvider global>
          <ScrollProgress mode="scaleX" className="progress" />
        </ScrollProgressProvider>
        <Header key={"h" + lang} route={route} onLang={onLang} />
        {kind === "home" ? (
          <Home key={lang} />
        ) : (
          <Fragment key={lang + route}>
            {kind === "page" ? (
              <Page />
            ) : kind === "feature" ? (
              <Feature id={route} />
            ) : (
              <Legal id={route.slice(2)} doc={legal} />
            )}
          </Fragment>
        )}
        {kind !== "home" && <Try key={"t" + lang} />}
        <Footer key={"f" + lang} onLang={onLang} />
      </PlansContext>
    </MotionConfig>
  );
}
