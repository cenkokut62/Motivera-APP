/** @jsxImportSource ./i18n */
"use client";
import { lang } from "./i18n/core";
// Motion pieces shared by every page. Library parts come from @animate-ui/react; scramble and spotlight are ours.
import { Effect } from "@animate-ui/react/primitives/effects/effect";
import { ImageZoom } from "@animate-ui/react/primitives/effects/image-zoom";
import { Magnetic } from "@animate-ui/react/primitives/effects/magnetic";
import { SplittingText } from "@animate-ui/react/primitives/texts/splitting";
import * as icons from "@motivera/ui/icons";
import Lenis from "lenis";
import "lenis/dist/lenis.css";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

// The server renders the moving version, so reduced motion applies after the first client render.
export function useCalm() {
  const reduced = useReducedMotion();
  const [calm, setCalm] = useState(false);
  useEffect(() => setCalm(!!reduced), [reduced]);
  return calm;
}

export let lenis = null;
export function useLenis() {
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    lenis = new Lenis({ autoRaf: true, lerp: 0.1, allowNestedScroll: true });
    return () => {
      lenis.destroy();
      lenis = null;
    };
  }, [reduced]);
}
export function scrollToY(target, immediate) {
  lenis?.resize(); // a new page has a new height before the observer notices
  if (lenis)
    return lenis.scrollTo(target, {
      immediate,
      offset: typeof target === "number" ? 0 : -90,
      force: true,
    });
  if (typeof target === "number") window.scrollTo(0, target);
  else target.scrollIntoView();
}

export function Icon({ name, size = 22, ...props }) {
  const C = icons[name] ?? icons.Blocks;
  return <C size={size} animateOnHover aria-hidden="true" {...props} />;
}

// With reduced motion nothing waits for scroll: everything is just there.
export function Reveal({ children, delay = 0, ...props }) {
  if (useCalm()) return <div {...props}>{children}</div>;
  return (
    <Effect
      inView
      inViewOnce
      inViewMargin="-60px"
      fade
      blur={{ initialBlur: 8 }}
      slide={{ offset: 36 }}
      delay={delay}
      {...props}
    >
      {children}
    </Effect>
  );
}
export function Words({ as: Tag = "h2", text, className, delay = 0 }) {
  if (useCalm()) return <Tag className={className}>{text}</Tag>;
  return (
    <Tag className={className} aria-label={text}>
      <SplittingText
        aria-hidden="true"
        type="words"
        text={text}
        inView
        inViewOnce
        delay={delay}
        stagger={0.05}
        initial={{ y: 28, opacity: 0, filter: "blur(10px)" }}
        animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
        transition={{ duration: 0.7, ease: [0.2, 0, 0, 1] }}
      />
    </Tag>
  );
}
/** Uncovers its content from a smaller, rounded window. */
export function Clip({ children, className, from = "inset(14% 10% 0% 10% round 32px)" }) {
  const ref = useRef(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const reduced = useCalm();
  return (
    <div ref={ref} className={className}>
      <motion.div
        initial={reduced ? false : { clipPath: from }}
        animate={seen && !reduced ? { clipPath: "inset(0% 0% 0% 0% round 0px)" } : undefined}
        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
        style={{ height: "100%" }}
      >
        {children}
      </motion.div>
    </div>
  );
}
export const Cta = ({ href, primary, children, className = "" }) => (
  <Magnetic strength={0.35} range={90} onlyOnHover disableOnTouch asChild>
    <a className={`btn ${primary ? "p" : ""} ${className}`} href={href}>
      <span>{children}</span>
    </a>
  </Magnetic>
);
/** Card whose border and surface light up under the pointer. */
export function Spot({ as: Tag = "div", className = "", children, ...props }) {
  return (
    <Tag
      {...props}
      className={`spot ${className}`}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      {children}
    </Tag>
  );
}
const GLYPHS = "ABCÇDEFGĞHIİJKLMNOÖPRSŞTUÜVYZ0123456789";
export function Scramble({ text, run }) {
  const [out, setOut] = useState(text);
  const reduced = useCalm();
  useEffect(() => {
    if (reduced) return setOut(text);
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      setOut(
        [...text]
          .map((c, n) => (c === " " || n < i / 2 ? c : GLYPHS[(Math.random() * GLYPHS.length) | 0]))
          .join(""),
      );
      if (i / 2 >= text.length) clearInterval(id);
    }, 28);
    return () => clearInterval(id);
  }, [text, run, reduced]);
  return (
    <span aria-label={text}>
      <span aria-hidden="true">{out}</span>
    </span>
  );
}

// Screens reshot in every language (public/assets/<lang>/).
const TRANSLATED = new Set(
  "akis-editoru organizasyon personel personel-1 talepler zimmet evrak duyurular roller yonetmelikler duyuru-editoru egitimler perf-calibration".split(
    " ",
  ),
);

// A crop of a 2560x1600 panel screenshot: [x, y, width] as fractions of the image.
const CROP = {
  full: [0, 0, 1],
  flow: [0.21, 0.12, 0.5],
  rule: [0.23, 0.38, 0.27],
  panel: [0.67, 0.22, 0.33],
  req: [0.21, 0.1, 0.79],
  people: [0.21, 0.33, 0.66],
  asset: [0.21, 0.22, 0.6],
  org: [0.2, 0.08, 0.8],
  edit: [0.27, 0.1, 0.4],
};
export function Shot({ name, crop = "full", zoom = false, className = "", ...props }) {
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const fit = () => setBox({ W: el.clientWidth, H: el.clientHeight });
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [x, y, w] = CROP[crop] ?? CROP.full;
  let style = { width: "100%" };
  if (box?.W) {
    const width = Math.max(box.W / w, box.H * 1.6);
    style = {
      width,
      left: -Math.min(x * width, width - box.W),
      top: -Math.min((y * width) / 1.6, Math.max(0, width / 1.6 - box.H)),
    };
  }
  const img = (
    <img
      src={`/assets/${lang !== "tr" && TRANSLATED.has(name) ? `${lang}/` : ""}${name}.jpg`}
      alt="Motivera panel ekranı"
      style={style}
    />
  );
  return (
    <div ref={ref} className={`shot ${className}`} {...props}>
      {zoom ? (
        <ImageZoom zoomScale={1.35}>
          <div className="zoom">{img}</div>
        </ImageZoom>
      ) : (
        img
      )}
    </div>
  );
}
export const Win = ({ children, url = "panel.motivera.app/kaya-tekstil" }) => (
  <div className="window">
    <div className="chrome">
      <i />
      <i />
      <i />
      <span>{url}</span>
    </div>
    {children}
  </div>
);
