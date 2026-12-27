/** The sound for a new chat message: chosen per browser, made with Web Audio (no audio files). */

// [pitch in Hz, start in seconds]
export const SOUNDS = {
  cin: [
    [880, 0],
    [1320, 0.09],
  ],
  damla: [
    [620, 0],
    [430, 0.08],
  ],
  zil: [
    [1046, 0],
    [1046, 0.18],
    [1568, 0.36],
  ],
  yumusak: [
    [523, 0],
    [659, 0.12],
    [784, 0.24],
  ],
} as const;
export type SoundName = keyof typeof SOUNDS;

export interface SoundPrefs {
  on: boolean;
  sound: SoundName;
  /** 0 to 100. */
  volume: number;
}
const KEY = "motivera-chat-sound";
const DEFAULTS: SoundPrefs = { on: true, sound: "cin", volume: 70 };

export function parsePrefs(raw: string | null): SoundPrefs {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<SoundPrefs> | null;
    return {
      on: typeof v?.on === "boolean" ? v.on : DEFAULTS.on,
      sound: v?.sound && v.sound in SOUNDS ? v.sound : DEFAULTS.sound,
      volume:
        typeof v?.volume === "number" ? Math.min(100, Math.max(0, v.volume)) : DEFAULTS.volume,
    };
  } catch {
    return DEFAULTS;
  }
}
// Storage can be closed (private windows, blocked site data).
export function soundPrefs(): SoundPrefs {
  try {
    return parsePrefs(localStorage.getItem(KEY));
  } catch {
    return DEFAULTS;
  }
}
export function saveSoundPrefs(prefs: SoundPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Kept for this page only.
  }
}

/** Not for your own message, a muted conversation or the one you are looking at. */
export function shouldRing(m: {
  mine: boolean;
  muted: boolean;
  /** The conversation is open on screen and the window has the focus. */
  watching: boolean;
}): boolean {
  return !m.mine && !m.muted && !m.watching;
}

let audio: AudioContext | undefined;
export function play(sound: SoundName, volume: number) {
  if (typeof AudioContext === "undefined") return;
  audio ??= new AudioContext();
  void audio.resume();
  for (const [hz, at] of SOUNDS[sound]) {
    const start = audio.currentTime + at;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = hz;
    gain.gain.setValueAtTime(Math.max(0.001, volume / 250), start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.3);
  }
}

/** Browsers let a page make sound only after a click or key press: get ready at the first one. */
export function unlockSound() {
  const unlock = () => {
    if (typeof AudioContext === "undefined") return;
    audio ??= new AudioContext();
    void audio.resume();
  };
  const events = ["pointerdown", "keydown"] as const;
  events.forEach((e) => document.addEventListener(e, unlock, { once: true }));
  return () => events.forEach((e) => document.removeEventListener(e, unlock));
}

const openLock = (conversationId: string) => `chat-open:${conversationId}`;

/** Tells the other tabs while this one shows the conversation and has the focus. */
export function holdWatching(conversationId: string) {
  if (!navigator.locks) return () => {};
  let release: (() => void) | undefined;
  const leave = () => {
    release?.();
    release = undefined;
  };
  const watch = () => {
    if (release || !document.hasFocus()) return;
    const held = new Promise<void>((done) => (release = done));
    void navigator.locks.request(openLock(conversationId), { mode: "shared" }, () => held);
  };
  window.addEventListener("focus", watch);
  window.addEventListener("blur", leave);
  watch();
  return () => {
    window.removeEventListener("focus", watch);
    window.removeEventListener("blur", leave);
    leave();
  };
}

/** One tab rings, however many are open, and none while another tab is reading the conversation. */
export async function ring(messageId: string, conversationId: string) {
  const prefs = soundPrefs();
  // A tab nobody has clicked cannot play: it must leave the turn to one that can.
  if (!prefs.on || audio?.state !== "running") return;
  if (!navigator.locks) return play(prefs.sound, prefs.volume);
  const { held } = await navigator.locks.query();
  if (held?.some((l) => l.name === openLock(conversationId))) return;
  void navigator.locks.request(`chat-sound:${messageId}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    play(prefs.sound, prefs.volume);
    // Held a moment, so a tab that hears of the message a little later stays quiet.
    await new Promise((done) => setTimeout(done, 2000));
  });
}
