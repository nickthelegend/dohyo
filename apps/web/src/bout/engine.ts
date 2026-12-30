/**
 * The bout: two wrestlers shove each other across the ring as the score moves. One canvas, no library.
 *
 * It only shows the score it is given. `lead` runs from -1 (b is far ahead) to 1 (a is far ahead); nothing in here, and
 * no tap on Cheer, can change who wins. World units are the pixels of the ring's picture, 1536 x 1024.
 */
import type { Cut, Look } from "./cut";
import type { Pose } from "../fighters";
import type { GoalLevel } from "@dohyo/sdk";
import { handful, saltOf } from "./salt";

const W = 1536;
const H = 1024;
/** The rope in the picture, and the line the feet stand on. */
const RING = { x: 768, y: 702, rx: 588, ry: 123 };
const FLOOR = RING.y + 14;
/** World units per pixel of a fighter's picture. All of them share one scale, so the small stay small. */
const PX = 306 / 694;
/** How fast a jump comes down again. */
const FALL = 2300;
const TALL = 306;
/** The empty corner, when nobody stands there yet. */
const APART = 206;
/** Air between the two noses: waiting, stepping apart to throw salt, and at the line before they charge. */
const [NOSE, STEP_BACK, LINE] = [16, 56, 104];
/** Where the loser comes down: on the floor in front of the ring, so they stay in the picture. A low, wide picture has no floor in front, so there it's just over the rope, and they fly lower. */
const OUT = { x: 452, z: 214, up: 900 };
const OUT_LOW = { x: 452, z: 118, up: 480 };
/** Whoever lands there is nearer to us, and drawn that much bigger. */
const NEARER = 0.22;
/** A tall screen sees this much night above the picture. */
const OVER = 260;
/** A wide, low one sees this much of it left and right, so the heads stay below the names. */
const BESIDE = 420;
const WIDE = W + 2 * BESIDE;
const STEP = 1 / 120;
const TAU = Math.PI * 2;

const TEAL = "#19e6f5";
const BONE = "#efe6cf";

export type Side = "a" | "b";
/**
 * rest: they crouch and breathe. enter: they leap in. ready: stamp, salt, down to the line. live: at it. hold: the bell
 * has rung and the verdict is on its way. over: one of them flies out. even: both step back and bow.
 */
export type Phase = "rest" | "enter" | "ready" | "live" | "hold" | "over" | "even";
export type Beat = "stamp" | "salt" | "clash" | "shove" | "throw" | "land" | "jump" | "crowd";

export interface Options {
  ring: HTMLImageElement;
  a: Look;
  b: Look | null;
  /** 1 for a bout of half a minute, near 0 for one that lasts an hour: how often they heave, and how hard. */
  pace?: number;
  /** Coins fall for the winner. Only where there was a pot. */
  coins?: boolean;
  /** The person asked for less movement: they stand where the score puts them, and nothing else moves. */
  still?: boolean;
  on?: (what: Beat, power: number) => void;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const damp = (a: number, b: number, rate: number, dt: number) => b + (a - b) * Math.exp(-rate * dt);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const median = (xs: number[]) => (xs.length ? xs.slice().sort((x, y) => x - y)[xs.length >> 1] : 0);

interface Man {
  side: Side;
  /** 1 faces right. */
  dir: 1 | -1;
  x: number;
  /** Towards the viewer. */
  z: number;
  vx: number;
  /** Height above the clay, and its speed. */
  hop: number;
  up: number;
  /** Forward is positive. It turns around `pivot`, a point on the ground beside the middle of the feet. */
  lean: number;
  vl: number;
  pivot: number;
  /** 1 is as drawn; below, squashed and wider. */
  sq: number;
  vs: number;
  spin: number;
  walk: number;
  pose: Pose;
  shove: number;
  charge: boolean;
  /** Seconds since a leap into the ring began; null when standing in it. */
  leap: number | null;
  stamps: number;
  lift: number;
  salted: boolean;
  glow: number;
  /** Seconds into the end when the loser hit the ground. */
  landed: number;
  won: boolean;
  jumped: number;
  /** 0 upright, 1 down in a bow: the feet stay where they are. */
  bow: number;
}
interface Bit {
  k: "dust" | "drop" | "salt" | "coin" | "cushion";
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  long: number;
  back?: boolean;
  a?: number;
  va?: number;
  c?: string;
  floor?: number;
}

export interface Bout {
  cast(a: Look, b: Look | null): void;
  /** `at` starts the phase that many seconds in. `cut` shows how it is without how it came to be. */
  to(phase: Exclude<Phase, "over">, o?: { at?: number; cut?: boolean }): void;
  end(winner: Side, cut?: boolean): void;
  score(lead: number, near?: number): void;
  /** Which salt each of them throws. */
  salts(a: GoalLevel, b: GoalLevel): void;
  cheer(side: Side, combo?: number): void;
  /** How much of the picture's top the names take, in CSS pixels: heads stay below it. */
  under(px: number): void;
  see(): Seen;
  stop(): void;
}
/** What stands where, in CSS pixels of the canvas. For the words over the ring, and for the tests. */
export interface Seen {
  phase: Phase;
  lead: number;
  edge: number;
  a: { x: number; pose: Pose; head: DOMRect } | null;
  b: { x: number; pose: Pose; head: DOMRect } | null;
  /** The box around everybody, however they turn, and the ground under the feet. */
  top: number;
  left: number;
  right: number;
  /** How high the highest of them is off the ground, in world units. */
  hop: number;
  floor: number;
  /** The lowest foot. */
  low: number;
  /** Where the hands of the two are: 0 when they just meet. In world units. */
  gap: number;
  /** How far the pair still is from where the score puts it, in world units. */
  slip: number;
  bits: number;
  /** The middle frame of the last two seconds, and how long drawing it took, in ms. */
  frame: number;
  work: number;
}

export function createBout(canvas: HTMLCanvasElement, o: Options): Bout {
  const g = canvas.getContext("2d", { alpha: false })!;
  const still = !!o.still;
  const pace = o.pace ?? 1;
  const say = (k: Beat, power = 1) => o.on?.(k, power);

  let [dpr, vw, vh] = [1, 0, 0];
  let [time, acc, freeze, slow, trauma] = [0, 0, 0, 0, 0];
  let phase: Phase = "rest";
  let since = 0;
  let winner: Side | null = null;
  let [lead, near, stir] = [0, 0, 0];
  let [heave, edge, slid] = [0.4, 0, 0];
  let nextStamp = rand(8, 20);
  let snap = true;
  let names = 0;
  let out = OUT;
  /** How hard the one in the air was thrown. */
  let thrown = OUT.up;
  let leapt = false;
  const pair = { x: RING.x, v: 0 };
  const cam = { x: RING.x, y: 560, w: 900, h: 560, cx: RING.x, cy: 560 };
  const spirit = { a: 0, b: 0 };
  const salts: Record<Side, GoalLevel> = { a: 0, b: 0 };
  let bits: Bit[] = [];
  let flashes: { x: number; y: number; t: number }[] = [];
  let waves: { x: number; y: number; t: number }[] = [];
  let stars: { x: number; y: number; t: number; r: number }[] = [];
  let later: { at: number; f: () => void }[] = [];

  /** Where a corner stands: its own width decides, so the small and the wide are both nose to nose and never cut off. */
  const spot = (side: Side, air: number) => {
    const c = (side === "a" ? o.a : (o.b ?? o.a)).ready;
    return RING.x - (side === "a" ? 1 : -1) * (o.b || side === "a" ? c.reach * PX + air : APART);
  };
  const man = (side: Side): Man => ({
    side, dir: side === "a" ? 1 : -1, x: spot(side, NOSE), z: 0, vx: 0, hop: 0, up: 0, lean: 0, vl: 0, pivot: 0, sq: 1, vs: 0,
    spin: 0, walk: 0, pose: "ready", shove: 0, charge: false, leap: null, stamps: 0, lift: 0, salted: false, glow: 0, landed: 0, won: false, jumped: 0, bow: 0,
  });
  let A = man("a");
  let B = man("b");
  const lookOf = (m: Man) => (m === A ? o.a : (o.b ?? o.a));
  const there = () => (o.b ? [A, B] : [A]);
  const cutOf = (m: Man): Cut => lookOf(m)[m.pose] ?? lookOf(m).ready;
  /** What of a picture stands on the fighter's place: the feet, or in the air, where nothing stands, its middle. */
  const footOf = (m: Man) => (m.pose === "lost" ? cutOf(m).w / 2 : cutOf(m).foot);
  const pushing = (m: Man): Cut => lookOf(m).push ?? lookOf(m).ready;
  /** From the point where the hands of the two meet to the middle of a fighter's feet. */
  const grip = (m: Man) => pushing(m).reach * PX - 5;
  /** Some reach higher than others: the tall one bends down a little and the short one up, so palm meets palm. */
  const tilt = (m: Man) => {
    const [mine, other] = [pushing(m), pushing(m === A ? B : A)];
    return o.b ? clamp(((mine.hand - other.hand) * PX) / (2 * mine.reach * PX), -0.06, 0.06) : 0;
  };
  /** How far the pair can go: at a lead of 1 the back foot of whoever is losing stands on the rope. */
  const room = () => {
    const m = lead > 0 ? B : A;
    return RING.rx - grip(m) - pushing(m).back * PX - 4;
  };
  const want = () => RING.x + clamp(lead, -1, 1) * room();

  function size() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    vw = canvas.clientWidth;
    vh = canvas.clientHeight;
    if (phase !== "over") out = vw > vh * 1.7 ? OUT_LOW : OUT;
    canvas.width = Math.max(1, Math.round(vw * dpr));
    canvas.height = Math.max(1, Math.round(vh * dpr));
    if (vw && vh) (look(0), draw());
  }

  /* ---- what flies about ---- */
  const shake = (v: number) => (trauma = still ? 0 : Math.min(1, trauma + v));
  const add = (n: number, make: (i: number) => Bit) => {
    if (!still) for (let i = 0; i < n; i++) bits.push(make(i));
  };
  const puff = (x: number, dir: number, n = 6, power = 1, z = 0) =>
    add(Math.round(n * 1.7), () => ({ k: "dust", x: x + rand(-34, 34), y: FLOOR + z + rand(-12, 6), vx: dir * rand(40, 300) * power + rand(-60, 60), vy: -rand(30, 190) * power, r: rand(4, 14) * (0.7 + power * 0.4), life: 0, long: rand(0.4, 0.8), back: Math.random() < 0.4 }));
  const sweat = (x: number, y: number, n = 5) => add(n, () => ({ k: "drop", x, y, vx: rand(-380, 380), vy: -rand(180, 520), r: rand(3, 6), life: 0, long: rand(0.4, 0.8) }));
  const salt = (m: Man) => add(handful(salts[m.side], 46), (i) => ({ k: "salt", c: saltOf(salts[m.side], i), x: m.x + m.dir * 60, y: RING.y - 200, vx: m.dir * rand(60, 420), vy: -rand(240, 620), r: rand(2.5, 6), life: 0, long: rand(0.8, 1.3), floor: FLOOR + rand(-20, 50) }));
  const cushions = (n: number) =>
    add(n, () => {
      const left = Math.random() < 0.5;
      return { k: "cushion", x: left ? rand(-60, 260) : rand(W - 260, W + 60), y: rand(420, 560), vx: (left ? 1 : -1) * rand(180, 640), vy: -rand(420, 900), r: rand(24, 42), life: -rand(0, 1.1), long: 4.5, a: rand(0, TAU), va: rand(-5, 5), c: Math.random() < 0.5 ? "#18b8c8" : "#f2b632", floor: RING.y + rand(-70, 125) };
    });
  const coins = (x: number, n: number) => add(n, () => ({ k: "coin", x: x + rand(-150, 150), y: rand(-40, 120), vx: rand(-60, 60), vy: rand(0, 160), r: rand(12, 18), life: -rand(0, 0.7), long: 3, a: rand(0, TAU), va: rand(5, 13), floor: RING.y + rand(-30, 70) }));
  const wave = (x: number, y: number) => {
    if (!still) waves.push({ x, y, t: 0 }), stars.push({ x, y, t: 0, r: 118 });
  };
  const thud = (m: Man, power: number) => {
    m.vs -= 5.5 * power;
    shake(0.16 * power);
    puff(m.x, -m.dir, Math.round(6 * power), power * 0.8);
    puff(m.x, m.dir, Math.round(3 * power), power * 0.8);
    say("stamp", power);
  };

  /* ---- where the story is ---- */
  function clear() {
    bits = [];
    waves = [];
    stars = [];
    flashes = [];
    later = [];
    freeze = slow = trauma = 0;
  }
  /** Both in each other's grip at the present score, as if they had been at it for a while. */
  function gripped() {
    pair.x = want();
    pair.v = 0;
    for (const m of there()) {
      Object.assign(m, man(m.side));
      m.pose = "push";
      m.x = pair.x - m.dir * grip(m);
      m.lean = tilt(m);
    }
  }
  function to(next: Exclude<Phase, "over">, { at = 0, cut = false } = {}) {
    if (next === phase && !cut) return;
    const was = phase;
    phase = next;
    since = at;
    winner = null;
    if (cut || still) (clear(), (snap = true));
    if (next === "rest" || next === "enter" || next === "ready") {
      if (cut || still || was === "over" || was === "live" || was === "hold") (A = man("a")), (B = man("b"));
      if (next === "enter" && !still) {
        A.leap = -0.1;
        B.leap = -0.52;
      }
      for (const m of there()) (m.stamps = at > 1.6 ? 2 : 0), (m.salted = at > 2.4);
    }
    if (next === "live" || next === "hold") {
      if (cut || still || was === "live" || was === "rest" || was === "over") {
        if (was !== "live") gripped();
      } else {
        for (const m of there()) (m.charge = true), (m.vx = 0), (m.lift = 0), (m.hop = 0), (m.leap = null), (m.vs = -4.5);
      }
    }
    if (next === "even") {
      for (const m of there()) (m.charge = false), (m.pose = "ready"), (m.vl = 0), (m.leap = null);
      if (cut || still) for (const m of there()) Object.assign(m, man(m.side));
    }
  }
  function end(side: Side, cut = false) {
    const already = phase === "over" && winner === side;
    if (already) return;
    const d = side === "a" ? 1 : -1;
    winner = side;
    phase = "over";
    since = 0;
    near = 0;
    if (cut || still) {
      clear();
      snap = true;
      A = man("a");
      B = man("b");
      since = 9;
    } else if (A.charge || B.charge || A.pose !== "push") gripped();
    const [won, lost] = side === "a" ? [A, B] : [B, A];
    won.won = true;
    leapt = false;
    if (cut || still) {
      won.x = RING.x - d * 60;
      won.pose = "win";
      won.jumped = since;
      if (still && lookOf(won).win?.air) won.hop = 40;
      lost.x = RING.x + d * out.x;
      lost.z = out.z;
      lost.landed = 1;
      lost.pose = "sit";
      return;
    }
    lost.pose = lookOf(lost).lost ? "lost" : "ready";
    lost.x = pair.x + d * 150;
    lost.lean = lost.vl = 0;
    lost.up = thrown = lift(lost);
    lost.vx = (RING.x + d * out.x - lost.x) / AIR;
    won.pose = "push";
    won.vl = 0;
    won.lean = 0.22;
    won.x += d * 46;
    freeze = 0.1;
    slow = 0.62;
    shake(0.9);
    wave(pair.x + d * 40, RING.y - 150);
    puff(won.x, -d, 14, 1.5);
    sweat(lost.x, RING.y - 220, 16);
    say("throw");
    later.push({ at: 1.2, f: () => (cushions(26), say("crowd")) });
    if (o.coins) later.push({ at: 2.3, f: () => coins(RING.x + d * 60, 26) });
  }
  /** Seconds in the air for whoever is thrown out. */
  const AIR = 1.15;
  /** How far round somebody has turned in the air, and how near to us they are, at a part of the flight. */
  const turned = (k: number) => TAU * k * k * (3 - 2 * k);
  const neared = (k: number) => out.z * k * k;
  /** The box around somebody's whole body, turned as it is, in world units. The corners of a picture are empty, so a little less than all of it. */
  function body(m: Man, { z, spin, hop }: Pick<Man, "z" | "spin" | "hop"> = m) {
    const c = cutOf(m);
    const big = (1 + (z / out.z) * NEARER) * PX * 0.94;
    const [sin, cos] = [Math.sin(spin), Math.cos(spin)];
    // From the point they turn around to the middle of the picture.
    const [dx, dy] = [m.dir * (c.w / 2 - footOf(m)), -0.05 * c.h];
    const [x, y] = [m.x + (dx * cos - dy * sin) * big, FLOOR + z - hop - 0.45 * c.h * big + (dx * sin + dy * cos) * big];
    const [w, h] = [((Math.abs(cos) * c.w + Math.abs(sin) * c.h) / 2) * big, ((Math.abs(sin) * c.w + Math.abs(cos) * c.h) / 2) * big];
    return { left: x - w, right: x + w, top: y - h, bottom: y + h };
  }
  /** How hard to throw: as high as goes, with feet and head inside the tallest picture this screen can show. */
  function lift(m: Man) {
    const most = Math.min(W / (vw / vh), H + OVER) * 0.97;
    let up = out.up;
    for (; up > 60; up -= 30) {
      let fits = true;
      for (let k = 0.05; k <= 1 && fits; k += 0.05) {
        const z = neared(k);
        const b = body(m, { z, spin: -m.dir * turned(k), hop: up * AIR * k * (1 - k) });
        fits = FLOOR + Math.max(46, z + 34) - b.top <= most;
      }
      if (fits) break;
    }
    return up;
  }

  /** The winner has the picture to themselves, after the loser was seen sitting down. */
  const alone = () => phase === "over" && out === OUT && since >= 2.3 && since < 5.8;
  /** How fast to jump for joy: as wanted, but no higher than the picture goes while the loser has to stay in it too. */
  function joy(m: Man, v: number) {
    const room = Math.min(W / (vw / vh), H + OVER) * 0.97 * (1 - names / vh) - cutOf(m).h * PX - 16 - (out.z + 34);
    return alone() ? v : Math.min(v, Math.sqrt(2 * FALL * Math.max(8, room)));
  }
  /** How far a shaking picture moves at its edge. */
  const rattle = () => 32 * trauma * trauma;

  function step(dt: number) {
    since += dt;
    for (const x of later) if (since >= x.at) x.f();
    later = later.filter((x) => since < x.at);
    const men = there();
    stir = damp(stir, 0, 0.5, dt);
    const heat = Math.max(pace, stir, near);

    if (phase === "live" && !A.charge && !B.charge && o.b) {
      const w = want();
      pair.v += ((w - pair.x) * 30 - pair.v * 7.5) * dt;
      pair.x += pair.v * dt;
      // Whoever is pushed back leaves a trail.
      slid += Math.abs(pair.v) * dt;
      if (slid > 62) {
        slid = 0;
        const back = pair.v > 0 ? B : A;
        if (Math.abs(pair.v) > 70) puff(back.x - back.dir * pushing(back).back * PX, -back.dir, 2, 0.6);
      }
      heave -= dt * (1 + near * 0.9);
      if (heave <= 0) {
        // One bigger push now and then: whoever is gaining throws it, and it lands on the other.
        heave = rand(0.34, 0.95) / clamp(heat, 0.26, 1);
        const gain = clamp((w - pair.x) / 90 + lead * 0.5, -1, 1);
        const by = Math.random() < 0.5 + gain * 0.45 ? A : B;
        const on = by === A ? B : A;
        const power = rand(0.5, 1) * (1 + near * 0.4) * (0.6 + 0.4 * heat);
        by.shove = 1;
        by.vl += 1.6 * power;
        on.vl -= 2.6 * power;
        on.vs -= 2.4 * power;
        pair.v += by.dir * 190 * power;
        puff(on.x - on.dir * pushing(on).back * PX, by.dir, 4, power);
        shake(0.07 * power * heat);
        say("shove", power * clamp(heat, 0.2, 1));
        if (Math.random() < 0.6 * heat) sweat(on.x + on.dir * 10, RING.y - 230, 4);
      }
    }
    if (phase === "hold") {
      pair.x = damp(pair.x, want(), 3, dt);
    }
    if (phase === "rest" && !still) {
      nextStamp -= dt;
      if (nextStamp <= 0) {
        nextStamp = rand(20, 40);
        const m = men[Math.floor(Math.random() * men.length)];
        if (!m.lift && m.leap === null) (m.lift = 0.001), m.stamps++;
      }
    }
    for (const m of men) move(m, dt, men);

    edge = damp(edge, phase === "live" || phase === "hold" ? clamp((Math.abs(lead) - 0.55) / 0.35, 0, 1) : 0, 4, dt);
    for (const p of bits) {
      p.life += dt;
      if (p.life < 0) continue;
      p.vy += (p.k === "dust" ? 120 : p.k === "cushion" ? 980 : 1500) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.k === "dust") (p.vx *= Math.exp(-3 * dt)), (p.vy *= Math.exp(-2.4 * dt));
      if (p.a !== undefined) p.a += p.va! * dt;
      if (p.floor && p.y > p.floor && p.vy > 0) {
        p.y = p.floor;
        if (p.k === "salt") (p.vy = 0), (p.vx = 0);
        p.vy *= -0.28;
        p.vx *= 0.5;
        if (p.va) p.va *= 0.3;
        if (Math.abs(p.vy) < 60) (p.vy = 0), (p.va = 0), (p.vx = 0);
      }
    }
    bits = bits.filter((p) => p.life < p.long);
    waves = waves.filter((w) => (w.t += dt) < 0.38);
    stars = stars.filter((s) => (s.t += dt) < 0.2);
    if (!still && (phase === "over" ? since > 0.2 && since < 5 && Math.random() < 0.16 : phase === "live" && Math.random() < 0.012 * heat + near * 0.03)) flashes.push({ x: rand(20, W - 20), y: rand(395, 505), t: 0 });
    flashes = flashes.filter((f) => (f.t += dt) < 0.16);
    trauma = Math.max(0, trauma - dt * 1.5);
  }

  function move(m: Man, dt: number, men: Man[]) {
    if (m.leap !== null) {
      // In from the side in one jump, down on both feet.
      m.leap += dt;
      const k = clamp(m.leap / 0.58, 0, 1);
      m.x = mix(RING.x - m.dir * 1010, spot(m.side, NOSE), k);
      m.hop = 4 * (out === OUT ? 210 : 110) * k * (1 - k);
      m.lean = mix(0.34, 0, k);
      if (k === 1) {
        m.leap = null;
        m.hop = m.lean = 0;
        thud(m, 1.7);
      }
    } else if (phase === "rest" || phase === "enter" || phase === "ready") {
      m.pose = "ready";
      if (phase === "ready") {
        // Each stamps twice, throws salt, then goes down to the line.
        for (const [i, t] of [0.3, 1.15].entries()) if (m.stamps === i && since > t + (m === B ? 0.42 : 0)) (m.stamps++, (m.lift = 0.001));
        if (!m.salted && since > (m === A ? 2.25 : 2.5)) (m.salted = true), salt(m), say("salt");
      }
      if (m.lift) {
        m.lift += dt * 2.3;
        const up = Math.sin(Math.min(1, m.lift) * Math.PI);
        const side = m.stamps % 2 ? 1 : -1;
        m.lean = up * 0.24 * side;
        m.pivot = side * (side > 0 ? cutOf(m).front : cutOf(m).back) * PX * 0.8;
        if (m.lift >= 1) (m.lift = 0), (m.lean = 0), (m.pivot = 0), thud(m, phase === "rest" ? 0.8 : 1.2);
      }
      const to = spot(m.side, phase !== "ready" ? NOSE : since > 2.6 ? LINE : STEP_BACK);
      m.vx = clamp((to - m.x) * 5, -340, 340);
      m.x += m.vx * dt;
      m.walk += Math.abs(m.vx) > 25 ? Math.abs(m.vx) * dt * 0.03 : 0;
    } else if (phase === "live" || phase === "hold") {
      const home = (m === A ? -1 : 1) * grip(m) + (m.charge ? RING.x : pair.x);
      if (m.charge) {
        // A breath in, then everything at once.
        if (since > 0.13) (m.pose = "push"), (m.vx += m.dir * 15_000 * dt), (m.x += m.vx * dt), (m.lean = damp(m.lean, 0.1, 20, dt));
        else m.x -= m.dir * 120 * dt;
        if (m.dir > 0 ? m.x >= home : m.x <= home) {
          m.x = home;
          m.charge = false;
          m.vx = 0;
          m.vl -= 3;
          m.vs -= 5;
          if (!A.charge && !B.charge) {
            pair.x = RING.x;
            pair.v = 0;
            freeze = 0.09;
            shake(0.75);
            wave(RING.x, RING.y - 150);
            puff(RING.x, 1, 12, 1.5);
            puff(RING.x, -1, 12, 1.5);
            sweat(RING.x, RING.y - 200, 16);
            say("clash");
          }
        }
      } else {
        m.pose = "push";
        if (still) m.x = home;
        else {
          m.vx = (home + m.dir * m.shove * 9 - m.x) * 22;
          m.x += m.vx * dt;
          // Whoever is losing stands more upright, whoever is winning leans in; near the rope the loser teeters.
          const ahead = lead * m.dir;
          const strain = Math.sin(time * 9 + (m === A ? 0 : 2)) * 0.012 * (1 + near + (phase === "hold" ? 1 : 0));
          const teeter = ahead < 0 ? Math.sin(time * 5.2) * 0.035 * edge : 0;
          m.vl += ((tilt(m) + ahead * 0.06 + strain - teeter - m.lean) * 190 - m.vl * 13) * dt;
          m.lean += m.vl * dt;
          m.walk += Math.abs(pair.v) > 40 ? Math.abs(pair.v) * dt * 0.02 : 0;
        }
      }
      m.shove = damp(m.shove, 0, 6, dt);
    } else if (phase === "even") {
      const to = spot(m.side, STEP_BACK);
      m.vx = clamp((to - m.x) * 4, -260, 260);
      m.x += m.vx * dt;
      m.walk += Math.abs(m.vx) > 25 ? Math.abs(m.vx) * dt * 0.03 : 0;
      const bow = clamp((since - 1) * 3, 0, 1) * clamp((2.4 - since) * 3, 0, 1);
      m.lean = damp(m.lean, 0, 10, dt);
      m.pivot = 0;
      m.bow = damp(m.bow, bow, 9, dt);
    } else if (phase === "over") {
      const d = winner === "a" ? 1 : -1;
      if (m.won) {
        m.lean = damp(m.lean, 0, 7, dt);
        if (since > 1.75) {
          m.pose = "win";
          m.x = damp(m.x, RING.x - d * 60, 3.2, dt);
          const c = lookOf(m).win;
          // Two or three jumps for joy. Whoever is drawn in mid-air never comes to rest on a toe: they keep hopping.
          // One of the jumps is the big one: the first that has the room.
          if (!still && (c?.air || since < 6) && m.hop === 0 && since - m.jumped > (m.jumped ? (c?.air ? 0.02 : 0.7) : 0)) {
            m.up = joy(m, out === OUT && !leapt ? 760 : !m.jumped ? 460 : c?.air ? 420 : 340);
            leapt ||= m.up > 700;
            m.jumped || say("jump");
            m.jumped = since;
          }
        }
        if (!still && (m.up || m.hop)) {
          const fall = m.up;
          m.hop += m.up * dt;
          m.up -= FALL * dt;
          if (m.hop <= 0) (m.hop = 0), (m.up = 0), fall < -300 && since < 6 && thud(m, fall < -440 ? 1.5 : 0.5);
        }
      } else if (!m.landed) {
        // Head over heels, over the rope and down on the clay.
        const k = clamp(since / AIR, 0, 1);
        m.x += m.vx * dt;
        m.hop += m.up * dt;
        m.up -= ((2 * thrown) / AIR) * dt;
        m.z = neared(k);
        m.spin = d * turned(k);
        if (k === 1) {
          m.landed = since;
          m.hop = 0;
          m.up = 260;
          m.vs = -7;
          shake(0.65);
          puff(m.x, 1, 12, 1.4, m.z);
          puff(m.x, -1, 12, 1.4, m.z);
          say("land");
        }
      }
      if (m.landed) {
        // Sitting there, taking it well. Whoever isn't drawn sitting lies on their side.
        m.pose = "sit";
        m.spin = lookOf(m).sit ? 0 : d * 1.45;
        if (m.up || m.hop) {
          m.x += d * 60 * dt;
          m.hop += m.up * dt;
          m.up -= 2000 * dt;
          if (m.hop <= 0) (m.hop = 0), (m.up = 0), (m.vs = -3), puff(m.x, d, 5, 0.8, m.z);
        }
      }
    }
    // The body keeps its volume: squash down, bulge out.
    m.vs += ((1 - m.sq) * 260 - m.vs * 14) * dt;
    m.sq = clamp(m.sq + m.vs * dt, 0.72, 1.2);
    m.glow = damp(m.glow, men.length > 1 ? spirit[m.side] : 0, 5, dt);
    spirit[m.side] = damp(spirit[m.side], 0, 3, dt);
  }

  function look(dt: number) {
    const wide = vw / vh;
    let [x, w] = [RING.x, 1240];
    if (phase === "rest") w = 830;
    if (phase === "enter") w = mix(1300, 1160, clamp(since / 1.4, 0, 1));
    if (phase === "ready") w = mix(1160, 1070, clamp((since - 2.4) / 1.4, 0, 1));
    if (phase === "live" || phase === "hold") (x = mix(RING.x, pair.x, 0.62)), (w = 990 - near * 100 - edge * 40);
    if (phase === "even") w = 1000;
    if (phase === "over") {
      const d = winner === "a" ? 1 : -1;
      // On whoever flies until they sit, then on the winner.
      if (since < 2.3) (w = 1180), (x = mix(RING.x, winner === "a" ? B.x : A.x, 0.8));
      // The winner alone and large, and then both of them whole.
      else if (since < 5.8 && out === OUT) (w = 700), (x = RING.x - d * 60);
      else (w = 980), (x = RING.x + d * 172);
    }
    // Whoever stands there fits between the names and the picture's lower edge, feet and all.
    const fits = (at: Pose) => Math.max(...there().map((m) => (phase === "over" && !m.won ? 0 : (lookOf(m)[at] ?? lookOf(m).ready).h)));
    const tall = fits(phase === "over" && since >= 1.75 ? "win" : phase === "live" || phase === "hold" || phase === "over" ? "push" : "ready") * PX + 16;
    const low = phase === "over" && !alone() ? out.z + 34 : 46;
    // On a phone with its browser's bars the names, the clock and the bar take 60% of the ring.
    const share = clamp(1 - names / vh, 0.36, 1);
    // A tall screen sees the fighters bigger, a wide one more of the hall; never past the picture's edge.
    w = clamp(Math.max(w * clamp(wide / 1.05, 0.78, 1.2), ((tall + low) / share) * wide), 420, Math.min(WIDE, (H + OVER) * wide));
    const h = (snap ? w : cam.w) / wide;
    const [up, down] = [FLOOR - tall + h * (share - 0.5), FLOOR + low - h / 2];
    const y = up > down ? clamp(RING.y - TALL * 0.5 + h * (phase === "rest" ? -0.12 : 0.03), down, up) : (up + down) / 2;
    // Whoever flies is seen whole, from the first moment to the last: the camera opens up as they do.
    const flier = phase === "over" && since < AIR + 0.02 ? there().find((m) => !m.won && !m.landed) : undefined;
    const seat = flier && { ...body(flier), low: FLOOR + Math.max(46, flier.z + 34) };
    const over = 14 + rattle();
    const need = seat ? Math.min(WIDE, (H + OVER) * wide, (seat.low - seat.top + over) * wide) : 0;
    w = Math.max(w, need);
    if (snap) (cam.w = w), (cam.x = x), (cam.y = y), (snap = false);
    const rate = phase === "over" && since < 0.3 ? 9 : 3.2;
    cam.w = damp(cam.w, w, rate, dt);
    cam.x = damp(cam.x, x, rate, dt);
    cam.y = damp(cam.y, y, rate, dt);
    cam.w = Math.max(cam.w, need);
    cam.h = cam.w / wide;
    if (seat) {
      cam.y = clamp(cam.y, seat.low - cam.h / 2, Math.max(seat.low - cam.h / 2, seat.top - over + cam.h / 2));
      cam.x = clamp(cam.x, seat.right + 8 - cam.w / 2, Math.max(seat.right + 8 - cam.w / 2, seat.left - 8 + cam.w / 2));
    }
    // And whoever jumps for joy takes the picture up with them, so they never jump into the words above.
    const top = Math.min(...there().map((m) => (m.pose === "win" ? body(m).top : Infinity)));
    if (phase === "over" && !still) cam.y = Math.min(cam.y, top - rattle() - 3 + (0.5 - names / vh) * cam.h);
    cam.cx = cam.w < W ? clamp(cam.x, cam.w / 2, W - cam.w / 2) : W / 2;
    cam.cy = clamp(cam.y, cam.h / 2 - OVER, H - cam.h / 2);
  }

  /* ---- drawing ---- */
  /** Teal is the first corner, bone the other: a ring on the clay. Where nobody stands yet it is dashed. */
  function mark(x: number, colour: string, glow = 0, open = false) {
    g.save();
    g.translate(x, FLOOR + 2);
    g.beginPath();
    g.ellipse(0, 0, 118 + glow * 26, (118 + glow * 26) * 0.2, 0, 0, TAU);
    g.globalAlpha = 0.16 + glow * 0.4;
    g.fillStyle = colour;
    g.fill();
    g.globalAlpha = 0.9;
    g.strokeStyle = colour;
    g.lineWidth = 8;
    if (open) (g.setLineDash([30, 22]), (g.lineCap = "round"));
    g.stroke();
    g.restore();
  }
  function shadow(m: Man) {
    const c = cutOf(m);
    // In the air above the edge of the platform there is no ground to throw a shadow on.
    if (m.z && !m.landed) return;
    const k = clamp(1 - m.hop / 520, 0.35, 1) * (1 + (m.z / out.z) * NEARER);
    const long = m.spin ? c.h / 2 : (c.back + c.front) / 2 + 60;
    g.fillStyle = "rgba(20,10,4,0.42)";
    g.beginPath();
    g.ellipse(m.x, FLOOR + m.z + 2, long * PX * k, 17 * k, 0, 0, TAU);
    g.fill();
  }
  const auras = new WeakMap<Cut, Partial<Record<Side, HTMLCanvasElement>>>();
  /** The same outline, blurred, in the side's colour. Drawn once per picture, because blurring every frame is slow. */
  function aura(c: Cut, side: Side) {
    const have = auras.get(c) ?? {};
    let made = have[side];
    if (!made) {
      const k = 0.25;
      made = document.createElement("canvas");
      made.width = c.w * k + 48;
      made.height = c.h * k + 48;
      const x = made.getContext("2d")!;
      x.shadowColor = side === "a" ? TEAL : "#f2b632";
      x.shadowBlur = 16;
      x.shadowOffsetX = 4_000;
      for (let i = 0; i < 2; i++) x.drawImage(c.img, 24 - 4_000, 24, c.w * k, c.h * k);
      auras.set(c, { ...have, [side]: made });
    }
    return made;
  }
  const shades = new WeakMap<Cut, HTMLCanvasElement>();
  /** Somebody you can't see yet: the outline of a wrestler with a question mark, where the rival will stand. */
  function stranger() {
    const c = o.a.ready;
    let made = shades.get(c);
    if (!made) {
      made = document.createElement("canvas");
      made.width = c.w + 32;
      made.height = c.h + 32;
      const x = made.getContext("2d")!;
      for (let i = 0; i < 16; i++) x.drawImage(c.img, 16 + 11 * Math.cos((i / 16) * TAU), 16 + 11 * Math.sin((i / 16) * TAU), c.w, c.h);
      x.globalCompositeOperation = "source-in";
      x.fillStyle = "#8d8a7c";
      x.fillRect(0, 0, made.width, made.height);
      const inside = document.createElement("canvas");
      inside.width = c.w;
      inside.height = c.h;
      const y = inside.getContext("2d")!;
      y.drawImage(c.img, 0, 0, c.w, c.h);
      y.globalCompositeOperation = "source-in";
      y.fillStyle = "#07171b";
      y.fillRect(0, 0, c.w, c.h);
      x.globalCompositeOperation = "source-over";
      x.drawImage(inside, 16, 16);
      shades.set(c, made);
    }
    const breath = still ? 0 : Math.sin(time * 2.1 + 1.7) * 0.01;
    g.save();
    g.translate(RING.x + APART, FLOOR);
    g.scale(-(1 - breath) * PX, (1 + breath) * PX);
    g.drawImage(made, -c.foot - 16, -c.h - 16);
    g.scale(-1, 1);
    g.fillStyle = BONE;
    g.font = `700 ${Math.round(c.h * 0.36)}px "Readex Pro", system-ui, sans-serif`;
    g.textAlign = "center";
    g.fillText("?", 0, -c.h * 0.36);
    g.restore();
  }
  function fighter(m: Man) {
    const c = cutOf(m);
    const walk = Math.sin(m.walk * TAU) * (m.pose === "push" ? clamp(Math.abs(pair.v) / 260, 0, 1) : clamp(Math.abs(m.vx) / 260, 0, 1));
    const breath = still || m.hop ? 0 : Math.sin(time * 2.6 + (m === A ? 0 : 1.7)) * (m.pose === "push" ? 0.004 : 0.011);
    const sq = m.sq + breath;
    const big = 1 + (m.z / out.z) * NEARER;
    g.save();
    g.translate(m.x, FLOOR + m.z - m.hop - Math.abs(walk) * 9);
    g.scale(big, big);
    if (m.spin) (g.translate(0, -c.h * PX * 0.45), g.rotate(m.spin), g.translate(0, c.h * PX * 0.45));
    g.translate(m.dir * m.pivot, 0);
    g.rotate(m.dir * m.lean + walk * 0.04);
    g.translate(-m.dir * m.pivot, 0);
    if (m.bow > 0.01) g.transform(1, 0, -m.dir * 0.2 * m.bow, 1 - 0.1 * m.bow, 0, 0);
    g.scale(m.dir * (2 - sq) * PX, sq * PX);
    if (m.glow > 0.03) {
      g.globalAlpha = Math.min(1, m.glow * 1.3);
      const a = aura(c, m.side);
      g.drawImage(a, -footOf(m) - 24 / 0.25, -c.h - 24 / 0.25, a.width / 0.25, a.height / 0.25);
      g.globalAlpha = 1;
    }
    g.drawImage(c.img, -footOf(m), -c.h);
    g.restore();
  }
  /** Dust is one cloud with one outline: all the dark discs first, then all the light ones. */
  function dust(list: Bit[]) {
    if (!list.length) return;
    const at = list.map((p) => ({ p, r: p.r * Math.sin(Math.min(1, 0.22 + (p.life / p.long) * 0.78) * Math.PI) * 1.5 })).filter((x) => x.r > 0.5);
    for (const [colour, more, dx] of [["#3d210c", 3.4, 0], ["#d9a565", 0, 0], ["#f3cf96", -5, -0.16]] as const) {
      g.fillStyle = colour;
      g.beginPath();
      for (const { p, r } of at) {
        const q = r + (more < 0 ? -r * 0.42 : more);
        const [x, y] = [p.x + r * dx, p.y + r * dx * 1.4];
        g.moveTo(x + q, y);
        g.arc(x, y, q, 0, TAU);
      }
      g.fill();
    }
  }
  function bit(p: Bit) {
    const k = p.life / p.long;
    if (k < 0) return;
    g.save();
    g.translate(p.x, p.y);
    if (p.k === "drop") {
      g.globalAlpha = 1 - k;
      g.fillStyle = "#bdf6ff";
      g.beginPath();
      g.arc(0, 0, p.r, 0, TAU);
      g.fill();
    } else if (p.k === "salt") {
      g.globalAlpha = 1 - k * k;
      g.fillStyle = p.c!;
      g.fillRect(-p.r / 2, -p.r / 2, p.r, p.r);
    } else if (p.k === "coin") {
      g.globalAlpha = clamp((1 - k) * 4, 0, 1);
      g.scale(Math.max(0.12, Math.abs(Math.cos(p.a!))), 1);
      g.fillStyle = "#f7c53c";
      g.strokeStyle = "#1a1206";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, p.r, 0, TAU);
      g.fill();
      g.stroke();
      g.strokeStyle = "#fff0b8";
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(0, 0, p.r * 0.55, 0, TAU);
      g.stroke();
    } else {
      // A cushion falls flat, and shrinks away at the end instead of turning into glass.
      const r = p.r * clamp((1 - k) * 6, 0, 1);
      g.scale(1, p.vy ? 0.86 : 0.42);
      g.rotate(p.a!);
      g.fillStyle = p.c!;
      g.strokeStyle = "#0a0f12";
      g.lineWidth = 6;
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(-r, -r);
      g.quadraticCurveTo(0, -r * 0.78, r, -r);
      g.quadraticCurveTo(r * 0.78, 0, r, r);
      g.quadraticCurveTo(0, r * 0.78, -r, r);
      g.quadraticCurveTo(-r * 0.78, 0, -r, -r);
      g.closePath();
      g.stroke();
      g.fill();
      g.fillStyle = "rgba(0,0,0,0.35)";
      g.beginPath();
      g.arc(0, 0, r * 0.12, 0, TAU);
      g.fill();
    }
    g.restore();
  }
  /** A burst with points, where two bodies meet. */
  function star(s: { x: number; y: number; t: number; r: number }) {
    const k = s.t / 0.2;
    const r = s.r * (0.55 + 0.45 * Math.sin(Math.min(1, k * 1.6) * (Math.PI / 2))) * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
    for (const [c, m] of [["#04181d", 1.14], ["#ffd75a", 1], ["#fff", 0.62]] as const) {
      g.fillStyle = c;
      g.beginPath();
      for (let i = 0; i < 20; i++) {
        const q = (i % 2 ? 0.52 : i % 4 ? 0.82 : 1) * r * m;
        const a = (i / 20) * TAU + 0.2;
        g[i ? "lineTo" : "moveTo"](s.x + Math.cos(a) * q, s.y + Math.sin(a) * q);
      }
      g.closePath();
      g.fill();
    }
  }

  function draw() {
    const k = canvas.width / cam.w;
    const t2 = trauma * trauma;
    const [jx, jy, jr] = [Math.sin(time * 71) * 20 * t2, Math.sin(time * 93 + 1) * 16 * t2, Math.sin(time * 57 + 2) * 0.012 * t2];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = "#000507";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k, 0, 0, k, canvas.width / 2, canvas.height / 2);
    g.rotate(jr);
    g.scale(1 + t2 * 0.03, 1 + t2 * 0.03);
    g.translate(-cam.cx + jx, -cam.cy + jy);
    g.drawImage(o.ring, 0, 0, W, H);
    // The picture's top edge melts into the night above it.
    if (cam.cy - cam.h / 2 < 200) {
      const top = g.createLinearGradient(0, 0, 0, 190);
      top.addColorStop(0, "#000507");
      top.addColorStop(1, "rgba(0,5,7,0)");
      g.fillStyle = top;
      g.fillRect(-200, -4, W + 400, 194);
    }
    // And so do its sides, where the screen is wider than the picture.
    if (cam.w > W) {
      const soft = Math.min(240, cam.w - W + 40);
      for (const [from, to] of [[0, soft], [W, W - soft]] as const) {
        const side = g.createLinearGradient(from, 0, to, 0);
        side.addColorStop(0, "#000507");
        side.addColorStop(1, "rgba(0,5,7,0)");
        g.fillStyle = side;
        g.fillRect(Math.min(from, to) - 4, -OVER, soft + 8, H + OVER);
      }
    }
    // Flashes from the seats.
    g.fillStyle = "#e9fdff";
    for (const f of flashes) {
      for (const [r, a] of [[5, 1], [20, 0.3]] as const) {
        g.globalAlpha = (1 - f.t / 0.16) * a;
        g.beginPath();
        g.arc(f.x, f.y, r, 0, TAU);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    // Where the rope is close, it glows.
    if (edge > 0.02) {
      const mid = lead > 0 ? 0 : Math.PI;
      const beat = still ? 0.8 : 0.6 + 0.4 * Math.sin(time * 11);
      g.save();
      g.lineCap = "round";
      for (const [w, a, c] of [[64, 0.18, "255,60,30"], [38, 0.34, "255,60,30"], [20, 0.95, "255,72,44"], [7, 1, "255,214,170"]] as const) {
        g.strokeStyle = `rgba(${c},${a * edge * beat})`;
        g.lineWidth = w;
        g.beginPath();
        g.ellipse(RING.x, RING.y, RING.rx, RING.ry, 0, mid - 0.95, mid + 0.95);
        g.stroke();
      }
      g.restore();
    }
    const behind = (p: Bit) => p.back || (p.k === "cushion" && p.floor! < RING.y);
    const shown = bits.filter((p) => p.life >= 0);
    for (const p of shown) if (p.k !== "dust" && behind(p)) bit(p);
    const men = there();
    for (const m of men) shadow(m);
    for (const m of men) if ((m.hop < 8 || cutOf(m).air) && !m.z) mark(m.x, m.side === "a" ? TEAL : BONE, m.glow);
    if (!o.b) mark(RING.x + APART, BONE, 0, true);
    if (!o.b && phase === "rest") stranger();
    dust(shown.filter((p) => p.k === "dust" && p.back));
    // Whoever leads is in front; somebody thrown out lands nearer than both.
    for (const m of [...men].sort((p, q) => p.z - q.z || p.dir * lead - q.dir * lead)) fighter(m);
    dust(shown.filter((p) => p.k === "dust" && !p.back));
    for (const w of waves) {
      const q = 1 - (1 - w.t / 0.38) ** 3;
      g.globalAlpha = (1 - w.t / 0.38) * 0.8;
      g.strokeStyle = "#fff";
      g.lineWidth = 34 * (1 - q) + 1;
      g.beginPath();
      g.ellipse(w.x, w.y, 60 + q * 360, 46 + q * 230, 0, 0, TAU);
      g.stroke();
    }
    g.globalAlpha = 1;
    for (const s of stars) star(s);
    for (const p of shown) if (p.k !== "dust" && !behind(p)) bit(p);
    // The hall goes darker as the bell comes closer.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const [cw, ch] = [canvas.width, canvas.height];
    const v = g.createRadialGradient(cw / 2, ch * 0.56, ch * 0.3, cw / 2, ch * 0.56, Math.max(cw, ch) * 0.72);
    v.addColorStop(0, "rgba(0,5,7,0)");
    v.addColorStop(1, `rgba(0,5,7,${0.5 + near * 0.4})`);
    g.fillStyle = v;
    g.fillRect(0, 0, cw, ch);
  }

  /* ---- time ---- */
  let raf = 0;
  let was = performance.now();
  let dead = false;
  let away = false;
  const frames: number[] = [];
  const works: number[] = [];
  /** Nothing quick is going on: half the frames do, and a phone stays cool. */
  const calm = () => {
    if (bits.length || flashes.length || trauma > 0.02 || freeze > 0 || slow > 0 || near > 0 || waves.length) return false;
    if (phase === "rest") return there().every((m) => m.leap === null);
    if (phase === "live") return pace < 0.9 && stir < 0.25 && !A.charge && Math.abs(pair.v) < 60;
    return phase === "hold" || (phase === "over" && since > 7) || (phase === "even" && since > 3);
  };
  function frame(t: number) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const gone = (t - was) / 1000;
    if (away || (still && gone < 0.25) || (calm() && gone < 0.03)) return;
    was = t;
    // Back from another tab: they stand where the score is now, give or take one shove, and what flew about is gone.
    if (gone > 0.6 && !still) {
      if (phase === "live" || phase === "hold") {
        clear();
        if (A.charge || B.charge) gripped();
        const w = want();
        pair.x = clamp(pair.x, w - 45, w + 45);
        pair.v = 0;
        for (const m of there()) (m.x = pair.x - m.dir * grip(m)), (m.lift = m.hop = 0);
        snap = true;
      }
    }
    const real = Math.min(0.05, gone);
    if (gone < 0.2) frames.push(gone * 1000);
    if (frames.length > 120) frames.shift();
    const t0 = performance.now();
    if (freeze > 0) freeze -= real;
    else {
      // Slow motion for the throw, easing back to full speed.
      const rate = slow > 0 ? mix(1, 0.3, clamp(slow / 0.25, 0, 1)) : 1;
      slow = Math.max(0, slow - real);
      acc += real * rate;
      while (acc >= STEP) (time += STEP), step(STEP), (acc -= STEP);
    }
    look(real);
    draw();
    works.push(performance.now() - t0);
    if (works.length > 120) works.shift();
  }
  const watch = new ResizeObserver(size);
  watch.observe(canvas);
  const inView = new IntersectionObserver((e) => (away = !e[e.length - 1].isIntersecting));
  inView.observe(canvas);
  size();
  raf = requestAnimationFrame(frame);

  /** World to CSS pixels. */
  const onX = (x: number) => ((x - cam.cx) / cam.w + 0.5) * vw;
  const onY = (y: number) => ((y - cam.cy) / cam.h + 0.5) * vh;
  const seen = (m: Man) => {
    const c = cutOf(m);
    const scale = PX * (1 + (m.z / out.z) * NEARER);
    // Heads are in the right half of every drawing, in front of the feet; in the air they go around with the body.
    const [sin, cos] = [Math.sin(m.spin), Math.cos(m.spin)];
    const [dx, dy] = [m.dir * 0.09 * c.w * scale, -(m.sq * 0.82 - 0.45) * c.h * scale];
    const [x, y] = [m.x + dx * cos - dy * sin, FLOOR + m.z - m.hop - 0.45 * c.h * scale + dx * sin + dy * cos];
    const [w, h] = [0.38 * c.w * scale, 0.36 * c.h * scale];
    return { x: onX(m.x), pose: m.pose, head: new DOMRect(onX(x - w / 2), onY(y - h / 2), (w / cam.w) * vw, (h / cam.h) * vh) };
  };

  return {
    cast(a, b) {
      const came = !o.b && !!b;
      const other = o.a.ready.img !== a.ready.img;
      o.a = a;
      o.b = b;
      if (other && phase === "rest" && !still) (A = man("a")), (A.leap = 0), (A.x = RING.x - 1010);
      // Somebody takes the free corner while we look: they leap into it.
      if (came && phase === "rest" && !still) (B = man("b")), (B.leap = 0), (B.x = RING.x + 1010);
    },
    to,
    end,
    salts: (a, b) => void ((salts.a = a), (salts.b = b)),
    score(v, close = 0) {
      stir = Math.min(1, stir + Math.abs(v - lead) * 5 * (1 - pace));
      lead = v;
      near = close;
    },
    cheer(side, combo = 1) {
      spirit[side] = Math.min(1.4, 0.7 + combo * 0.1);
      const m = side === "a" ? A : B;
      if (!still) m.vs += 1.7;
      add(5, () => ({ k: "drop", x: m.x + rand(-90, 90), y: RING.y - rand(120, 330), vx: rand(-60, 60), vy: -rand(200, 460), r: rand(3, 6), life: 0, long: 0.7 }));
    },
    under(px) {
      names = px;
      if (since < 0.1 && phase === "rest") snap = true;
    },
    see() {
      const men = there();
      const reachOf = (m: Man) => m.x + m.dir * pushing(m).reach * PX;
      return {
        phase, lead, edge, a: seen(A), b: o.b ? seen(B) : null,
        top: onY(Math.min(...men.map((m) => body(m).top)) - rattle()),
        left: onX(Math.min(...men.map((m) => body(m).left))),
        right: onX(Math.max(...men.map((m) => body(m).right))),
        hop: Math.max(...men.map((m) => m.hop)),
        floor: onY(FLOOR + 40),
        low: onY(FLOOR + Math.max(...men.map((m) => m.z))),
        gap: o.b ? reachOf(B) - reachOf(A) : 0,
        slip: pair.x - want(),
        bits: bits.length, frame: median(frames), work: median(works),
      };
    },
    stop() {
      dead = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      inView.disconnect();
    },
  };
}
