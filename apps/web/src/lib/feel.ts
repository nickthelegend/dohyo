/**
 * Sound and vibration. Every sound is made here from a few tones, so there is no file to load: a struck bell, two
 * wooden clappers, a short tune up or down, a pop. Both can be switched off in Settings, and the choice stays.
 */
type Kind = "bell" | "clap" | "win" | "lose" | "pop" | "ping";

const KEY = { sound: "dohyo:sound", buzz: "dohyo:buzz" } as const;
const read = (k: keyof typeof KEY) => {
  try {
    return localStorage.getItem(KEY[k]) !== "off";
  } catch {
    return true;
  }
};
export const feelOn = read;
export function setFeel(k: keyof typeof KEY, on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY[k]);
    else localStorage.setItem(KEY[k], "off");
  } catch {
    /* storage blocked: it stays on */
  }
}
/** iPhones have no such thing in a browser, so there is nothing to switch there. */
export const canBuzz = () => typeof navigator.vibrate === "function" && matchMedia("(pointer: coarse)").matches;
/** Like sound, it waits for the first tap: before that Chrome does nothing and writes a warning into the console. */
export function buzz(v: number | number[]) {
  if (read("buzz") && canBuzz() && navigator.userActivation?.hasBeenActive !== false) navigator.vibrate(v);
}

const LOUD = 0.22;
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
/** A browser lets a page make sound only after a tap. Until then the sounds are skipped, not saved up. */
export function awake(): AudioContext | null {
  if (!navigator.userActivation?.hasBeenActive) return null;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = LOUD;
    out.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
export function tone(c: AudioContext, hz: number, at: number, long: number, loud: number, type: OscillatorType = "sine") {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = hz;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(loud, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + long);
  o.connect(g).connect(out!);
  o.start(at);
  o.stop(at + long + 0.02);
}
/** Where every sound goes, so one loudness counts for all. */
export const speaker = () => out!;
/** Wood on wood: a very short burst of noise around one pitch. */
function wood(c: AudioContext, at: number, hz: number) {
  const n = c.createBufferSource();
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * 0.06), c.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.009));
  n.buffer = b;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = hz;
  f.Q.value = 5;
  const g = c.createGain();
  g.gain.value = 3.2;
  n.connect(f).connect(g).connect(out!);
  n.start(at);
}
const SOUND: Record<Kind, (c: AudioContext, t: number) => void> = {
  // A bell's overtones aren't whole multiples; that is what makes it a bell.
  bell: (c, t) => [1, 2.01, 2.76, 5.4].forEach((k, i) => tone(c, 392 * k, t, 2.4 / (i + 1), 0.7 / (i + 1))),
  clap: (c, t) => (wood(c, t, 2_100), wood(c, t + 0.13, 2_300)),
  win: (c, t) => [523, 659, 784, 1047].forEach((hz, i) => tone(c, hz, t + i * 0.09, 0.5, 0.5, "triangle")),
  lose: (c, t) => [392, 330, 262].forEach((hz, i) => tone(c, hz, t + i * 0.13, 0.5, 0.45, "triangle")),
  pop: (c, t) => (tone(c, 620, t, 0.09, 0.5), tone(c, 930, t + 0.035, 0.1, 0.35)),
  ping: (c, t) => (tone(c, 988, t, 0.18, 0.4), tone(c, 1319, t + 0.08, 0.26, 0.35)),
};
const BUZZ: Record<Kind, number | number[]> = { bell: [30, 40, 60], clap: 16, win: [20, 40, 20, 40, 80], lose: 90, pop: 8, ping: 14 };

export function feel(k: Kind) {
  if (document.visibilityState !== "visible") return;
  buzz(BUZZ[k]);
  if (!read("sound")) return;
  const c = awake();
  if (c) SOUND[k](c, c.currentTime + 0.01);
}
