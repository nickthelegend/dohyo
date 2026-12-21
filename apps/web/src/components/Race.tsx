/**
 * A clash drawn as a race: both corners start at zero on the opening bell, and the higher line is ahead.
 * The line between the bells is public market data, for watching. The two ringed ends are Reflector's prices,
 * the only ones the contract reads.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { clock } from "../lib/hooks";
import { pct, type Pt, type Race as RaceData } from "../lib/live";

const A = "var(--brand)";
const B = "var(--opp)";

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const o = new ResizeObserver(() => setW(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Race({ race, elapsed, live, aName, bName, h = 300 }: { race: RaceData; elapsed: number; live: boolean; aName: string; bName: string; h?: number }) {
  const [ref, W] = useWidth();
  const { a, b, span, final } = race;
  const narrow = W < 520;
  const R = narrow ? 92 : 124;
  const top = 26;
  const bot = h - 30;
  const vs = [...a, ...b].map((p) => p.v);
  const hi = Math.max(0.01, ...vs);
  const lo = Math.min(-0.01, ...vs);
  const pad = (hi - lo) * 0.14;
  const x = (t: number) => 14 + (Math.min(t, span) / span) * Math.max(0, W - R - 14);
  const y = (v: number) => bot - ((v - lo + pad) / (hi - lo + 2 * pad)) * (bot - top);
  const line = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("");
  const la = a[a.length - 1];
  const lb = b[b.length - 1];
  const ahead = la && lb ? (la.v === lb.v ? null : la.v > lb.v ? "a" : "b") : null;
  const gap = a.length > 1 && b.length > 1 ? `${line(a)}${[...b].reverse().map((p) => `L${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join("")}Z` : "";
  const steps = span <= 900 ? 5 : 6;
  // Keep the two end labels apart when the lines finish close together.
  let ya = la ? y(la.v) : 0;
  let yb = lb ? y(lb.v) : 0;
  if (la && lb && Math.abs(ya - yb) < 38) {
    const mid = Math.min(bot - 20, Math.max(top + 20, (ya + yb) / 2));
    const up = la.v >= lb.v;
    ya = mid + (up ? -19 : 19);
    yb = mid + (up ? 19 : -19);
  }
  const end = (p: Pt | undefined, ly: number, c: string, name: string, lead: boolean) =>
    p && (
      <g>
        {live && !final && <circle className="race-pulse" cx={x(p.t)} cy={y(p.v)} r="6" fill={c} />}
        <circle cx={x(p.t)} cy={y(p.v)} r={lead ? 6.5 : 5} fill={c} stroke="#000507" strokeWidth="2.5" />
        {final && <circle className="race-ring" cx={x(p.t)} cy={y(p.v)} r="11" fill="none" stroke="var(--gold)" strokeWidth="2.5" />}
        <text x={x(p.t) + 18} y={ly - 1} fill={c} fontSize={narrow ? 16 : 20} fontWeight="700" style={{ letterSpacing: "-0.4px" }}>
          {pct(p.v)}
        </text>
        <text x={x(p.t) + 18} y={ly + 15} fill="var(--muted)" fontSize="13">
          {name.length > (narrow ? 9 : 14) ? name.slice(0, narrow ? 8 : 13) + "…" : name}
        </text>
      </g>
    );
  return (
    <div ref={ref} className="race" style={{ height: h }}>
      {W > 0 && (
        <svg width={W} height={h} role="img" aria-label={la && lb ? `${aName} ${pct(la.v)}, ${bName} ${pct(lb.v)}${final ? ", final" : ""}` : "The race starts at the bell"}>
          {Array.from({ length: steps + 1 }, (_, i) => {
            const t = (span / steps) * i;
            return (
              <g key={i}>
                <line x1={x(t)} x2={x(t)} y1={top - 8} y2={bot} stroke="var(--line)" strokeWidth={1} />
                <text x={x(t)} y={h - 10} fill="var(--dim)" fontSize="13" textAnchor={i === 0 ? "start" : "middle"}>
                  {i === 0 ? "bell" : i === steps ? (narrow ? "end" : "final bell") : clock(t)}
                </text>
              </g>
            );
          })}
          <line x1={x(0)} x2={x(span)} y1={y(0)} y2={y(0)} stroke="rgba(238,249,250,0.34)" strokeDasharray="4 5" />
          {gap && ahead && <path d={gap} fill={ahead === "a" ? A : B} opacity="0.13" />}
          {b.length > 1 && <path d={line(b)} fill="none" stroke={B} strokeWidth={ahead === "b" ? 3.4 : 2.4} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={race.line ? undefined : "2 7"} />}
          {a.length > 1 && <path d={line(a)} fill="none" stroke={A} strokeWidth={ahead === "a" ? 3.4 : 2.4} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={race.line ? undefined : "2 7"} />}
          {final && a.length > 0 && <circle cx={x(0)} cy={y(0)} r="8" fill="#000507" stroke="var(--gold)" strokeWidth="2.5" />}
          {live && !final && <line x1={x(elapsed)} x2={x(elapsed)} y1={top - 8} y2={bot} stroke="rgba(25,230,245,0.35)" />}
          {end(lb, yb, B, bName, ahead === "b")}
          {end(la, ya, A, aName, ahead === "a")}
        </svg>
      )}
    </div>
  );
}
