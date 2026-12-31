import { useState } from "react";
import { RESOLUTION } from "@dohyo/sdk";
import { useSize } from "../lib/hooks";
import { hhmm, type useRoundPrices } from "../lib/prices";
import { pct } from "../lib/pct";
import { CoinToken, LiveDot } from "./ui";

export function RoyaleChart({ lines, start, mine }: { lines: ReturnType<typeof useRoundPrices>; start: number; mine?: string }) {
  const [picked, pick] = useState(mine);
  const [ref, width, height] = useSize();
  const selected = lines.find((l) => l.symbol === picked && l.points.length) ?? lines.find((l) => l.points.length);
  const range = Math.max(0.001, ...lines.flatMap((l) => l.points.map(({ v }) => Math.abs(v))));
  const x = (t: number) => 5 + (width - 83) * ((t - start) / RESOLUTION);
  const y = (v: number) => (height - 26) / 2 - ((height - 58) / 2) * (v / range);
  return (
    <section className="round-chart" aria-label="Moves since the round began">
      <div className="round-title">
        <b>{selected?.old ? "Old price" : selected ? <><LiveDot /> Live estimate</> : "Waiting for prices"}</b>
        <span>Coinbase · Contract decides</span>
      </div>
      <div className="round-plot" ref={ref}>
        {width > 83 && height > 58 && selected && (
          <svg width={width} height={height} aria-hidden="true">
            {[range, 0, -range].map((v) => (
              <g key={v}>
                <line x1={x(start)} x2={x(start + RESOLUTION)} y1={y(v)} y2={y(v)} stroke={v ? "var(--line)" : "var(--dim)"} strokeDasharray={v ? undefined : "4 5"} />
                <text x={width} y={y(v) + 5} textAnchor="end">{pct(v)}</text>
              </g>
            ))}
            {(width > 420 ? [0, 1, 2, 3, 4, 5] : [0, 2, 3, 4, 5]).map((m) => (
              <text key={m} x={x(start + m * 60)} y={height - 4} textAnchor={m === 0 ? "start" : "middle"}>{hhmm(start + m * 60)}</text>
            ))}
            {[...lines.filter((l) => l !== selected), selected].map(({ symbol, points }) => {
              const end = points.at(-1);
              const active = symbol === selected.symbol;
              return end && (
                <g key={symbol} fill={active ? "var(--brand)" : "var(--opp)"} opacity={active ? 1 : 0.65}>
                  <polyline points={points.map(({ t, v }) => `${x(t)},${y(v)}`).join(" ")} fill="none" stroke={active ? "var(--brand)" : "var(--opp)"} strokeWidth={active ? 3 : 2} />
                  <circle cx={x(end.t)} cy={y(end.v)} r={active ? 5 : 3} />
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <div className="round-coins">
        {lines.map(({ symbol, move, old }) => (
          <button key={symbol} disabled={move === null} aria-pressed={symbol === selected?.symbol} onClick={() => pick(symbol)}>
            <CoinToken sym={symbol} size={22} /> {symbol} <span className="num">{pct(move)}</span>{old && move !== null && " Old"}
          </button>
        ))}
      </div>
    </section>
  );
}
