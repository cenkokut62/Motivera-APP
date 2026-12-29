"use client";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { k, t } from "./say";
import { Panel, Path, Phone, Stage, usePlay } from "./stage";

const ITEMS = [
  ["DB-0142", k("Dizüstü bilgisayar")],
  ["TF-0031", k("Cep telefonu")],
  ["GK-0210", k("Giriş kartı")],
];
const CONDITIONS = [
  ["ok", k("Sağlam")],
  ["damaged", k("Hasarlı")],
  ["missing", k("Eksik parça")],
];
const CASES = {
  give: [k("Yeni işe başlayan"), k("Teslim, onay, tutanak")],
  leave: [k("İşten ayrılış"), k("Hepsi sağlam döner")],
  damaged: [k("Hasarlı iade"), k("Not zorunlu olur")],
};
const start = (key) => ({
  key,
  phase: key === "give" ? "give" : "take",
  condition: key === "damaged" ? ["damaged", "ok", "ok"] : ["ok", "ok", "ok"],
  note: [key === "damaged" ? t("Ekran köşesi çatlak") : "", "", ""],
  log: [],
});

export default function Zimmet() {
  const [s, set] = useState(() => start("give"));
  const giving = s.key === "give";
  const done = s.phase === "done";
  const missing = s.condition.some((c, i) => c !== "ok" && !s.note[i].trim());
  // A screen that is leaving still takes clicks: ignore one that belongs to an earlier step.
  const go = (patch, ...lines) =>
    set((o) => (o.phase !== s.phase ? o : { ...o, ...patch, log: [...o.log, ...lines] }));
  const give = () =>
    go({ phase: "confirm" }, [k("{n} eşya teslim edildi"), "Deniz Aksoy", "ok", { n: 3 }]);
  const confirm = () => go({ phase: "record" }, [k("Teslim onaylandı"), "Deniz Aksoy", "ok"]);
  const record = () => go({ phase: "done" }, [k("Tutanak belgelere kaydedildi"), "", "ok"]);
  const take = () => {
    const bad = s.condition.filter((c) => c !== "ok").length;
    go({ phase: "done" }, [
      k("{n} eşya iade alındı"),
      bad ? s.note.filter(Boolean).join(", ") : t("Hepsi sağlam"),
      bad ? "wait" : "ok",
      { n: 3 },
    ]);
  };
  const next = { give, confirm, record, take: missing ? null : take }[s.phase];
  const play = usePlay(next, s.phase, done);

  const held = giving ? s.phase !== "give" : !done;
  const lines = s.log.map(([title, detail, tone, vars]) => [t(title, vars), detail, tone]);
  if (s.phase === "confirm")
    lines.push([t("Onay bekleniyor: {who}", { who: "Deniz Aksoy" }), "", "wait"]);
  const at = giving
    ? { give: 0, confirm: 1, record: 2, done: 2 }[s.phase]
    : { take: 1, done: 2 }[s.phase];
  const now = giving
    ? {
        give: k("Depoda"),
        confirm: k("Teslim onayı bekliyor"),
        record: k("Zimmetli"),
        done: k("Zimmetli"),
      }[s.phase]
    : done
      ? k("Depoda")
      : k("İade bekliyor");
  const menu = [
    ["LayoutDashboard", t("Genel bakış")],
    ["Tag", t("Zimmet")],
    ["UsersRound", t("Personel")],
  ];
  const title = {
    give: t("Deniz Aksoy'a eşya verin"),
    confirm: t("Teslim onayı bekleniyor"),
    record: t("Teslim onaylandı"),
    take: t("İade alın"),
    done: giving ? t("Kayıt tamam") : t("Eşyalar depoda"),
  }[s.phase];

  return (
    <Stage
      label={t("Zimmet sürecini deneyin")}
      cases={Object.entries(CASES).map(([id, [name, note]]) => [id, t(name), t(note)])}
      current={s.key}
      onPick={(id) => set(start(id))}
      stations={
        giving
          ? [
              [t("Teslim"), "Tag"],
              [t("Çalışan onayı"), "UserRound"],
              [t("Tutanak"), "ClipboardList"],
            ]
          : [
              [t("Zimmetli"), "UserRound"],
              [t("İade"), "Tag"],
              [t("Depo"), "ClipboardList"],
            ]
      }
      at={at}
      skipped={-1}
      token={t("{n} eşya", { n: 3 })}
      tone={done ? "ok" : ""}
      done={done}
      play={play}
      started={s.log.length > 0}
      step={s.phase}
      view={s.phase}
      phoneFirst={s.phase === "confirm"}
      foot={t(
        "Örnek veri. Teslimi alan onaylar; hasarlı ya da eksik iadede not yazılmadan iade alınmaz.",
      )}
      phone={
        <Phone who="Deniz Aksoy" title={t("Zimmetlerim")}>
          {!held && <p className="sx-pnote">{t("Üzerinizde eşya yok.")}</p>}
          <AnimatePresence initial={false}>
            {held &&
              ITEMS.map(([tag, name], i) => (
                <motion.p
                  key={tag}
                  className="sx-item"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: i * 0.08 } }}
                  exit={{ opacity: 0, x: 30 }}
                >
                  <b>{t(name)}</b>
                  <small>{tag}</small>
                </motion.p>
              ))}
          </AnimatePresence>
          {s.phase === "confirm" && (
            <button type="button" className="sx-pbtn" onClick={confirm} data-next>
              {t("Teslim aldım")}
            </button>
          )}
          <Path now={t(now)} tone={done ? "ok" : ""} title={t("Geçmiş")} lines={lines} />
        </Phone>
      }
    >
      <Panel
        user={["ZA", "Zeynep Arslan"]}
        role={t("İdari işler")}
        menu={menu}
        page={t("Zimmet")}
        title={title}
      >
        <ul className="sx-items">
          {ITEMS.map(([tag, name], i) => (
            <li key={tag}>
              <span>
                <b>{t(name)}</b>
                <small>{tag}</small>
              </span>
              {s.phase === "take" ? (
                <span className="sx-opts" role="group" aria-label={t(name)}>
                  {CONDITIONS.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={s.condition[i] === value}
                      onClick={() =>
                        set({ ...s, condition: s.condition.map((c, n) => (n === i ? value : c)) })
                      }
                    >
                      {t(label)}
                    </button>
                  ))}
                </span>
              ) : (
                <em
                  className={`sx-badge ${
                    s.phase === "confirm"
                      ? "wait"
                      : s.phase === "done" && !giving && s.condition[i] !== "ok"
                        ? "no"
                        : "ok"
                  }`}
                >
                  {s.phase === "give" || (done && !giving)
                    ? done && s.condition[i] !== "ok"
                      ? t(CONDITIONS.find((c) => c[0] === s.condition[i])[1])
                      : t("Depoda")
                    : s.phase === "confirm"
                      ? t("Onay bekliyor")
                      : t("Zimmetli")}
                </em>
              )}
              {s.phase === "take" && s.condition[i] !== "ok" && (
                <input
                  aria-label={t("{name}: ne olduğunu yazın", { name: t(name) })}
                  placeholder={t("Ne olduğunu yazın (zorunlu)")}
                  maxLength={300}
                  value={s.note[i]}
                  onChange={(e) =>
                    set({ ...s, note: s.note.map((v, n) => (n === i ? e.target.value : v)) })
                  }
                />
              )}
            </li>
          ))}
        </ul>
        <div className="sx-row">
          {s.phase === "give" && (
            <button type="button" className="sx-wbtn p" onClick={give} data-next>
              {t("Deniz Aksoy'a ver")}
            </button>
          )}
          {s.phase === "confirm" && (
            <small>{t("Kişi teslim aldığını telefonundan onaylar.")}</small>
          )}
          {s.phase === "record" && (
            <button type="button" className="sx-wbtn p" onClick={record} data-next>
              {t("Tutanağı belgelere kaydet")}
            </button>
          )}
          {s.phase === "take" && (
            <button type="button" className="sx-wbtn p" onClick={take} disabled={missing} data-next>
              {t("Hepsini iade al")}
            </button>
          )}
          {done && (
            <small>
              {giving ? t("Tutanak kişinin belgelerinde.") : t("Her kalemin geçmişi kayıtta.")}
            </small>
          )}
        </div>
      </Panel>
    </Stage>
  );
}
