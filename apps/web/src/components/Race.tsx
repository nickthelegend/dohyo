/**
 * A fight, drawn as what it is: two coins' moves since the opening bell, one line each, their fighters at the ends.
 * Both start at zero, the higher one is ahead, and the gap between them has the leader's colour. The lines are the
 * exchange's five-minute average; at the final bell they are brought to Reflector's prices, the only ones the contract
 * reads.
 */
import { useLayoutEffect, useRef } from "react";
import type { SquadBrief } from "@dohyo/sdk";
import { useSize } from "../lib/hooks";
import { hhmm } from "../lib/prices";
import { pct, type Pt, type Race as RaceData } from "../lib/live";
import { Crest } from "../chat/crest";
import { BellMark, levels } from "./PriceChart";
import { bare } from "./common";
import { nameIn } from "../lib/fit";
import { Name } from "./Fit";
import { RingFace } from "./Push";
import { passing, settled, type Places } from "../lib/passing";

export interface Corner {
  who?: string | null;
  name: string;
  /** The round picture of whoever stands in the ring for this corner, belt and all. */
  face?: string;
  squad?: SquadBrief;
}
const COLOR = { a: "var(--brand)", b: "var(--opp)" } as const;

/** The value of a line at any moment between two of its points. */
function at(pts: Pt[], t: number): number {
  const i = pts.findIndex((p) => p.t >= t);
  if (i <= 0) return (i < 0 ? pts[pts.length - 1] : pts[0]).v;
  const [p, q] = [pts[i - 1], pts[i]];
  return p.v + (q.v - p.v) * ((t - p.t) / (q.t - p.t || 1));
}
/** The gap between the lines, cut where they cross, so every piece belongs to whoever was ahead there. */
function leads(a: Pt[], b: Pt[]): { by: "a" | "b"; pts: { t: number; a: number; b: number }[] }[] {
  if (a.length < 2 || b.length < 2) return [];
  const end = Math.min(a[a.length - 1].t, b[b.length - 1].t);
  const ts = [...new Set([...a, ...b].map((p) => p.t).filter((t) => t <= end))].sort((x, y) => x - y);
  const out: ReturnType<typeof leads> = [];
  let was: { t: number; a: number; b: number } | null = null;
  for (const t of ts) {
    const p = { t, a: at(a, t), b: at(b, t) };
    if (was) {
      const [d0, d1] = [was.a - was.b, p.a - p.b];
      const by = (d: number) => (d >= 0 ? "a" : "b") as "a" | "b";
      const add = (from: typeof p, to: typeof p, who: "a" | "b") => {
        const last = out[out.length - 1];
        if (last?.by === who) last.pts.push(to);
        else out.push({ by: who, pts: [from, to] });
      };
      if (d0 * d1 < 0) {
        const k = d0 / (d0 - d1);
        const v = was.a + (p.a - was.a) * k;
        const x = { t: was.t + (t - was.t) * k, a: v, b: v };
        add(was, x, by(d0));
        add(x, p, by(d1));
      } else add(was, p, by(d0 || d1));
    }
    was = p;
  }
  return out;
}

/**
 * Moves the two faces to where their lines end. When the lead changes hands they walk around each other instead of through
 * each other (lib/passing.ts). It writes to the page itself, so a new price doesn't have to draw everything for it.
 */
function usePassing(to: Places | null, frame: string) {
  const [a, b] = [useRef<HTMLSpanElement>(null), useRef<HTMLSpanElement>(null)];
  const run = useRef({ now: null as ReturnType<typeof passing> | null, to, raf: 0, frame: "" });
  useLayoutEffect(() => {
    const r = run.current;
    r.to = to;
    if (!to) return void (r.now = null);
    const show = () => {
      const p = r.now!.places;
      for (const [el, x, y, says] of [[a.current, p.ax, p.ay, p.says], [b.current, p.bx, p.by, 1]] as const) {
        if (!el) continue;
        el.style.left = `${x.toFixed(1)}px`;
        el.style.top = `${y.toFixed(1)}px`;
        (el.lastElementChild as HTMLElement).style.opacity = says === 1 ? "" : says.toFixed(2);
      }
    };
    // The first time, another size, or somebody who asked for less movement: straight there.
    if (!r.now || r.frame !== frame || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      r.now = passing(null, to, 0);
      r.frame = frame;
      return show();
    }
    if (r.raf) return;
    let last = performance.now();
    const step = (t: number) => {
      r.raf = 0;
      if (!r.to || !r.now) return;
      r.now = passing(r.now, r.to, Math.min(0.05, (t - last) / 1000));
      last = t;
      show();
      if (!settled(r.now, r.to)) r.raf = requestAnimationFrame(step);
    };
    r.raf = requestAnimationFrame(step);
  });
  useLayoutEffect(() => {
    const r = run.current;
    return () => {
      cancelAnimationFrame(r.raf);
      r.raf = 0;
    };
  }, []);
  return { a, b };
}

export function Race({ race, start, secs, live, head, falls, mark, a: ca, b: cb, h }: { race: RaceData; /** The opening bell. */ start: number; /** A race of a minute has seconds under it instead of two times of day: from its start, or back from now. */ secs?: "in" | "ago"; live: boolean; /** Something stands over its top left corner. */ head?: boolean; /** The prices as they went: in a bout of falls the lines go down, and the lower one leads. */ falls?: boolean; /** Once it is over: says at the winning line that it won, and lets the other one step back. */ mark?: boolean; a: Corner; b: Corner; /** A fixed height; without it the race fills its box. */ h?: number }) {
  const [box, W, H] = useSize();
  const { a, b, span, final } = race;
  const narrow = W < 560;
  const face = narrow ? 40 : 54;
  // The labels stand right of the lines' ends, so the last bell leaves room for them.
  const R = narrow ? 112 : 168;
  const top = head ? 62 : 30;
  const bot = H - 28;
  const turn = falls ? -1 : 1;
  const vs = [...a, ...b].map((p) => p.v * turn);
  let hi = Math.max(0.012, ...vs);
  let lo = Math.min(-0.012, ...vs);
  // Air for the faces over and under the lines, so neither the first stands on the bell nor the last on the hours. On a low screen that is more.
  const air = face / 2 + 2;
  const pad = (hi - lo) * Math.max(0.16, air / Math.max(1, bot - top - 2 * air));
  hi += pad;
  lo -= pad;
  const x = (t: number) => (Math.min(t, span) / span) * Math.max(0, W - R);
  /** Where a move of the price stands, and where a score does. They are the same unless the bout was one of falls. */
  const at = (v: number) => bot - ((v - lo) / (hi - lo)) * (bot - top);
  const y = (v: number) => at(v * turn);
  const line = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("");
  const la = a[a.length - 1];
  const lb = b[b.length - 1];
  const ahead = la && lb && la.v !== lb.v ? (la.v > lb.v ? "a" : "b") : null;
  const won = mark && final ? ahead : null;
  // Two faces never cover each other when the lines finish close together. Under the winner's there is a word more.
  const under = won ? 14 : 0;
  const room = face + 8 + under;
  let ya = la ? y(la.v) : 0;
  let yb = lb ? y(lb.v) : 0;
  if (la && lb && Math.abs(ya - yb) < room) {
    const mid = (ya + yb) / 2;
    const s = (la.v >= lb.v ? -1 : 1) * turn;
    ya = mid + (s * room) / 2;
    yb = mid - (s * room) / 2;
  }
  const low = Math.max(ya, yb);
  const high = Math.min(ya, yb);
  const shift = low > bot - face / 2 - under ? bot - face / 2 - under - low : high < top + face / 2 ? top + face / 2 - high : 0;
  ya += shift;
  yb += shift;
  const close = !!la && x(la.t) + R > x(span);
  // At the start the faces stand beside the edge of the screen, not half behind it.
  const at0 = (t: number) => Math.max(x(t), face / 2 + 4);
  // The number stands beside its face, and steps over the bell's line instead of lying on it.
  const step = (t: number) => {
    const from = at0(t) + (narrow ? 26 : 37);
    return from + (narrow ? 70 : 98) > x(span) - 4 ? Math.max(0, x(span) + 8 - from) : 0;
  };
  const ends = usePassing(la && lb ? { ax: at0(la.t), ay: ya, bx: at0(lb.t), by: yb, room, least: face / 2 + 4 } : null, `${W}x${H}`);
  const end = (k: "a" | "b", p: Pt | undefined, ly: number, c: Corner) =>
    p && (
      <span ref={ends[k]} className={`race-end ${k} ${ahead === k ? "lead" : ""} ${won ? (won === k ? "took" : "lost") : ""}`} style={la && lb ? undefined : { left: at0(p.t), top: ly }}>
        {c.squad ? <Crest s={c.squad} size={face} /> : <RingFace who={c.who} src={c.face} corner={k} size={face} ring={final && ahead === k ? "gold" : k === "a" ? "you" : "opp"} />}
        {won === k && <em className="race-won">Won</em>}
        <span className="race-says" style={{ marginLeft: step(p.t) }}>
          <b className="num">{pct(p.v * turn)}</b>
          <Name as="i" name={nameIn(bare(c.name), W)} />
        </span>
      </span>
    );
  return (
    <div ref={box} className="race" style={h ? { height: h } : undefined} data-race={a.length + b.length}>
      {W > 0 && H > 0 && (
        <svg width={W} height={H} role="img" aria-label={la && lb ? `${ca.name} ${pct(la.v * turn)}, ${cb.name} ${pct(lb.v * turn)}${final ? ", final" : ""}` : "The race starts at the bell"}>
          {levels(lo, hi, 5).map((v) => (
            <g key={v}>
              <line x1="0" x2={x(span)} y1={at(v)} y2={at(v)} stroke={Math.abs(v) < 1e-9 ? "rgba(238,249,250,0.42)" : "var(--line)"} strokeWidth={Math.abs(v) < 1e-9 ? 1.5 : 1} />
              {/* The scale stands right of the bell, and makes way when the faces get there. */}
              {at(v) > top && at(v) < bot - 6 && !(close && Math.min(Math.abs(at(v) - ya), Math.abs(at(v) - yb)) < face / 2 + 10) && (
                <text className="pc-t" x={x(span) + (close ? face / 2 + 12 : 10)} y={at(v) + 4.5}>
                  {Math.abs(v) < 1e-9 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`}
                </text>
              )}
            </g>
          ))}
          <text className="pc-t hot" x="6" y={H - 7}>
            {secs === "ago" ? `−${span} s` : secs ? "Start" : hhmm(start)}
          </text>
          <text className="pc-t hot" x={x(span)} y={H - 7} textAnchor="middle">
            {secs === "ago" ? "Now" : secs ? `${span} s` : hhmm(start + span)}
          </text>
          {secs !== "ago" && <line x1={x(span)} x2={x(span)} y1="14" y2={bot} stroke="var(--ink)" strokeWidth="2" />}
          {secs !== "ago" && <BellMark x={x(span)} />}
          {leads(a, b).map((s) => (
            <path key={`${s.by}${s.pts[0].t}`} d={`${s.pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.a).toFixed(1)}`).join("")}${[...s.pts].reverse().map((p) => `L${x(p.t).toFixed(1)} ${y(p.b).toFixed(1)}`).join("")}Z`} fill={COLOR[s.by]} opacity="0.24" />
          ))}
          {(["b", "a"] as const).map((k) => {
            const pts = k === "a" ? a : b;
            const p = pts[pts.length - 1];
            if (!p) return null;
            const ly = k === "a" ? ya : yb;
            return (
              <g key={k}>
                {pts.length > 1 && <path d={line(pts)} fill="none" stroke={COLOR[k]} strokeWidth={won === k ? 6 : ahead === k ? 4 : 3} opacity={won && won !== k ? 0.5 : undefined} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={race.line ? undefined : "2 8"} />}
                {live && !final && <circle className="race-pulse" cx={x(p.t)} cy={y(p.v)} r="7" fill={COLOR[k]} />}
                {/* From the line's end to a face that had to step aside. */}
                {Math.abs(ly - y(p.v)) > 3 && <line x1={x(p.t)} x2={x(p.t)} y1={y(p.v)} y2={ly} stroke={COLOR[k]} strokeWidth="2" />}
                <circle cx={x(p.t)} cy={y(p.v)} r="5" fill={COLOR[k]} stroke="var(--bg)" strokeWidth="2" />
              </g>
            );
          })}
        </svg>
      )}
      {W > 0 && H > 0 && (
        <>
          {end("b", lb, yb, cb)}
          {end("a", la, ya, ca)}
        </>
      )}
    </div>
  );
}
