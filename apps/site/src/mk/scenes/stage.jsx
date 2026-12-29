"use client";
// Shared shell of the module scenes: scenarios, the path a record travels, a phone that stays and the screen of
// whoever acts now. The scenes only keep state and draw the two screens.
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../fx";
import { t } from "./say";

/**
 * "Watch it": presses the same button the visitor would. `next` is null while the scene is busy by itself.
 * `step` names the current screen; `done` stops playing.
 */
export function usePlay(next, step, done) {
  const [playing, setPlaying] = useState(false);
  const press = useRef(next);
  press.current = next;
  const ready = !!next;
  useEffect(() => {
    if (!playing) return;
    if (done) return setPlaying(false);
    if (!ready) return;
    const timer = setTimeout(() => press.current?.(), 2000);
    return () => clearTimeout(timer);
  }, [playing, step, ready, done]);
  return [playing, setPlaying];
}

/** Reveals `count` rows one by one while `on`; at once with reduced motion. */
export function useReveal(on, count) {
  const calm = useReducedMotion();
  const [seen, setSeen] = useState(0);
  useEffect(() => {
    if (!on) return setSeen(0);
    if (seen >= count) return;
    const timer = setTimeout(() => setSeen(calm ? count : seen + 1), calm ? 0 : 600);
    return () => clearTimeout(timer);
  }, [on, seen, count, calm]);
  return seen;
}

export function Stage({
  label,
  cases,
  current,
  onPick,
  stations,
  at,
  skipped,
  token,
  tone = "",
  done,
  play: [playing, setPlaying],
  started,
  step,
  view,
  phoneFirst,
  phone,
  children,
  foot,
}) {
  const box = useRef(null);
  const floor = useRef(null);
  const calm = useReducedMotion();
  // On a narrow screen the phone and the screen swap places: keep whoever acts now in sight.
  useEffect(() => {
    if (!started || !window.matchMedia("(max-width: 900px)").matches) return;
    floor.current.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
  }, [phoneFirst, view]);
  // A pressed button leaves with its screen: hand keyboard focus to the next action.
  useEffect(() => {
    if (!started || playing) return;
    const timer = setTimeout(() => {
      if (document.activeElement === document.body)
        box.current?.querySelector("[data-next]")?.focus({ preventScroll: true });
    }, 450);
    return () => clearTimeout(timer);
  }, [step, started, playing]);
  return (
    <section className="sx-stage" aria-label={label} ref={box}>
      <div className="wrap">
        <div className="sx-bar">
          <div className="sx-cases" role="group" aria-label={t("Senaryo seçin")}>
            {cases.map(([id, name, note]) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === current}
                onClick={() => {
                  setPlaying(false);
                  onPick(id);
                }}
              >
                {id === current && <motion.i layoutId="sx-pick" />}
                <b>{name}</b>
                <span>{note}</span>
              </button>
            ))}
          </div>
          <div className="sx-ctrl">
            <button type="button" disabled={done} onClick={() => setPlaying(!playing)}>
              {playing ? t("Durdur") : t("Kendiliğinden oynat")}
            </button>
            <button
              type="button"
              disabled={!started}
              onClick={() => {
                setPlaying(false);
                onPick(current);
              }}
            >
              {t("Baştan al")}
            </button>
          </div>
        </div>

        <ol className="sx-track">
          {stations.map(([name, icon], i) => {
            const skip = skipped === i;
            const past = !skip && (i < at || (done && i === at && tone === "ok"));
            return (
              <li
                key={name}
                className={`${i === at ? "on" : ""} ${past ? "past" : ""} ${skip ? "skip" : ""} ${i <= at ? "lit" : ""}`}
                aria-current={i === at ? "step" : undefined}
              >
                <span className="sx-node">
                  <Icon name={past && i !== at ? "Check" : icon} size={22} />
                </span>
                <b>
                  {name}
                  {skip && <small> {t("atlandı")}</small>}
                </b>
                {i === at && (
                  <motion.em
                    layoutId="sx-token"
                    className={tone}
                    transition={{ type: "spring", stiffness: 140, damping: 20 }}
                  >
                    {token}
                  </motion.em>
                )}
              </li>
            );
          })}
        </ol>

        <div className={`sx-floor ${phoneFirst ? "sx-phone-first" : ""}`} ref={floor}>
          {phone}
          <div className="sx-screen">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 0, x: 40 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -40 }}
                transition={{ duration: 0.22 }}
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
        <p className="sx-foot">{foot}</p>
      </div>
    </section>
  );
}

export function Phone({ who, title, children }) {
  return (
    <div className="sx-ph">
      <div className="sx-ph-in">
        <p className="sx-ph-who">{t("{who}, telefonunda", { who })}</p>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

/** "Where it is now" and the path so far; lines are [title, detail, tone]. */
export function Path({ now, tone = "", title = t("Talebin yolu"), lines }) {
  return (
    <>
      <div className={`sx-pstate ${tone}`} aria-live="polite">
        <small>{t("Şu an")}</small>
        <b>{now}</b>
      </div>
      {lines.length > 0 && <h4>{title}</h4>}
      <ol className="sx-ppath">
        <AnimatePresence initial={false}>
          {lines.map(([title, detail, kind], i) => (
            <motion.li
              key={i}
              className={kind}
              initial={{ opacity: 0, x: -14 }}
              animate={{ opacity: 1, x: 0 }}
            >
              <b>{title}</b>
              {detail && <small>{detail}</small>}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </>
  );
}

/** The system reading the rules: rows are [label, fact, ok]; `seen` rows are decided. */
export function Checks({ title, rows, seen, busy, children }) {
  return (
    <div className="sx-engine">
      <h3>{title}</h3>
      <p>{t("Kimse dosya açmıyor. Her şart kayıttan okunuyor.")}</p>
      <ul aria-live="polite">
        {rows.map(([label, fact, ok], i) => (
          <li
            key={label}
            className={i < seen ? (ok ? "ok" : "no") : busy && i === seen ? "now" : ""}
          >
            <span className="sx-mark">
              {i < seen && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}>
                  <Icon name={ok ? "Check" : "X"} size={18} />
                </motion.span>
              )}
            </span>
            <span>
              <b>{label}</b>
              <small>{i < seen ? fact : "…"}</small>
            </span>
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}

/** A window of the panel, as the person with that role sees it. */
export function Panel({ user: [initials, name], role, page, title, menu, children }) {
  return (
    <div className="sx-pw">
      <div className="sx-pw-side">
        <img src="/assets/motivera-logo-on-light.svg" alt="" />
        <b>Kaya Tekstil A.Ş.</b>
        {menu.map(([icon, item]) => (
          <span key={item} className={item === page ? "on" : ""}>
            <Icon name={icon} size={16} />
            {item}
          </span>
        ))}
      </div>
      <div className="sx-pw-main">
        <div className="sx-pw-top">
          <span>{page}</span>
          <span className="sx-me">
            <i className="sx-av">{initials}</i>
            {name}
            <small>{role}</small>
          </span>
        </div>
        <h3>{title}</h3>
        {children}
      </div>
    </div>
  );
}

export const Req = ({ initials, name, note, amount, children }) => (
  <div className="sx-req">
    <span className="sx-av">{initials}</span>
    <div>
      <b>{name}</b>
      <small>{note}</small>
    </div>
    <strong>{amount}</strong>
    {children}
  </div>
);

export const Values = ({ rows }) => (
  <dl className="sx-vals">
    {rows.map(([label, value]) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

/** Approve, or refuse with the optional note the panel asks for. */
export function Decide({ onApprove, onRefuse, onAsk, note }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  if (asking)
    return (
      <div className="sx-dlg">
        <b>{t("Reddediyor musunuz?")}</b>
        <label>
          {t("Açıklama (isteğe bağlı)")}
          <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} data-next />
        </label>
        <div className="sx-row">
          <button type="button" className="sx-wbtn" onClick={() => setAsking(false)}>
            {t("Vazgeç")}
          </button>
          <button type="button" className="sx-wbtn no" onClick={() => onRefuse(text.trim())}>
            {t("Reddet")}
          </button>
        </div>
      </div>
    );
  return (
    <div className="sx-row">
      <button type="button" className="sx-wbtn p" onClick={onApprove} data-next>
        {t("Onayla")}
      </button>
      <button
        type="button"
        className="sx-wbtn"
        onClick={() => {
          onAsk();
          setAsking(true);
        }}
      >
        {t("Reddet")}
      </button>
      {note && <small>{note}</small>}
    </div>
  );
}
