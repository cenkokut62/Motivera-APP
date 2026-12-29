"use client";
import { motion } from "motion/react";
import { useState } from "react";
import { decideLeave, HOLIDAYS, weekend } from "./rules";
import { k, num, t } from "./say";
import {
  Checks,
  Decide,
  Panel,
  Path,
  Phone,
  Req,
  Stage,
  Values,
  usePlay,
  useReveal,
} from "./stage";

const BALANCE = 6;
const DAYS = [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30];
const WEEK = [k("Pzt"), k("Sal"), k("Çar"), k("Per"), k("Cum"), k("Cmt"), k("Paz")];
const CASES = {
  ok: [k("Bakiye yeterli"), k("2 iş günü"), { from: 20, to: 21 }],
  holiday: [k("Araya tatil giriyor"), k("23 Nisan ve hafta sonu"), { from: 22, to: 26 }],
  half: [k("Yarım gün"), k("Tek bir gün için"), { from: 20, to: 20, half: true }],
  over: [k("Bakiye yetmiyor"), k("Bakiyeden uzun izin"), { from: 19, to: 30 }],
};
// Colleagues already on leave: [name, first, last].
const TEAM = [["Burak Şahin", 21, 22]];
const NOW = {
  check: k("Kontrol ediliyor"),
  approve: k("Onay bekliyor"),
  done: k("Onaylandı"),
  rejected: k("Reddedildi"),
};
const dayCount = (n) => (n === 1 ? t("1 gün") : t("{n} gün", { n: num(n) }));
const start = (key) => ({
  key,
  half: false,
  ...CASES[key][2],
  phase: "form",
  picking: false,
  log: [],
});
const range = (from, to) =>
  from === to ? t("{d} Nisan", { d: from }) : t("{a}-{b} Nisan", { a: from, b: to });

function Calendar({ from, to, onPick }) {
  return (
    <div className="sx-cal" role="group" aria-label={t("Nisan 2027, izin günlerini seçin")}>
      {DAYS.map((d, i) => {
        const closed = weekend(d) || HOLIDAYS.includes(d);
        return (
          <button
            key={d}
            type="button"
            className={closed ? "off" : ""}
            aria-pressed={d >= from && d <= to}
            aria-label={t("{d} Nisan", { d })}
            onClick={() => onPick(d)}
          >
            <small>{t(WEEK[i % 7])}</small>
            <b>{d}</b>
          </button>
        );
      })}
    </div>
  );
}

export default function Izin() {
  const [s, set] = useState(() => start("ok"));
  const { days, checks, ok } = decideLeave({ ...s, balance: BALANCE });
  const seen = useReveal(s.phase === "check", checks.length);
  const ready = s.phase === "check" && seen >= checks.length;
  const done = s.phase === "done" || s.phase === "rejected";
  const count = dayCount(days);
  const TEXT = {
    "L-05": [t("Yarım gün izin açık"), s.half ? t("Firmada açık") : t("Tam gün isteniyor")],
    YG: [
      t("Yarım gün tek bir gün için istenir"),
      s.half ? range(s.from, s.to) : t("Tam gün isteniyor"),
    ],
    IG: [t("Seçilen tarihlerde iş günü var"), t("İzinden sayılan: {n}", { n: count })],
    BK: [
      t("Kalan izin yeterli"),
      t("Bakiye {have}, istenen {want}", { have: num(BALANCE), want: num(days) }),
    ],
  };
  const failed = checks.filter((c) => !c[1]).map((c) => TEXT[c[0]]);
  // A screen that is leaving still takes clicks: ignore one that belongs to an earlier step.
  const go = (patch, ...lines) =>
    set((o) => (o.phase !== s.phase ? o : { ...o, ...patch, log: [...o.log, ...lines] }));
  const pick = (d) =>
    set((o) =>
      o.picking && d >= o.from
        ? { ...o, to: d, picking: false }
        : { ...o, from: d, to: d, picking: true },
    );
  const send = () =>
    go({ phase: "check" }, [k("Talep gönderildi"), `${range(s.from, s.to)}, ${count}`, "ok"]);
  const route = () =>
    ok
      ? go({ phase: "approve" }, [k("Şartlar kontrol edildi, hepsi sağlandı"), "", "ok"])
      : go(
          { phase: "rejected" },
          [k("Şart sağlanmadı"), failed.map((f) => f[0]).join(", "), "no"],
          [k("Talep reddedildi"), failed[0][1], "no"],
        );
  const approve = () =>
    go(
      { phase: "done" },
      [k("{who} onayladı"), t("Yönetici"), "ok", { who: "Mehmet Kaya" }],
      [k("Takvime işlendi"), t("Kalan bakiye: {n}", { n: dayCount(BALANCE - days) }), "ok"],
    );
  const refuse = (note) =>
    go({ phase: "rejected", by: true }, [
      k("{who} reddetti"),
      note || t("Yönetici"),
      "no",
      { who: "Mehmet Kaya" },
    ]);
  const next = { form: send, check: ready ? route : null, approve }[s.phase];
  const play = usePlay(next, s.phase, done);

  const lines = s.log.map(([title, detail, tone, vars]) => [t(title, vars), detail, tone]);
  if (s.phase === "approve")
    lines.push([t("Onay bekleniyor: {who}", { who: "Mehmet Kaya" }), "", "wait"]);
  const at = { form: 0, check: 1, approve: 2, done: 3 }[s.phase] ?? (s.by ? 2 : 1);
  const view = s.phase === "approve" || s.by ? "approve" : s.phase === "done" ? "done" : "rules";
  const menu = [
    ["LayoutDashboard", t("Genel bakış")],
    ["CheckCheck", t("Onay kutusu")],
    ["CalendarDays", t("İzin takvimi")],
  ];
  const team = TEAM.filter(([, a, b]) => a <= s.to && b >= s.from);
  const rows = [...TEAM, ...(s.phase === "done" ? [["Can Öztürk", s.from, s.to]] : [])];

  return (
    <Stage
      label={t("İzin sürecini deneyin")}
      cases={Object.entries(CASES).map(([id, [name, note]]) => [id, t(name), t(note)])}
      current={s.key}
      onPick={(id) => set(start(id))}
      stations={[
        [t("Çalışan"), "UserRound"],
        [t("Sistem"), "ShieldCheck"],
        [t("Yönetici"), "CheckCheck"],
        [t("Takvim"), "CalendarDays"],
      ]}
      at={at}
      skipped={-1}
      token={count}
      tone={s.phase === "done" ? "ok" : s.phase === "rejected" ? "no" : ""}
      done={done}
      play={play}
      started={s.log.length > 0}
      step={`${s.phase}${ready}`}
      view={view}
      phoneFirst={s.phase === "form"}
      foot={t(
        "Örnek veri: kalan yıllık izin {n} gün. Hafta sonu ve resmî tatil izinden sayılmaz.",
        { n: BALANCE },
      )}
      phone={
        <Phone who="Can Öztürk" title={t("Yıllık izin")}>
          {s.phase === "form" ? (
            <>
              <Calendar from={s.from} to={s.to} onPick={pick} />
              <p className="sx-pnote">{t("İlk güne, sonra son güne basın.")}</p>
              <div className="sx-pseg two">
                {[false, true].map((half) => (
                  <button
                    key={String(half)}
                    type="button"
                    aria-pressed={s.half === half}
                    onClick={() => set({ ...s, half })}
                  >
                    {half ? t("Yarım gün") : t("Tam gün")}
                  </button>
                ))}
              </div>
              <p className="sx-pnote">{t("İzinden sayılan: {n}", { n: count })}</p>
              <button type="button" className="sx-pbtn" onClick={send} data-next>
                {t("Talebi gönder")}
              </button>
            </>
          ) : (
            <Path
              now={t(NOW[s.phase])}
              tone={s.phase === "done" ? "ok" : s.phase === "rejected" ? "no" : ""}
              lines={lines}
            />
          )}
        </Phone>
      }
    >
      {view === "rules" && (
        <Checks
          title={
            s.phase === "form"
              ? t("Gönderdiğinizde sistem bunlara bakar")
              : t("Sistem yönetmeliği uyguluyor")
          }
          rows={checks.map(([id, holds]) => [...TEXT[id], holds])}
          seen={s.phase === "form" ? 0 : s.phase === "check" ? seen : checks.length}
          busy={s.phase === "check"}
        >
          {ready && (
            <motion.button
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              type="button"
              className="sx-go"
              onClick={route}
              data-next
            >
              {ok ? t("Yöneticiye gönder") : t("Sonucu çalışana bildir")}
            </motion.button>
          )}
        </Checks>
      )}
      {view === "approve" && (
        <Panel
          user={["MK", "Mehmet Kaya"]}
          role={t("Yönetici")}
          menu={menu}
          page={t("Onay kutusu")}
          title={s.phase === "rejected" ? t("Kararınız kaydedildi") : t("Sizi bekleyen")}
        >
          <Req initials="CÖ" name="Can Öztürk" note={t("Yıllık izin talebi")} amount={count} />
          <Values
            rows={[
              [t("İzin tarihleri"), range(s.from, s.to)],
              [t("Süre"), s.half ? t("Yarım gün") : t("Tam gün")],
              [
                t("Aynı tarihlerde ekipte izinli"),
                team.length
                  ? team.map(([n, a, b]) => `${n}, ${range(a, b)}`).join("; ")
                  : t("Kimse yok"),
              ],
            ]}
          />
          {s.phase === "rejected" ? (
            <div className="sx-row">
              <em className="sx-badge no">{t("Reddettiniz")}</em>
            </div>
          ) : (
            <Decide onApprove={approve} onRefuse={refuse} onAsk={() => play[1](false)} />
          )}
        </Panel>
      )}
      {view === "done" && (
        <Panel
          user={["MK", "Mehmet Kaya"]}
          role={t("Yönetici")}
          menu={menu}
          page={t("İzin takvimi")}
          title={t("Nisan 2027, Satış ekibi")}
        >
          <div className="sx-gantt">
            {rows.map(([name, a, b]) => (
              <div key={name}>
                <span>{name}</span>
                <motion.i
                  style={{ gridColumn: `${a - 17} / ${b - 16}`, originX: 0 }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.5, delay: name === "Can Öztürk" ? 0.3 : 0 }}
                />
              </div>
            ))}
            <div className="days">
              <span />
              {DAYS.map((d) => (
                <small key={d}>{d}</small>
              ))}
            </div>
          </div>
          <Values rows={[[t("Can Öztürk'ün kalan bakiyesi"), dayCount(BALANCE - days)]]} />
        </Panel>
      )}
    </Stage>
  );
}
