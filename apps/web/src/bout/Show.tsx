/**
 * The whole game in eighteen seconds, playing by itself: both pick a coin, the better call pushes, and whoever is ahead
 * at the bell throws the other out and takes the pot. It is the app's own ring, and the prices are one real hour of
 * Bitcoin and Ether (show-hour.json). Each part can be pressed. Who asked for less movement gets three still pictures.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { wrestler } from "../fighters";
import { CoinToken } from "../components/ui";
import { useMedia } from "../lib/hooks";
import { pct } from "../lib/live";
import { moveAt, taleOf, type Hour } from "./hour";
import { Ring, type RingHandle } from "./Ring";
import REAL from "./show-hour.json";
import "./show.css";

const HOUR: Hour = { start: REAL.start, pull: REAL.pull, a: { symbol: "BTC", before: [], hour: REAL.btc }, b: { symbol: "ETH", before: [], hour: REAL.eth } };
const TALE = taleOf(HOUR, { a: true, b: true });
const YOU = wrestler("hana", "");
const THEM = wrestler("goro", "-white");
const DAY = new Date(REAL.start * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Seconds: when each part begins, and when the last one is over. */
export const BEATS = [
  { at: 0, says: "Pick a coin, up or down." },
  { at: 5, says: "The better call pushes." },
  { at: 13.4, says: "Ahead at the bell wins." },
] as const;
const [, PUSH, WIN] = BEATS.map((b) => b.at);
const END = 18.6;
/** Within the first part: your coin, theirs, and both stakes on their way into the pot. */
const [MINE, THEIRS, STAKE, FLY] = [1.3, 2.1, 3.1, 0.75];
/** The pot leaves for the winner once the loser is down. */
const PAID = WIN + 2.5;
/** What the still pictures show. */
const STILL = [4.6, 12.9, 18] as const;

/** The two moves as lines in one small picture each, on one scale: which coin does better shows at a glance. */
const [LW, LH] = [96, 40];
const MOVES = { a: REAL.btc.map((_, i) => moveAt(REAL.btc, true, i / 60)), b: REAL.eth.map((_, i) => moveAt(REAL.eth, true, i / 60)) };
const [LOW, HIGH] = [Math.min(...MOVES.a, ...MOVES.b), Math.max(...MOVES.a, ...MOVES.b)];
const line = (side: "a" | "b", k: number) => {
  const n = k * 60;
  const y = (v: number) => (LH - 3 - ((v - LOW) / (HIGH - LOW)) * (LH - 6)).toFixed(1);
  const all = MOVES[side].filter((_, i) => i <= n).map((v, i) => `${((i / 60) * LW).toFixed(1)} ${y(v)}`);
  return `M${[...all, `${(k * LW).toFixed(1)} ${y(moveAt(side === "a" ? REAL.btc : REAL.eth, true, k))}`].join("L")}`;
};

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (x: number) => 1 - (1 - clamp(x)) ** 3;
const beatOf = (t: number) => (t < PUSH ? 0 : t < WIN ? 1 : 2);

export function Show({ children }: { children: ReactNode }) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const ring = useRef<RingHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const t = useRef(0);
  const [beat, setBeat] = useState(0);
  const go = useCallback(
    (i: number) => {
      t.current = still ? STILL[i] : BEATS[i].at;
      setBeat(i);
    },
    [still],
  );
  useEffect(() => go(still ? 1 : 0), [still, go]);

  useEffect(() => {
    const root = box.current!;
    const el = (s: string) => root.querySelector<HTMLElement>(s)!;
    const [mine, theirs, pot, ca, cb] = [".show-tag.a", ".show-tag.b", ".show-pot", ".show-stake.a", ".show-stake.b"].map(el);
    const title = el(".ring-hud > *");
    const [na, nb] = [el(".show-tag.a .num"), el(".show-tag.b .num")];
    const [la, lb] = [el(".show-tag.a path"), el(".show-tag.b path")];
    const bars = [...root.querySelectorAll<HTMLElement>(".show-steps i")];
    let [raf, was, shown] = [0, performance.now(), true];
    const view = new IntersectionObserver((e) => (shown = e[e.length - 1].isIntersecting));
    view.observe(root);
    const put = (e: HTMLElement, x: number, y: number, on: number, size = 1) => {
      e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${size.toFixed(3)})`;
      e.style.opacity = on.toFixed(3);
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - was) / 1000);
      was = now;
      const seen = shown ? ring.current?.see() : null;
      const floor = root.querySelector<HTMLElement>(".ring");
      if (!seen?.a || !seen.b || !floor) return;
      if (!still) t.current = t.current + dt >= END ? 0 : t.current + dt;
      const s = t.current;
      const part = beatOf(s);
      setBeat(part);
      const k = clamp((s - PUSH - 0.5) / (WIN - PUSH - 0.7));
      // On a phone the picture is narrow: they keep further from its edges.
      if (part === 1) ring.current!.score(TALE.lead(k) * (root.clientWidth < 700 ? 0.55 : 1), clamp((k - 0.75) * 4));
      // The picture goes dark for a moment where the end meets the beginning.
      root.style.setProperty("--dip", still ? "1" : clamp(Math.min(s / 0.35, (END - s) / 0.35)).toFixed(3));

      /* ---- the two coins, over their heads and never over each other ---- */
      const wide = root.clientWidth;
      const at = (h: DOMRect) => h.x + h.width / 2;
      const [wa, wb] = [mine.offsetWidth, theirs.offsetWidth];
      const mid = (at(seen.a.head) + at(seen.b.head)) / 2;
      const xa = clamp(Math.min(at(seen.a.head) - wa / 2, mid - wa - 10), 12, wide - wa - 12);
      const xb = clamp(Math.max(at(seen.b.head) - wb / 2, mid + 10), 12, wide - wb - 12);
      // Above both heads, and never up into the headline.
      const sky = title.offsetTop + title.clientHeight - parseFloat(getComputedStyle(title).paddingBottom) + 10;
      const over = Math.max(sky, (part === 2 ? Math.min(seen.a.head.y, seen.top) : Math.min(seen.a.head.y, seen.b.head.y)) - mine.offsetHeight - 14);
      const [ina, inb] = still ? [1, 1] : [ease((s - MINE) / 0.4), ease((s - THEIRS) / 0.4)];
      const gone = part === 2 ? (still ? 0 : clamp(1 - (s - WIN) / 0.25)) : 1;
      put(mine, xa, over + (1 - ina) * 26, ina);
      put(theirs, xb, over + (1 - inb) * 26, inb * gone);
      const lead = part === 1 ? TALE.lead(k) : 0;
      mine.toggleAttribute("data-lead", lead > 0.04 || part === 2);
      theirs.toggleAttribute("data-lead", lead < -0.04);
      const [ma, mb] = [moveAt(HOUR.a.hour, true, part === 2 ? 1 : k), moveAt(HOUR.b.hour, true, part === 2 ? 1 : k)];
      na.textContent = part === 0 ? "" : part === 2 && s > PAID + FLY ? "+4 XLM" : pct(ma);
      nb.textContent = part === 0 ? "" : pct(mb);
      const drawn = part === 0 ? 0 : part === 1 ? k : 1;
      la.setAttribute("d", line("a", drawn));
      lb.setAttribute("d", line("b", drawn));
      mine.toggleAttribute("data-paid", part === 2 && s > PAID + FLY);

      /* ---- the money: two stakes make a pot, and the pot goes to one of them ---- */
      const potX = wide / 2 - pot.offsetWidth / 2;
      const potY = floor.clientHeight - pot.offsetHeight - 14;
      const fly = still ? 1 : ease((s - STAKE) / FLY);
      const arc = Math.sin(fly * Math.PI) * 46;
      // They land side by side, where the pot appears: two stakes, never one on the other.
      const stake = (e: HTMLElement, x: number, w: number, on: number, to: number) => put(e, x + w - 54 + (to - (x + w - 54)) * fly, over - 18 + (potY + 12 - over + 18) * fly - arc, fly >= 1 ? 0 : clamp((s - on - 0.35) / 0.2));
      stake(ca, xa, wa, MINE, wide / 2 - ca.offsetWidth - 2);
      stake(cb, xb, wb, THEIRS, wide / 2 + 2);
      const paid = part === 2 ? (still ? 1 : ease((s - PAID) / FLY)) : 0;
      const pop = still ? 1 : 1 + 0.22 * Math.sin(clamp((s - STAKE - FLY + 0.1) / 0.35) * Math.PI);
      put(pot, potX + (xa + wa / 2 - pot.offsetWidth / 2 - potX) * paid, potY + (over - potY) * paid, clamp((s - STAKE - FLY + 0.1) / 0.12) * (paid >= 1 ? 0 : 1), pop);
      const ends = [PUSH, WIN, END];
      bars.forEach((b, i) => (b.style.transform = `scaleX(${still ? (i === part ? 1 : 0) : clamp((s - BEATS[i].at) / (ends[i] - BEATS[i].at))})`));
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      view.disconnect();
    };
  }, [still]);

  const tag = (side: "a" | "b", who: string, sym: string) => (
    <div className={`show-tag ${side}`}>
      <CoinToken sym={sym} size={44} />
      <span>
        <small>{who}</small>
        <b>
          {sym} <i className="up">▲ up</i>
        </b>
      </span>
      <svg width={LW} height={LH} viewBox={`0 0 ${LW} ${LH}`}>
        <path />
      </svg>
      <b className="num" />
    </div>
  );
  return (
    <div className="show" ref={box} data-beat={beat}>
      <Ring ref={ring} quiet coins a={YOU} b={THEM} phase={beat === 0 ? "enter" : beat === 1 ? "live" : "over"} winner={beat === 2 ? "a" : null} leads={{ a: "", b: "" }} label="Two sumo wrestlers. One has Bitcoin up, the other Ether up. Bitcoin rises more, throws the other out and takes the pot of 4 XLM.">
        {children}
      </Ring>
      <div className="show-over" aria-hidden="true">
        {tag("a", "You", "BTC")}
        {tag("b", "Them", "ETH")}
        {(["a", "b"] as const).map((s) => (
          <span key={s} className={`show-stake ${s}`}>
            2 XLM
          </span>
        ))}
        <span className="show-pot">
          <CoinToken sym="XLM" size={34} />
          <b>4 XLM</b>
        </span>
      </div>
      <ol className="show-steps">
        {BEATS.map((b, i) => (
          <li key={b.says} className={i === beat ? "on" : ""}>
            <button onClick={() => go(i)} aria-current={i === beat ? "step" : undefined}>
              <span>{b.says}</span>
              <em>
                <i />
              </em>
            </button>
          </li>
        ))}
      </ol>
      <small className="show-real">Real prices, {DAY}</small>
    </div>
  );
}
