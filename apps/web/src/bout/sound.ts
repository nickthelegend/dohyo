/**
 * What a bout sounds like, made from noise and a few tones like everything in lib/feel.ts, and under the same switches in
 * Settings. The hall hums while a bout is quick or nearly over; a long fight is almost silent until somebody moves.
 */
import { awake, canBuzz, feelOn, speaker, tone } from "../lib/feel";
import type { Beat } from "./engine";

const quiet = () => document.visibilityState !== "visible" || !feelOn("sound");
const buzz = (v: number | number[]) => {
  if (document.visibilityState === "visible" && feelOn("buzz") && canBuzz()) navigator.vibrate(v);
};

/** A big drum: a tone that falls as the skin settles. */
function drum(c: AudioContext, p: number, hz: number) {
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.setValueAtTime(hz * 1.7, t);
  o.frequency.exponentialRampToValueAtTime(hz * 0.5, t + 0.16);
  g.gain.setValueAtTime(1.9 * p, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
  o.connect(g).connect(speaker());
  o.start(t);
  o.stop(t + 0.36);
}
const sheets = new Map<number, AudioBuffer>();
function rush(c: AudioContext, p: number, hz: number, long: number, type: BiquadFilterType = "bandpass") {
  let b = sheets.get(long);
  if (!b) {
    b = c.createBuffer(1, Math.ceil(c.sampleRate * long), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    sheets.set(long, b);
  }
  const n = c.createBufferSource();
  n.buffer = b;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  const g = c.createGain();
  g.gain.value = 2.2 * p;
  n.connect(f).connect(g).connect(speaker());
  n.start();
}

/** One hall per ring on the page. */
export class Hall {
  private crowd: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private level = 0;

  /** How loud the seats are, from 0 to about 1. */
  hum(v: number, slow = 0.4) {
    this.level = v;
    if (quiet()) return this.hush();
    const c = v > 0 || this.crowd ? awake() : null;
    if (!c) return;
    if (!this.crowd) {
      const b = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
      const d = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) d[i] = last = last * 0.93 + (Math.random() * 2 - 1) * 0.07;
      this.source = c.createBufferSource();
      this.source.buffer = b;
      this.source.loop = true;
      const f = c.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 700;
      f.Q.value = 0.4;
      this.crowd = c.createGain();
      this.crowd.gain.value = 0.0001;
      this.source.connect(f).connect(this.crowd).connect(speaker());
      this.source.start();
    }
    this.crowd.gain.setTargetAtTime(v * 2.2, c.currentTime, slow);
  }
  /** A cheer that swells and falls back to how it was. */
  roar(v: number) {
    const back = this.level;
    this.hum(v, 0.05);
    setTimeout(() => this.level === v && this.hum(back, 0.5), 700);
  }
  private hush() {
    this.source?.stop();
    this.source = this.crowd = null;
  }
  /** Another tab, or the switch: silence now, and the same hum when it comes back. */
  check = () => (quiet() ? this.hush() : this.level > 0 && this.hum(this.level));
  leave() {
    this.level = 0;
    this.hush();
  }

  beat(k: Beat, p: number) {
    if (k === "stamp") buzz(14);
    if (k === "clash") buzz([30, 30, 60]);
    if (k === "land") buzz(70);
    const c = quiet() ? null : awake();
    if (!c) return;
    if (k === "stamp") drum(c, 0.8 * p, 70);
    else if (k === "shove") drum(c, 0.4 * p, 120), rush(c, 0.3 * p, 420, 0.1);
    else if (k === "salt") rush(c, 0.5, 5_200, 0.35, "highpass");
    else if (k === "clash") drum(c, 1.2, 60), rush(c, 1, 700, 0.22), this.roar(0.7);
    else if (k === "throw") rush(c, 0.8, 900, 0.5), drum(c, 1, 90);
    else if (k === "land") drum(c, 1.3, 50);
    else if (k === "jump") tone(c, 420, c.currentTime, 0.12, 0.4, "triangle");
    else this.roar(1.1);
  }
  /** A tap on Cheer: higher with every quick one. */
  cheer(combo: number) {
    const c = quiet() ? null : awake();
    if (c) drum(c, 0.35, 130 + Math.min(12, combo) * 9);
  }
}
