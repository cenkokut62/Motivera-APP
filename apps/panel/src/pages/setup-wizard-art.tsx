// The setup wizard's live drawings. Same language as EmptyState's scenes (token fills, soft
// lift), bigger, and each one follows what has been typed or picked.
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  AnimatePresence,
  type MotionValue,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const EASE = [0.2, 0, 0, 1] as const;
const spring = { type: "spring", stiffness: 260, damping: 22 } as const;
const lift = "drop-shadow-[0_10px_14px_rgb(0_0_0/0.09)]";
const paper = "fill-background stroke-border";

export interface Person {
  name: string;
  dept: string;
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export const initials = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toLocaleUpperCase("tr-TR"))
    .join("");

function Float({
  children,
  delay = 0,
  y = 7,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
}) {
  return (
    <motion.g
      animate={{ y: [0, -y, 0] }}
      transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay }}
    >
      {children}
    </motion.g>
  );
}

function Pop({
  children,
  delay = 0,
  x = 0,
  y = 0,
}: {
  children: ReactNode;
  delay?: number;
  x?: number;
  y?: number;
}) {
  return (
    <motion.g
      initial={{ opacity: 0, scale: 0.4, x, y }}
      animate={{ opacity: 1, scale: 1, x, y }}
      exit={{ opacity: 0, scale: 0.4 }}
      transition={{ ...spring, delay }}
    >
      {children}
    </motion.g>
  );
}

function Draw({ d, delay = 0, className }: { d: string; delay?: number; className: string }) {
  return (
    <motion.path
      d={d}
      fill="none"
      strokeLinecap="round"
      className={className}
      initial={{ pathLength: 0, opacity: 0 }}
      animate={{ pathLength: 1, opacity: 1 }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    />
  );
}

/** A person as the brand draws one: head and shoulders in a circle. */
function Bust({ r = 26, accent }: { r?: number; accent?: boolean }) {
  const k = r / 26;
  return (
    <g transform={`scale(${k})`}>
      <circle r={26} className={accent ? "fill-primary" : "fill-tint"} />
      <circle cy={-7} r={9} className="fill-background" />
      <path d="M-15 19c2-11 8-15 15-15s13 4 15 15a26 26 0 0 1-30 0z" className="fill-background" />
    </g>
  );
}

const Drift = createContext<{ x: MotionValue<number>; y: MotionValue<number> } | null>(null);

/** Primary surfaces take the brand's violet run instead of one flat fill. */
const GRADIENT = "url(#wiz-violet)";

function Scene({ children, label }: { children: ReactNode; label: string }) {
  const calm = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const x = useSpring(px, { stiffness: 80, damping: 18 });
  const y = useSpring(py, { stiffness: 80, damping: 18 });
  const rotateY = useTransform(x, [-1, 1], [-6, 6]);
  const rotateX = useTransform(y, [-1, 1], [5, -5]);
  useEffect(() => {
    if (calm) return;
    const move = (e: PointerEvent) => {
      px.set((e.clientX / window.innerWidth) * 2 - 1);
      py.set((e.clientY / window.innerHeight) * 2 - 1);
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [calm, px, py]);
  return (
    <Drift.Provider value={{ x, y }}>
      <motion.svg
        viewBox="0 0 480 440"
        role="img"
        aria-label={label}
        style={{ rotateX, rotateY, transformPerspective: 1100 }}
        className="h-auto max-h-full w-full max-w-[40rem] overflow-visible"
      >
        <defs>
          <linearGradient id="wiz-violet" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--primary)" />
            <stop offset="1" stopColor="var(--primary-hover)" />
          </linearGradient>
        </defs>
        {children}
      </motion.svg>
    </Drift.Provider>
  );
}

function Ground({ beads = true }: { beads?: boolean }) {
  const drift = useContext(Drift)!;
  const x = useTransform(drift.x, [-1, 1], [14, -14]);
  const y = useTransform(drift.y, [-1, 1], [10, -10]);
  return (
    <>
      <motion.g style={{ x, y }}>
        <motion.circle
          cx={240}
          cy={210}
          r={170}
          className="fill-accent-soft"
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.6, ease: EASE }}
        />
        {/* two slow orbits, each carrying a bead */}
        {[196, 226].map((r, i) => (
          <motion.g
            key={r}
            style={{ transformBox: "view-box", transformOrigin: "240px 210px" }}
            animate={{ rotate: i ? -360 : 360 }}
            transition={{ duration: 60 + i * 30, repeat: Infinity, ease: "linear" }}
          >
            <circle
              cx={240}
              cy={210}
              r={r}
              fill="none"
              strokeDasharray="2 12"
              strokeLinecap="round"
              className="stroke-primary/25 stroke-2"
            />
            {beads && (
              <circle
                cx={240 + r}
                cy={210}
                r={i ? 5 : 8}
                className={i ? "fill-tint" : "fill-primary/40"}
              />
            )}
          </motion.g>
        ))}
      </motion.g>
      <ellipse cx={240} cy={396} rx={190} ry={14} className="fill-primary/10" />
    </>
  );
}

/** A small floating note saying what the answer on the left leads to. */
function Chip({ x, y, text, done }: { x: number; y: number; text: string; done?: boolean }) {
  // measured, because a per-character guess leaves the pill lopsided
  const label = useRef<SVGTextElement>(null);
  const [measured, setMeasured] = useState(0);
  useLayoutEffect(() => setMeasured(label.current?.getComputedTextLength() ?? 0), [text]);
  const w = (measured || text.length * 6.4) + 52;
  return (
    <g transform={`translate(${x} ${y})`}>
      <Float delay={1.5} y={5}>
        <AnimatePresence mode="popLayout">
          <motion.g
            key={text}
            initial={{ opacity: 0, scale: 0.7, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ ...spring, delay: 0.25 }}
          >
            <g className={lift}>
              <rect x={-w / 2} y={-19} width={w} height={38} rx={19} className={paper} />
            </g>
            <circle cx={-w / 2 + 20} r={9} className={done ? "fill-success" : "fill-primary"} />
            {done && (
              <path
                d={`M${-w / 2 + 15.5} 0l3 3 6-7`}
                fill="none"
                strokeLinecap="round"
                className="stroke-background stroke-2"
              />
            )}
            <text
              ref={label}
              x={-w / 2 + 36}
              y={4.5}
              className="fill-foreground text-[13px] max-lg:text-[16px] font-medium"
            >
              {text}
            </text>
          </motion.g>
        </AnimatePresence>
      </Float>
    </g>
  );
}

export function FirmArt({ name, years }: { name: string; years: number | null }) {
  return (
    <Scene label={name}>
      <Ground />
      <g className={lift}>
        {/* side wing, then the main block */}
        <motion.path
          d="M96 392V222a12 12 0 0 1 12-12h70v182z"
          className={paper}
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={spring}
        />
        <motion.path
          d="M160 392V118a14 14 0 0 1 14-14h142a14 14 0 0 1 14 14v274z"
          className={paper}
          initial={{ y: 60, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ ...spring, delay: 0.08 }}
        />
      </g>
      {[0, 1, 2, 3].map((row) =>
        [0, 1, 2].map((col) => (
          <motion.rect
            key={`${row}-${col}`}
            x={180 + col * 47}
            y={176 + row * 40}
            width={34}
            height={26}
            rx={6}
            className={(row + col) % 3 === 0 ? "fill-primary" : "fill-tint"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 + (3 - row) * 0.12 + col * 0.04 }}
          />
        )),
      )}
      {[0, 1, 2].map((row) => (
        <rect
          key={row}
          x={112}
          y={232 + row * 42}
          width={34}
          height={24}
          rx={6}
          className="fill-tint"
        />
      ))}
      <path d="M221 392v-40a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v40z" className="fill-ink" />
      <rect x={176} y={122} width={138} height={38} rx={10} fill={GRADIENT} />
      <AnimatePresence mode="popLayout">
        <motion.text
          key={name}
          x={245}
          y={147}
          textAnchor="middle"
          className="fill-on-primary font-heading text-[17px] font-semibold"
          initial={{ opacity: 0.4 }}
          animate={{ opacity: 1 }}
        >
          {clip(name || t("Firmanız"), 14)}
        </motion.text>
      </AnimatePresence>
      {years !== null && (
        <Float delay={0.5}>
          <g className={lift}>
            <rect x={312} y={232} width={118} height={132} rx={18} className={paper} />
            <rect x={354} y={222} width={34} height={20} rx={8} className="fill-ink" />
            <g transform="translate(371 276)">
              <Bust r={24} accent />
            </g>
            <text
              x={371}
              y={330}
              textAnchor="middle"
              className="fill-foreground font-heading text-[26px] font-semibold"
            >
              {t("{n} yıl", { n: years })}
            </text>
            <text
              x={371}
              y={350}
              textAnchor="middle"
              className="fill-foreground-muted text-[12px] max-lg:text-[16px]"
            >
              {t("kıdeminiz")}
            </text>
          </g>
        </Float>
      )}
      {/* a tree, so the building stands somewhere */}
      <rect x={66} y={352} width={6} height={40} rx={3} className="fill-border-strong/50" />
      <Float y={3}>
        <circle cx={69} cy={336} r={28} className="fill-tint" />
        <circle cx={56} cy={352} r={16} className="fill-primary/30" />
      </Float>
      <Chip x={120} y={92} text={t("Çalışanlarınız bunu görür")} />
    </Scene>
  );
}

export function OrgArt({ name, departments }: { name: string; departments: string[] }) {
  const shown = departments.slice(0, 8);
  const n = shown.length;
  const spot = (i: number) => {
    const row = Math.floor(i / 4);
    const inRow = Math.min(4, n - row * 4);
    return { x: 240 + ((i % 4) - (inRow - 1) / 2) * 112, y: 236 + row * 118 };
  };
  return (
    <Scene label={t("{n} departman", { n: departments.length })}>
      <Ground beads={false} />
      {shown.map((dep, i) => {
        const p = spot(i);
        return (
          <Draw
            key={`${clip(dep, 14)}
-${p.x}-${p.y}`}
            d={`M240 112C240 ${p.y - 80} ${p.x} ${112 + 30} ${p.x} ${p.y - 34}`}
            delay={i * 0.04}
            className="stroke-primary/45 stroke-2"
          />
        );
      })}
      <g transform="translate(240 82)">
        <Float y={4}>
          <g className={lift}>
            <circle r={44} fill={GRADIENT} />
            <text
              y={9}
              textAnchor="middle"
              className="fill-on-primary font-heading text-[26px] font-semibold"
            >
              {initials(name)}
            </text>
          </g>
        </Float>
      </g>
      <AnimatePresence>
        {shown.map((dep, i) => (
          <Pop key={dep} {...spot(i)} delay={0.15 + i * 0.04}>
            <g className={lift}>
              <circle r={33} className="fill-background" />
              <Bust r={26} />
            </g>
            <text
              y={52}
              textAnchor="middle"
              className="fill-foreground text-[13px] max-lg:text-[16px] font-medium"
            >
              {dep}
            </text>
          </Pop>
        ))}
      </AnimatePresence>
      <Chip
        x={392}
        y={70}
        text={t("{n} departman", { n: departments.length })}
        done={departments.length > 0}
      />
    </Scene>
  );
}

const hourPoint = (hour: number, r: number) => {
  const a = (hour / 24) * Math.PI * 2 - Math.PI / 2;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
};

export function CalendarArt({
  days,
  from,
  to,
  weekly,
}: {
  days: boolean[];
  from: number;
  to: number;
  weekly: number;
}) {
  const [x1, y1] = hourPoint(from, 54);
  const [x2, y2] = hourPoint(to, 54);
  const arc = `M${x1} ${y1}A54 54 0 ${to - from > 12 ? 1 : 0} 1 ${x2} ${y2}`;
  return (
    <Scene label={t("Haftada {n} saat", { n: weekly.toLocaleString(dateLocale()) })}>
      <Ground />
      <g className={lift}>
        <rect x={62} y={84} width={318} height={262} rx={22} className={paper} />
        <path d="M62 106a22 22 0 0 1 22-22h274a22 22 0 0 1 22 22v34H62z" fill={GRADIENT} />
      </g>
      {[112, 176, 266, 330].map((x) => (
        <rect key={x} x={x} y={68} width={10} height={34} rx={5} className="fill-ink" />
      ))}
      {[t("Pzt"), t("Sal"), t("Çar"), t("Per"), t("Cum"), t("Cmt"), t("Paz")].map((d, i) => (
        <text
          key={i}
          x={95 + i * 42}
          y={168}
          textAnchor="middle"
          className="fill-foreground-muted text-[13px] max-lg:text-[16px] font-semibold"
        >
          {d.slice(0, 2)}
        </text>
      ))}
      {[0, 1, 2, 3].map((week) =>
        days.map((works, i) => (
          <motion.rect
            key={`${week}-${i}`}
            x={79 + i * 42}
            y={182 + week * 38}
            width={32}
            height={28}
            rx={9}
            className={works ? "fill-tint" : "fill-surface-muted"}
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: works ? 1 : 0.55, opacity: 1 }}
            transition={{ ...spring, delay: (week + i) * 0.025 }}
          />
        )),
      )}
      <g transform="translate(372 310)">
        <Float delay={1} y={6}>
          <g className={lift}>
            <circle r={72} className={paper} />
          </g>
          <circle r={54} fill="none" className="stroke-surface-muted stroke-[11]" />
          <motion.path
            key={arc}
            d={arc}
            fill="none"
            strokeLinecap="round"
            className="stroke-primary stroke-[11]"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.8, ease: EASE }}
          />
          <text
            y={4}
            textAnchor="middle"
            className="fill-foreground font-heading text-[26px] font-semibold"
          >
            {weekly.toLocaleString(dateLocale())}
          </text>
          <text
            y={22}
            textAnchor="middle"
            className="fill-foreground-muted text-[11px] max-lg:text-[15px]"
          >
            {t("saat/hafta")}
          </text>
        </Float>
      </g>
      <Chip x={116} y={372} text={t("Resmî tatiller dahil")} done />
    </Scene>
  );
}

const SEATS = [
  { x: 82, y: 102 },
  { x: 398, y: 92 },
  { x: 72, y: 300 },
  { x: 408, y: 292 },
];

export function TeamArt({
  people,
  total,
  send,
}: {
  people: Person[];
  total: number;
  send: boolean;
}) {
  const calm = useReducedMotion();
  return (
    <Scene label={t("{n} personel kartı", { n: total })}>
      <Ground beads={false} />
      {SEATS.map((s, i) => {
        const d = `M240 212Q${(240 + s.x) / 2} ${s.y - 46} ${s.x} ${s.y}`;
        return (
          <g key={i}>
            <path
              d={d}
              fill="none"
              strokeDasharray="3 9"
              strokeLinecap="round"
              className="stroke-primary/45 stroke-[2.5]"
            />
            {send && !calm && i < people.length && (
              <motion.g
                initial={{ offsetDistance: "0%", opacity: 0 }}
                animate={{ offsetDistance: "78%", opacity: [0, 1, 1, 0] }}
                transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.45, ease: "easeInOut" }}
                style={{ offsetPath: `path("${d}")`, offsetRotate: "0deg" }}
              >
                <rect x={-17} y={-12} width={34} height={24} rx={5} className="fill-primary" />
                <path d="M-13 -8L0 2l13-10" fill="none" className="stroke-on-primary stroke-2" />
              </motion.g>
            )}
          </g>
        );
      })}
      <g className={lift}>
        <rect x={188} y={116} width={104} height={196} rx={22} className={paper} />
        <rect x={198} y={128} width={84} height={172} rx={13} className="fill-tint/50" />
        <rect x={222} y={134} width={36} height={8} rx={4} className="fill-background" />
      </g>
      {[0, 1, 2].map((i) => (
        <Pop key={i} x={240} y={182 + i * 40} delay={0.2 + i * 0.12}>
          <rect x={-34} y={-13} width={68} height={28} rx={9} className="fill-background" />
          <circle cx={-20} cy={1} r={7} className="fill-primary" />
          <rect x={-8} y={-5} width={32} height={5} rx={2.5} className="fill-foreground/60" />
          <rect x={-8} y={4} width={24} height={4} rx={2} className="fill-border-strong/40" />
        </Pop>
      ))}
      {SEATS.slice(people.length).map((s, i) => (
        <circle
          key={`empty-${i}`}
          cx={s.x}
          cy={s.y}
          r={34}
          strokeDasharray="4 8"
          className="fill-background stroke-primary/40 stroke-2"
        />
      ))}
      {people.slice(0, SEATS.length).map((p, i) => (
        <Pop key={clip(p.name, 18)} {...SEATS[i]!} delay={0.25 + i * 0.1}>
          <Float delay={i} y={5}>
            <g className={lift}>
              <circle r={39} className="fill-background" />
              <Bust r={32} accent={i % 2 === 0} />
            </g>
            <text
              y={58}
              textAnchor="middle"
              className="fill-foreground text-[13px] max-lg:text-[16px] font-medium"
            >
              {p.name}
            </text>
          </Float>
        </Pop>
      ))}
      <Chip
        x={240}
        y={362}
        text={
          send
            ? t("Geçici kodlar SMS ile gidecek")
            : total
              ? t("{n} personel kartı", { n: total })
              : t("Henüz personel kartı yok")
        }
        done={send}
      />
    </Scene>
  );
}

export function LegalArt({ read }: { read: boolean }) {
  return (
    <Scene label={t("Aydınlatma metni")}>
      <Ground />
      <Float y={5}>
        <g className={lift}>
          <path
            d="M132 70h150l62 62v232a16 16 0 0 1-16 16H132a16 16 0 0 1-16-16V86a16 16 0 0 1 16-16z"
            className={paper}
          />
          <path d="M282 70v46a16 16 0 0 0 16 16h46z" className="fill-tint" />
        </g>
        <rect x={146} y={112} width={104} height={12} rx={6} className="fill-foreground/75" />
        {[160, 184, 208, 232, 256, 280].map((y, i) => (
          <motion.rect
            key={y}
            x={146}
            y={y}
            height={8}
            rx={4}
            className="fill-border-strong/30"
            initial={{ width: 0 }}
            animate={{ width: [168, 152, 162, 120, 166, 96][i] }}
            transition={{ delay: 0.2 + i * 0.09, duration: 0.5, ease: EASE }}
          />
        ))}
        <rect x={146} y={330} width={86} height={3} rx={1.5} className="fill-border-strong/50" />
        <AnimatePresence>
          {read && (
            <motion.g
              initial={{ scale: 2.4, opacity: 0, rotate: -30 }}
              animate={{ scale: 1, opacity: 1, rotate: -12 }}
              exit={{ opacity: 0 }}
              transition={spring}
            >
              <circle cx={188} cy={318} r={34} fill="none" className="stroke-success stroke-4" />
              <path
                d="M173 318l11 11 20-22"
                fill="none"
                strokeLinecap="round"
                className="stroke-success stroke-[6]"
              />
            </motion.g>
          )}
        </AnimatePresence>
      </Float>
      <g transform="translate(356 300)">
        <Float delay={2} y={8}>
          <path
            d="M0-66l56 20v40c0 36-24 60-56 74-32-14-56-38-56-74v-40z"
            fill={GRADIENT}
            className={lift}
          />
          <rect x={-18} y={-4} width={36} height={28} rx={7} className="fill-on-primary" />
          <path
            d="M-11-4v-8a11 11 0 0 1 22 0v8"
            fill="none"
            className="stroke-on-primary stroke-[5]"
          />
          <circle cy={9} r={4.5} className="fill-primary" />
        </Float>
      </g>
      <Chip x={372} y={40} text={read ? t("Onaylandı") : t("Onayınız bekleniyor")} done={read} />
    </Scene>
  );
}

const STATIONS = [
  { x: 108, y: 90 },
  { x: 372, y: 210 },
  { x: 108, y: 330 },
];

export function FlowArt({ name, path }: { name: string; path: string[] }) {
  const stops = path.length === 2 ? [STATIONS[0]!, STATIONS[1]!] : STATIONS;
  const legs = ["C220 90 260 210 372 210", "C260 210 220 330 108 330"];
  const road = `M108 90${legs.slice(0, stops.length - 1).join("")}`;
  const calm = useReducedMotion();
  return (
    <Scene label={name}>
      <Ground beads={false} />
      <path d={road} fill="none" strokeLinecap="round" className="stroke-background stroke-[18]" />
      <Draw key={road} d={road} className="stroke-primary/40 stroke-[3]" />
      {!calm && (
        <motion.circle
          key={`dot-${name}`}
          r={11}
          className="fill-primary"
          initial={{ offsetDistance: "0%" }}
          animate={{ offsetDistance: "100%" }}
          transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut", repeatDelay: 0.6 }}
          style={{ offsetPath: `path("${road}")` }}
        />
      )}
      {stops.map((s, i) => (
        <Pop key={`${name}-${i}`} {...s} delay={0.15 + i * 0.25}>
          <g className={lift}>
            <circle r={45} className="fill-background" />
            <Bust r={37} accent={i === 1} />
          </g>
          <text
            y={68}
            textAnchor="middle"
            className="fill-foreground text-[14px] max-lg:text-[17px] font-semibold"
          >
            {path[i]}
          </text>
        </Pop>
      ))}
      <Chip x={372} y={362} text={t("{n} adımda sonuçlanır", { n: stops.length })} />
    </Scene>
  );
}

export function DoneArt({ name }: { name: string }) {
  return (
    <Scene label={name}>
      <Ground />
      {Array.from({ length: 28 }, (_, i) => {
        const a = (i / 28) * Math.PI * 2;
        const r = 150 + (i % 4) * 28;
        return (
          <motion.rect
            key={i}
            width={i % 3 ? 7 : 11}
            height={i % 3 ? 12 : 7}
            rx={2}
            className={["fill-primary", "fill-tint", "fill-success", "fill-primary/50"][i % 4]}
            initial={{ x: 240, y: 230, opacity: 0, rotate: 0 }}
            animate={{
              x: 240 + Math.cos(a) * r,
              y: [230, 230 + Math.sin(a) * r - 30, 230 + Math.sin(a) * r + 40],
              opacity: [0, 1, 0],
              rotate: 280 + i * 20,
            }}
            transition={{ duration: 1.8, delay: 0.8, ease: "easeOut" }}
          />
        );
      })}
      <g className={lift}>
        <rect x={164} y={120} width={152} height={272} rx={16} className={paper} />
      </g>
      {[0, 1, 2, 3].map((row) =>
        [0, 1, 2].map((col) => (
          <motion.rect
            key={`${row}-${col}`}
            x={185 + col * 40}
            y={182 + row * 40}
            width={30}
            height={26}
            rx={6}
            className="fill-primary"
            initial={{ opacity: 0.1 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2 + row * 0.15 + col * 0.05 }}
          />
        )),
      )}
      <rect x={182} y={136} width={116} height={30} rx={9} className="fill-ink" />
      <text
        x={240}
        y={156}
        textAnchor="middle"
        className="fill-surface font-heading text-[14px] max-lg:text-[17px] font-semibold"
      >
        {clip(name, 14)}
      </text>
      <path d="M221 392v-36a8 8 0 0 1 8-8h22a8 8 0 0 1 8 8v36z" className="fill-ink" />
      {[
        { x: 92, y: 352 },
        { x: 138, y: 362 },
        { x: 344, y: 362 },
        { x: 390, y: 352 },
      ].map((p, i) => (
        <Pop key={i} {...p} delay={0.5 + i * 0.1}>
          <Float delay={i} y={8}>
            <g className={lift}>
              <Bust r={24} accent={i % 2 === 0} />
            </g>
          </Float>
        </Pop>
      ))}
      <Pop x={316} y={120} delay={0.9}>
        <circle r={34} className="fill-success" />
        <path
          d="M-15 1l10 10 20-22"
          fill="none"
          strokeLinecap="round"
          className="stroke-background stroke-[7]"
        />
      </Pop>
    </Scene>
  );
}
