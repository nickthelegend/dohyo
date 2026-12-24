/**
 * The draw of a quick bout. All 240 pieces of the last 20 hours are in the drum: both coins' lines over that time, and a
 * light that runs over them until drand's number says where it stops. The reel in the ring says what the light is on, so
 * nobody takes these minutes for the ones of now.
 */
import { useEffect, useMemo, useRef } from "react";
import { RESOLUTION, type QuickBout } from "@dohyo/sdk";
import { useMedia, useSize } from "../lib/hooks";
import { LANDS, PIECES, TURNS, drumOf, foughtAt, lightAt, pieceOf } from "../lib/quick";
import { useDrumRows } from "../lib/useQuick";
import { CoinToken } from "./ui";

/** Since when the number is on this screen, on `performance.now()`'s clock. Null: the light runs. */
export type Landed = number | null;
/** Calls `draw` with the place of the light, with every frame while it moves. */
function useLight(b: QuickBout, landed: Landed, draw: (piece: number, s: number) => void) {
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const says = useRef(draw);
  says.current = draw;
  const piece = b.start_ts > 0n ? pieceOf(b) : null;
  useEffect(() => {
    const stop = landed !== null && piece !== null ? { since: landed / 1000, piece } : undefined;
    let raf = 0;
    const tick = () => {
      const s = performance.now() / 1000;
      const since = stop ? s - stop.since : -1;
      // Without movement there is nothing to see before it stops.
      says.current(still ? (stop ? stop.piece : -1) : lightAt(s, stop), still && stop ? TURNS : since);
      if (still || since > TURNS + 0.1) return;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [landed, piece, still]);
}

/** Day, time, and rise or fall: large in the ring. */
export function Reel({ b, landed }: { b: QuickBout; landed: Landed }) {
  const box = useRef<HTMLDivElement>(null);
  const [day, time] = [useRef<HTMLSpanElement>(null), useRef<HTMLElement>(null)];
  const { from } = drumOf(b);
  const said = useRef("");
  useLight(b, landed, (p, s) => {
    const at = p < 0 ? null : foughtAt({ start_ts: BigInt(from + Math.floor(p) * RESOLUTION) });
    if (at && at.from !== said.current && day.current && time.current) {
      said.current = at.from;
      day.current.textContent = at.day;
      time.current.textContent = at.from;
    }
    if (box.current) box.current.dataset.reel = s >= TURNS ? "whole" : s >= LANDS ? "time" : "runs";
  });
  const at = b.start_ts > 0n ? foughtAt(b) : null;
  return (
    <div ref={box} className={`reel ${b.rise ? "rise" : "fall"}`} data-reel="runs" role="status" aria-label={landed !== null && at ? `${at.day}, ${at.from} to ${at.to}. ${b.rise ? "Rise: the upper line wins" : "Fall: the lower line wins"}` : "Drawing five minutes of the last day"}>
      <span className="reel-when" aria-hidden="true">
        <span ref={day} className="reel-day">Last day</span>
        <b ref={time} className="reel-time num">00:00</b>
      </span>
      <span className="reel-way" aria-hidden="true">
        <span className="reel-roll">
          <b className="up">▲ Rise</b>
          <b className="down">▼ Fall</b>
          <b className="up">▲ Rise</b>
        </span>
        <b className={`reel-won ${b.rise ? "up" : "down"}`}>{b.rise ? "▲ Rise" : "▼ Fall"}</b>
      </span>
    </div>
  );
}

/** Both coins over the 20 hours, and the light. */
export function Drum({ b, landed }: { b: QuickBout; landed: Landed }) {
  const [box, W, H] = useSize();
  const rows = useDrumRows(b);
  const { from, to } = drumOf(b);
  const light = useRef<SVGGElement>(null);
  const R = 44;
  const [top, bot] = [26, H - 30];
  const x = (t: number) => ((t - from) / (to - from)) * Math.max(0, W - R);
  useLight(b, landed, (p, s) => {
    const el = light.current;
    if (!el) return;
    el.style.opacity = p < 0 ? "0" : "1";
    el.setAttribute("transform", `translate(${x(from + Math.max(0, p) * RESOLUTION).toFixed(1)} 0)`);
    el.dataset.light = s >= LANDS ? "stands" : "runs";
  });
  const lines = useMemo(() => {
    const of = (r: readonly { t: number; o: number; c: number }[]) => r.map((c) => ({ t: c.t + RESOLUTION, v: (c.c / r[0].o - 1) * 100 }));
    const [a, o] = [of(rows.a), of(rows.b)];
    if (a.length < 2 || o.length < 2) return null;
    const vs = [...a, ...o].map((p) => p.v);
    const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
    const y = (v: number) => bot - ((v - lo) / (hi - lo || 1)) * (bot - top);
    const path = (ps: typeof a) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("");
    return { a: path(a), b: path(o), ya: y(a[a.length - 1].v), yb: y(o[o.length - 1].v) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.a, rows.b, W, H]);
  // Every fourth hour on the viewer's own clock, and the day where one begins.
  const hours = useMemo(() => {
    const out: { t: number; says: string; day: boolean }[] = [];
    for (let i = 0; i < PIECES; i += 12) {
      const t = Math.ceil(from / 3_600) * 3_600 + i * RESOLUTION;
      const at = foughtAt({ start_ts: BigInt(t) });
      const h = Number(at.from.slice(0, 2));
      if (t < to && (h % 6 === 0 || at.from === "00:00")) out.push({ t, says: h === 0 ? at.day : at.from, day: h === 0 });
    }
    return out;
  }, [from, to]);
  // Two marks at the lines' ends never cover each other.
  const [ya, yb] = lines ? (Math.abs(lines.ya - lines.yb) < 32 ? [(lines.ya + lines.yb) / 2 + (lines.ya <= lines.yb ? -16 : 16), (lines.ya + lines.yb) / 2 + (lines.ya <= lines.yb ? 16 : -16)] : [lines.ya, lines.yb]) : [0, 0];
  const wide = Math.max(8, (W - R) / PIECES);
  return (
    <div ref={box} className="drum" data-drum={rows.a.length + rows.b.length}>
      {W > 0 && H > 0 && (
        <svg width={W} height={H} role="img" aria-label={`${b.a_coin} and ${b.b_coin} over the last day`}>
          <defs>
            <linearGradient id="drum-light" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffd75a" stopOpacity="0.95" />
              <stop offset="1" stopColor="#ffd75a" stopOpacity="0.25" />
            </linearGradient>
            <linearGradient id="drum-glow">
              <stop offset="0" stopColor="#ffd75a" stopOpacity="0" />
              <stop offset="0.5" stopColor="#ffd75a" />
              <stop offset="1" stopColor="#ffd75a" stopOpacity="0" />
            </linearGradient>
          </defs>
          {hours.map((h) => (
            <g key={h.t}>
              <line x1={x(h.t)} x2={x(h.t)} y1={top - 8} y2={bot} stroke="var(--line)" />
              <text className={`pc-t ${h.day ? "hot" : ""}`} x={x(h.t)} y={H - 8} textAnchor={x(h.t) < 30 ? "start" : "middle"}>
                {h.says}
              </text>
            </g>
          ))}
          {lines && (
            <>
              <path d={lines.b} fill="none" stroke="var(--opp)" strokeWidth="2.5" strokeLinejoin="round" />
              <path d={lines.a} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" />
            </>
          )}
          <g ref={light} className="drum-light" data-light="runs">
            <rect x={-wide * 4.5} width={wide * 10} y={top - 14} height={bot - top + 14} fill="url(#drum-glow)" className="drum-glow" />
            <rect x="0" width={wide} y={top - 14} height={bot - top + 14} rx={wide / 2} fill="url(#drum-light)" />
          </g>
        </svg>
      )}
      {lines && (
        <>
          <span className="drum-coin b" style={{ top: yb }}><CoinToken sym={b.b_coin!} size={30} /></span>
          <span className="drum-coin a" style={{ top: ya }}><CoinToken sym={b.a_coin} size={30} /></span>
        </>
      )}
    </div>
  );
}
