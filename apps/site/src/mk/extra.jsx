/** @jsxImportSource ./i18n */
"use client";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { COMPARE, HELP, MEASURES, PRICE_FAQ, UI } from "./help";
import { has, limitRows, usePlans } from "./plans";
import { Cta, Icon, Reveal, Spot, Words } from "./fx";
import { Pricing, Trust } from "./home";
import { tr } from "./i18n/core";

const Head = ({ icon, title, lead, children }) => (
  <section className="wrap phead">
    <p className="crumb">
      <a href="#home">{UI.home}</a>
    </p>
    <span className="ic lg">
      <Icon name={icon} size={30} animate />
    </span>
    <Words as="h1" text={title} />
    <Reveal delay={200}>
      <p className="lead">{lead}</p>
      {children}
    </Reveal>
  </section>
);

function Answers({ items }) {
  const [open, setOpen] = useState(null);
  return items.map(([q, a]) => (
    <div className="q" key={q}>
      <button
        type="button"
        aria-expanded={open === q}
        onClick={() => setOpen(open === q ? null : q)}
      >
        {q}
        <motion.i animate={{ rotate: open === q ? 45 : 0 }}>+</motion.i>
      </button>
      <AnimatePresence initial={false}>
        {open === q && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            style={{ overflow: "hidden" }}
          >
            <p>{a}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  ));
}

function PricePage() {
  const plans = usePlans();
  return (
    <main>
      <Head icon="Tag" title={UI.priceTitle} lead={UI.priceLead} />
      <Pricing />
      {plans.length > 0 && (
        <section className="wrap xsec">
          <Words text={UI.compare} className="h-sm" />
          <div className="cmp" data-lenis-prevent>
            <table>
              <thead>
                <tr>
                  <th scope="col">{UI.feature}</th>
                  {plans.map((p) => (
                    <th scope="col" key={p.name}>
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {limitRows(plans).map(([n, cells]) => (
                  <tr key={n}>
                    <th scope="row">{n}</th>
                    {cells.map((c, i) => (
                      <td key={i}>{c}</td>
                    ))}
                  </tr>
                ))}
                {COMPARE.map(([n, keys]) => (
                  <tr key={n}>
                    <th scope="row">{n}</th>
                    {plans.map((p) => (
                      <td key={p.name}>
                        {has(p, keys) ? (
                          <span className="yes" role="img" aria-label={UI.included}>
                            <Icon name="CheckCheck" size={18} />
                          </span>
                        ) : (
                          <span className="nope" role="img" aria-label={UI.missing}>
                            –
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="wrap faq xsec">
        <Words text={UI.priceFaq} />
        <div>
          <Answers items={PRICE_FAQ} />
        </div>
      </section>
    </main>
  );
}

function SecurityPage() {
  return (
    <main>
      <Head icon="ShieldCheck" title={UI.secTitle} lead={UI.secLead} />
      <Trust />
      <section className="wrap xsec">
        <Words text={UI.measures} className="h-sm" />
        <div className="measures">
          {MEASURES.map(([ic, t, d]) => (
            <Spot key={t}>
              <span className="ic">
                <Icon name={ic} size={20} />
              </span>
              <h3>{t}</h3>
              <p>{d}</p>
            </Spot>
          ))}
        </div>
      </section>
      <section className="wrap xsec where">
        <div>
          <Words text={UI.where} className="h-sm" />
          <p className="lead">{UI.whereText}</p>
        </div>
        <div className="acts">
          <Cta primary className="big-btn" href="#y/guven-merkezi">
            {UI.trustCenter}
          </Cta>
          <Cta className="big-btn ghost" href="#y/guvenlik">
            {UI.report}
          </Cta>
        </div>
      </section>
    </main>
  );
}

function HelpPage() {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState(null);
  const needle = query.trim().toLocaleLowerCase();
  const found = HELP.filter(([name]) => needle || !cat || cat === name)
    .map(([name, icon, items]) => [
      name,
      icon,
      items.filter((x) => !needle || x.map(tr).join(" ").toLocaleLowerCase().includes(needle)),
    ])
    .filter(([, , items]) => items.length);
  return (
    <main>
      <Head icon="Info" title={UI.helpTitle} lead={UI.helpLead}>
        <label className="find">
          <Icon name="Search" size={20} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={UI.search}
            aria-label={UI.search}
          />
        </label>
      </Head>
      <section className="wrap help">
        <nav>
          {[[null, "Blocks"], ...HELP].map(([name, icon]) => (
            <button
              type="button"
              key={name ?? "all"}
              aria-pressed={!needle && cat === name}
              onClick={() => {
                setCat(name);
                setQuery("");
              }}
            >
              <Icon name={icon} size={18} />
              {name ?? UI.all}
            </button>
          ))}
        </nav>
        <div aria-live="polite">
          {found.map(([name, , items]) => (
            <div className="hgroup" key={name}>
              <h2>{name}</h2>
              <Answers items={items} />
            </div>
          ))}
          {!found.length && <p className="lead">{UI.none}</p>}
          <div className="still">
            <h3>{UI.still}</h3>
            <p>{UI.stillText}</p>
          </div>
        </div>
      </section>
    </main>
  );
}

export const PAGES = { fiyat: PricePage, guven: SecurityPage, sss: HelpPage };
