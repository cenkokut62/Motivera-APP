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

/** One tab rings, however many are open. */
export function ring(messageId: string) {
  const prefs = soundPrefs();
  if (!prefs.on) return;
  if (!navigator.locks) return play(prefs.sound, prefs.volume);
  void navigator.locks.request(`chat-sound:${messageId}`, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    play(prefs.sound, prefs.volume);
    // Held a moment, so a tab that hears of the message a little later stays quiet.
    await new Promise((done) => setTimeout(done, 2000));
  });
}
