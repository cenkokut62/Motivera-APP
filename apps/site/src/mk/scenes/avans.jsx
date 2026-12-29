"use client";
import { motion } from "motion/react";
import { useState } from "react";
import { ADVANCE, decideAdvance } from "./rules";
import { k, money, t } from "./say";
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

const NET = 32000;
const PEOPLE = {
  manager: ["MK", "Mehmet Kaya", k("Yönetici")],
  head: ["AY", "Ayşe Yıldırım", k("Departman müdürü")],
};
// Sample cases: it is 12.01.2027 in the scene.
const CASES = {
  ok: [k("Her şartı sağlıyor"), k("400 gündür çalışıyor"), { amount: 9000, days: 400 }],
  new: [k("Yeni işe girmiş"), k("45 gündür çalışıyor"), { amount: 6000, days: 45 }],
  open: [k("Açık avansı var"), k("Önceki avans bitmemiş"), { amount: 9000, days: 400, open: true }],
  high: [k("Yüksek tutar"), k("{sum} üzeri"), { amount: 14000, days: 400 }],
  small: [k("Küçük tutar"), k("Maaşın dörtte biri altı"), { amount: 5000, days: 400 }],
};
const DEDUCTION = [
  k("Şubat 2027 maaşından"),
  k("Şubat ve Mart 2027 maaşlarından"),
  k("Şubat, Mart ve Nisan 2027 maaşlarından"),
];
const NOW = {
  check: k("Kontrol ediliyor"),
  approve: k("Onay bekliyor"),
  pay: k("Ödeme bekliyor"),
  done: k("Ödendi"),
  rejected: k("Reddedildi"),
};
const start = (key) => ({
  key,
  open: false,
  ...CASES[key][2],
  installments: 1,
  phase: "form",
  step: 0,
  exception: false,
  log: [],
});

export default function Avans() {
  const [s, set] = useState(() => start("ok"));
  const { ratio, checks, canAsk, path } = decideAdvance({ ...s, net: NET });
  const seen = useReveal(s.phase === "check", checks.length);
  const ready = s.phase === "check" && seen >= checks.length;
  const done = s.phase === "done" || s.phase === "rejected";
  const who = path?.[s.step] && PEOPLE[path[s.step]];

  // Each check: its label and what was read, in words.
  const TEXT = {
    "P-02": [
      t("Asgari çalışma süresi dolmuş"),
      t("{n} gün, en az {min}", { n: s.days, min: ADVANCE.days }),
    ],
    "P-04": [
      t("Kapanmamış avansı yok"),
      s.open ? t("Geri ödemesi süren avans var") : t("Açık avans yok"),
    ],
    "P-06": [
      t("Net maaşa oranı sınırı aşmıyor"),
      t("%{n}, sınır %{max}", { n: Math.round(ratio), max: ADVANCE.ratio }),
    ],
    "P-18": [
      t("Aylık kesinti sınırı aşılmıyor"),
      s.installments > 1
        ? t("Ayda %{n}, sınır %{max}", {
            n: Math.round(ratio / s.installments),
            max: ADVANCE.deduction,
          })
        : t("Tek seferde kesilir"),
    ],
    "P-07": [t("Yıllık talep sınırı aşılmamış"), t("Bu yıl ilk talep")],
  };
  const failed = checks.filter((c) => !c[1]).map((c) => TEXT[c[0]]);
  const times = s.installments === 1 ? t("Tek seferde") : t("{n} taksit", { n: s.installments });

  // Log lines are [titleKey, detail, tone, titleVars].
  // A screen that is leaving still takes clicks: ignore one that belongs to an earlier step.
  const go = (patch, ...lines) =>
    set((o) =>
      o.phase !== s.phase || o.step !== s.step ? o : { ...o, ...patch, log: [...o.log, ...lines] },
    );
  const send = () =>
    go({ phase: "check" }, [k("Talep gönderildi"), `${money(s.amount)}, ${times}`, "ok"]);
  const route = () => {
    if (failed.length) {
      const line = [k("Şart sağlanmadı"), failed.map((f) => f[1]).join(", "), "no"];
      if (canAsk) return go({ phase: "fail" }, line);
      return go({ phase: "rejected" }, line, [
        k("Talep reddedildi"),
        t("Bu şartın istisnası yok"),
        "no",
      ]);
    }
    const ok = [k("Şartlar kontrol edildi, hepsi sağlandı"), "", "ok"];
    if (path.length) return go({ phase: "approve", step: 0 }, ok);
    go({ phase: "pay" }, ok, [
      k("Kendiliğinden onaylandı"),
      t("Tutar net maaşın %{n} sınırı altında", { n: ADVANCE.auto }),
      "ok",
    ]);
  };
  const ask = () =>
    go({ phase: "approve", step: 0, exception: true }, [
      k("İstisna istendi"),
      t("Gerekçe: acil ev taşınması"),
      "wait",
    ]);
  const giveUp = () => go({ phase: "rejected" }, [k("Talep reddedildi"), failed[0][1], "no"]);
  const approve = () =>
    go(s.step + 1 < path.length ? { step: s.step + 1 } : { phase: "pay" }, [
      k("{who} onayladı"),
      t(who[2]),
      "ok",
      { who: who[1] },
    ]);
  const refuse = (note) =>
    go({ phase: "rejected", by: path[s.step] }, [
      k("{who} reddetti"),
      note || t(who[2]),
      "no",
      { who: who[1] },
    ]);
  const pay = () =>
    go({ phase: "done" }, [k("Ödendi olarak işaretlendi"), t(DEDUCTION[s.installments - 1]), "ok"]);

  const next = { form: send, check: ready ? route : null, fail: ask, approve, pay }[s.phase];
  const play = usePlay(next, `${s.phase}${s.step}`, done);

  const lines = s.log.map(([title, detail, tone, vars]) => [t(title, vars), detail, tone]);
  if (s.phase === "approve") lines.push([t("Onay bekleniyor: {who}", { who: who[1] }), "", "wait"]);
  const at = { form: 0, check: 1, fail: 1, approve: 2, pay: 3, done: 3 }[s.phase] ?? (s.by ? 2 : 1);
  const view =
    s.phase === "approve"
      ? `approve${s.step}`
      : s.phase === "pay" || s.phase === "done"
        ? "pay"
        : s.by
          ? `approve${s.step}`
          : "rules";
  const by = who ?? (s.by && PEOPLE[s.by]);
  const menu = [
    ["LayoutDashboard", t("Genel bakış")],
    ["ClipboardList", t("Taleplerim")],
    ["CheckCheck", t("Onay kutusu")],
    ["Wallet", t("Avanslar")],
  ];

  return (
    <Stage
      label={t("Avans sürecini deneyin")}
      cases={Object.entries(CASES).map(([id, [name, note]]) => [
        id,
        t(name),
        t(note, { sum: money(ADVANCE.manager) }),
      ])}
      current={s.key}
      onPick={(id) => set(start(id))}
      stations={[
        [t("Çalışan"), "UserRound"],
        [t("Sistem"), "ShieldCheck"],
        [t("Onay"), "CheckCheck"],
        [t("Muhasebe"), "Wallet"],
      ]}
      at={at}
      skipped={path?.length === 0 && (s.phase === "pay" || s.phase === "done") ? 2 : -1}
      token={money(s.amount)}
      tone={s.phase === "done" ? "ok" : s.phase === "rejected" || s.phase === "fail" ? "no" : ""}
      done={done}
      play={play}
      started={s.log.length > 0}
      step={`${s.phase}${s.step}${ready}`}
      view={view}
      phoneFirst={s.phase === "form" || s.phase === "fail"}
      foot={t(
        "Örnek veri: net maaş {net}. Şablondaki 9 şarttan 5'i gösteriliyor. Sınırlar şablonun varsayılan değerleri; her firma kendi değerini yazar.",
        { net: money(NET) },
      )}
      phone={
        <Phone who="Can Öztürk" title={t("Maaş avansı")}>
          {s.phase === "form" ? (
            <>
              <label className="sx-pf">
                <span>{t("Tutar")}</span>
                <b>{money(s.amount)}</b>
                <input
                  type="range"
                  min="1000"
                  max="16000"
                  step="500"
                  value={s.amount}
                  onChange={(e) => set({ ...s, amount: +e.target.value })}
                />
              </label>
              <div className="sx-pf">
                <span>{t("Taksit")}</span>
                <div className="sx-pseg">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={s.installments === n}
                      onClick={() => set({ ...s, installments: n })}
                    >
                      {n === 1 ? t("Tek") : n}
                    </button>
                  ))}
                </div>
              </div>
              <p className="sx-pnote">{t("Açıklama: Ev taşınması")}</p>
              <button type="button" className="sx-pbtn" onClick={send} data-next>
                {t("Talebi gönder")}
              </button>
            </>
          ) : (
            <>
              <Path
                now={s.phase === "fail" ? failed[0][1] : t(NOW[s.phase])}
                tone={
                  s.phase === "done"
                    ? "ok"
                    : s.phase === "rejected" || s.phase === "fail"
                      ? "no"
                      : ""
                }
                lines={lines}
              />
              {s.phase === "fail" && (
                <>
                  <p className="sx-pnote">
                    {t("İstisna isteyebilirsiniz. Gerekçeniz onaylayanlara gösterilir.")}
                  </p>
                  <button type="button" className="sx-pbtn" onClick={ask} data-next>
                    {t("İstisna iste")}
                  </button>
                  <button type="button" className="sx-pbtn line" onClick={giveUp}>
                    {t("Vazgeç")}
                  </button>
                </>
              )}
            </>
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
          rows={checks.map(([id, ok]) => [...TEXT[id], ok])}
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
              {failed.length
                ? t("Sonucu çalışana bildir")
                : path.length
                  ? t("Yöneticiye gönder")
                  : t("Muhasebeye ilet")}
            </motion.button>
          )}
        </Checks>
      )}
      {view.startsWith("approve") && by && (
        <Panel
          user={[by[0], by[1]]}
          role={t(by[2])}
          menu={menu}
          page={t("Onay kutusu")}
          title={s.phase === "rejected" ? t("Kararınız kaydedildi") : t("Sizi bekleyen")}
        >
          <Req
            initials="CÖ"
            name="Can Öztürk"
            note={t("Maaş avansı talebi")}
            amount={money(s.amount)}
          />
          <Values
            rows={[
              [t("Taksit"), times],
              [t("Açıklama"), t("Ev taşınması")],
              ...(s.exception ? [[t("İstisna gerekçesi"), t("Acil ev taşınması")]] : []),
            ]}
          />
          <p className="sx-why">
            {s.exception
              ? t("Sağlanmayan şart: {name}", { name: failed[0]?.[0] })
              : t("Şartlar kontrol edildi, hepsi sağlandı.")}{" "}
            {t("Bu türde daha önce talebi yok.")}
          </p>
          {s.phase === "rejected" ? (
            <div className="sx-row">
              <em className="sx-badge no">{t("Reddettiniz")}</em>
            </div>
          ) : (
            <Decide
              key={s.step}
              onApprove={approve}
              onRefuse={refuse}
              onAsk={() => play[1](false)}
              note={
                path.length > 1 && t("{n}. onay, toplam {all}", { n: s.step + 1, all: path.length })
              }
            />
          )}
        </Panel>
      )}
      {view === "pay" && (
        <Panel
          user={["ZA", "Zeynep Arslan"]}
          role={t("Muhasebe")}
          menu={menu}
          page={t("Avanslar")}
          title={t("Ödemeler")}
        >
          <Req
            initials="CÖ"
            name="Can Öztürk"
            note={t("Maaş avansı, son ödeme günü 19 Ocak 2027")}
            amount={money(s.amount)}
          >
            <em className={`sx-badge ${s.phase === "done" ? "ok" : "wait"}`}>
              {s.phase === "done" ? t("Ödendi") : t("Ödeme bekliyor")}
            </em>
          </Req>
          {s.phase === "done" ? (
            <Values
              rows={[
                [t("Ödeme tarihi"), "12.01.2027"],
                [t("Kesinti"), t(DEDUCTION[s.installments - 1])],
              ]}
            />
          ) : (
            <>
              <p className="sx-why">
                {t(
                  "Onaylanan avans bu listeye kendiliğinden düşer. Havaleyi bankanızdan yapar, ödemeyi burada işaretlersiniz.",
                )}
              </p>
              <div className="sx-row">
                <button type="button" className="sx-wbtn p" onClick={pay} data-next>
                  {t("Ödendi olarak işaretle")}
                </button>
              </div>
            </>
          )}
        </Panel>
      )}
    </Stage>
  );
}
