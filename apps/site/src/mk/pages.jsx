/** @jsxImportSource ./i18n */
"use client";
import { Tilt, TiltContent } from "@animate-ui/react/primitives/effects/tilt";
import { motion, useScroll, useTransform } from "motion/react";
import { useRef } from "react";
import { DEMOS, Phone } from "./demos";
import { lang, path, tr } from "./i18n/core";
import { DOCS, F } from "./data";
import { Flow, SCENES } from "./scenes";
import { Clip, Cta, Icon, Reveal, Shot, Spot, Win, Words } from "./fx";

function Visual({ spec, zoom }) {
  const [kind, name, crop] = spec.split(":");
  if (kind === "shot") return <Shot name={name} crop={crop} zoom={zoom} />;
  if (kind === "phone") return <Phone shot={name} />;
  const Demo = DEMOS[kind];
  return <Demo v={name} />;
}

export function Feature({ id }) {
  const f = F[id];
  const ref = useRef(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [70, -70]);
  const [kind, name] = f.kind.split(":");
  const Demo = DEMOS[kind];
  const rest = Object.keys(F).filter((k) => k !== id);
  const Scene = SCENES[id];
  return (
    <main>
      <section className={`wrap phead ${kind === "shot" ? "" : "split"}`}>
        <div>
          <p className="crumb">
            <a href="#home">Ana sayfa</a> / {f.name}
          </p>
          <span className="ic lg">
            <Icon name={f.icon} size={30} animate />
          </span>
          <Words as="h1" text={f.title} />
          <Reveal delay={200}>
            <p className="lead">{f.lead}</p>
            <div className="acts">
              <Cta primary className="big-btn" href="#kayit">
                14 gün ücretsiz deneyin
                <i aria-hidden="true">
                  <Icon name="ArrowRight" size={18} />
                </i>
              </Cta>
              <Cta className="big-btn ghost" href="#fiyat">
                <i aria-hidden="true">
                  <Icon name="Tag" size={18} />
                </i>
                Fiyatları görün
              </Cta>
            </div>
          </Reveal>
        </div>
        <div className="lead-media" data-morph>
          {kind === "shot" ? (
            <Tilt maxTilt={4} perspective={1400}>
              <TiltContent>
                <Win>
                  <Shot name={name} style={{ aspectRatio: "16/9.6" }} />
                </Win>
              </TiltContent>
            </Tilt>
          ) : (
            <div className="demo">
              <Demo />
            </div>
          )}
        </div>
      </section>
      {Scene && <Scene />}
      <Flow id={id} />
      <div className="wrap zigs" ref={ref}>
        {f.blocks.map(([t, p, list, spec], i) => (
          <section className={`zig ${i % 2 ? "flip" : ""}`} key={t}>
            <div>
              <Words text={t} />
              <Reveal>
                <p>{p}</p>
                <ul>
                  {list.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </Reveal>
            </div>
            <Clip className={`vis ${spec.startsWith("shot") ? "isshot" : ""}`}>
              <motion.div style={spec.startsWith("shot") ? undefined : { y }} className="vis-in">
                <Visual spec={spec} zoom />
              </motion.div>
            </Clip>
          </section>
        ))}
      </div>
      <section className="wrap" style={{ paddingTop: 100 }}>
        <Words text="Diğer modüller" className="h-sm" />
        <div className="more">
          {rest.map((k) => (
            <Spot as="a" key={k} href={`#${k}`}>
              <Icon name={F[k].icon} />
              <b>{F[k].name}</b>
              <span>{F[k].short}</span>
            </Spot>
          ))}
        </div>
      </section>
    </main>
  );
}

export function Legal({ id, doc }) {
  // The documents link to each other with the Turkish paths; point them at the current language.
  const html = doc.html.replace(/href="\/([a-z0-9-]+)(?=["#?])/g, (m, slug) =>
    DOCS.some(([k]) => k === slug) ? `href="${path(`y/${slug}`)}` : m,
  );
  return (
    <main>
      <div className="dochead">
        <img className="bg" src="/assets/motivera-emblem.svg" alt="" />
        <div className="wrap">
          <div className="brand">
            <img className="e" src="/assets/motivera-emblem.svg" alt="" />
            <img className="w l" src="/assets/motivera-logo-on-light.svg" alt="Motivera" />
            <img className="w d" src="/assets/motivera-logo-on-dark.svg" alt="Motivera" />
          </div>
          <Words
            as="h1"
            text={
              lang === "tr" || doc.local
                ? doc.title
                : tr(DOCS.find(([k]) => k === id)?.[1] ?? doc.title)
            }
          />
          <p>
            {lang === "tr"
              ? `Sürüm ${doc.version}, son güncelleme ${doc.updated}`
              : `${{ en: "Version", de: "Version", fr: "Version", es: "Versión" }[lang]} ${doc.version}, ${doc.updated}`}
          </p>
          {!doc.local && lang !== "tr" && (
            <p className="binding">
              {
                {
                  en: "This document is currently available in Turkish only.",
                  de: "Dieses Dokument liegt derzeit nur auf Türkisch vor.",
                  fr: "Ce document n'est pour l'instant disponible qu'en turc.",
                  es: "Este documento está disponible por ahora solo en turco.",
                }[lang]
              }
            </p>
          )}
          {doc.local && (
            <p className="binding">
              {
                {
                  en: "This is a translation. The Turkish text is binding.",
                  de: "Dies ist eine Übersetzung. Verbindlich ist der türkische Text.",
                  fr: "Ceci est une traduction. Seul le texte turc fait foi.",
                  es: "Esta es una traducción. El texto en turco es el que prevalece.",
                }[lang]
              }
            </p>
          )}
        </div>
      </div>
      <div className="wrap doc">
        <aside data-lenis-prevent>
          <h4>Sözleşme ve politikalar</h4>
          {DOCS.map(([k, n]) => (
            <a key={k} href={`#y/${k}`} className={k === id ? "on" : ""}>
              {k === id && <motion.i layoutId="doc-pill" />}
              {n}
            </a>
          ))}
        </aside>
        <article className="prose" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </main>
  );
}
