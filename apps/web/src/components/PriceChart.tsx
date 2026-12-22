/**
 * The chart beside every Up and Down: a coin's last minutes, the price now, and what has to happen for you to win.
 *
 * The right part is time that hasn't come yet. It runs to the final bell; between the two bells the winning side of
 * the line to beat is filled, above it for Up and below it for Down. A price exactly on that line wins for nobody.
 *
 * The white line decides: Reflector's price, the average of the last five minutes, with a dot where it was published.
 * What it was at the opening bell is the line to beat, so that one still moves until the bell.
 */
import { useId, useMemo, useState, type PointerEvent, type ReactNode } from "react";
import { formatUsd, market } from "@agon/sdk";
import { useNow, useSize } from "../lib/hooks";
import { hhmm, SPAN, stepOf, useCandles, useDecider, useQuote, ties, type Decider, type Dot, type Range } from "../lib/prices";
import { product, type Candle } from "../lib/live";
import { CoinToken } from "./ui";

export interface Bet {
  /** Nothing picked yet: the bells, and no side filled. */
  up?: boolean;
  /** Opening and final bell. */
  start: number;
  end: number;
}

const RANGES: { key: Range; label: string }[] = [
  { key: "15m", label: "15 min" },
  { key: "1h", label: "1 h" },
  { key: "1d", label: "24 h" },
];
const TICK: Record<Range, number> = { "15m": 300, "1h": 900, "1d": 21_600 };
const NARROW = 560;

/** Round steps that give three to five lines. */
export function levels(lo: number, hi: number, n: number): number[] {
  const raw = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = mag * ([1, 2, 5, 10].find((k) => k * mag >= raw) ?? 10);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}

/** The final bell, on top of the line it rings at. */
export const BellMark = ({ x }: { x: number }) => (
  <g transform={`translate(${x - 13} 0)`}>
    <rect width="26" height="26" rx="13" fill="var(--ink)" />
    <path d="M13 6.4a4.6 4.6 0 0 0-4.6 4.6c0 3.4-1.5 4.6-1.5 4.6h12.2s-1.5-1.2-1.5-4.6A4.6 4.6 0 0 0 13 6.4zM11.6 18.2a1.6 1.6 0 0 0 2.8 0" fill="none" stroke="#000" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
  </g>
);

export function PriceChart({ symbol, bet, small = false, h }: { symbol: string; bet?: Bet; /** For a sheet: its own price line, no controls. */ small?: boolean; /** A fixed height; without it the chart takes the room it is given. */ h?: number }) {
  const q = useQuote(symbol);
  const [box, W, H] = useSize();
  const [picked, setPicked] = useState<Range | null>(null);
  const [candle, setCandle] = useState(true);
  const live = !!product(symbol) && !q.down;
  const wide = W >= NARROW;
  // Without a live line there are twelve prices an hour, so the day is the picture.
  const range = picked && (live || picked !== "15m") ? picked : !live ? "1d" : wide ? "1h" : "15m";
  const rows = useCandles(symbol, range);
  const decider = useDecider(symbol, range, bet?.start);
  const points = live ? rows.length : q.dots.length;
  const still = bet && bet.end - bet.start <= 900 ? ties(q.dots) : 0;
  return (
    <section
      className={`pc ${small ? "small" : ""}`}
      style={h ? { height: h } : undefined}
      aria-label={`${symbol} price`}
      data-chart={symbol}
      data-at={Math.round(q.at)}
      data-points={points}
      data-source={live ? "coinbase" : "reflector"}
    >
      {small && <Quote symbol={symbol} small />}
      <div className="pc-box" ref={box} data-tour="chart">
        {W > 0 && H > 0 && q.price !== null && points > 1 ? (
          <Plot symbol={symbol} rows={live ? rows : []} dots={q.dots} price={q.price} range={range} line={!live || !candle} bet={bet} decider={decider} note={still >= 20 ? `${Math.round(still)}% of rounds in 24 h were ties` : undefined} W={W} H={H} />
        ) : q.error && !points ? (
          <p className="pc-none">Reflector isn't answering. Trying again.</p>
        ) : (
          <span className="skel" />
        )}
      </div>
      <div className="pc-foot">
        {!small && (
          <span className="pc-ranges" role="group" aria-label="How far back">
            {RANGES.filter((r) => live || r.key !== "15m").map((r) => (
              <button key={r.key} aria-pressed={r.key === range} onClick={() => setPicked(r.key)}>
                {r.label}
              </button>
            ))}
            {live && (
              <button className="pc-kind" aria-label={candle ? "Draw a line" : "Draw candles"} onClick={() => setCandle(!candle)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {candle ? <path d="M3 17l6-7 4 4 8-9" /> : <path d="M7 4v3M7 15v4M17 6v3M17 16v3M4.5 7h5v8h-5zM14.5 9h5v7h-5z" />}
                </svg>
              </button>
            )}
          </span>
        )}
        <span className={`pc-src ${q.down ? "down" : ""}`}>{q.down ? "Coinbase is down" : "Reflector decides"}</span>
      </div>
    </section>
  );
}

/** The price in big digits, with its day. */
export function Quote({ symbol, small, children }: { symbol: string; small?: boolean; children?: ReactNode }) {
  const q = useQuote(symbol);
  return (
    <p className={`px ${small ? "small" : ""}`}>
      {small && <CoinToken sym={symbol} size={28} />}
      <b className="num">{q.price === null ? "…" : `$${formatUsd(q.price)}`}</b>
      {q.move !== null && (
        <span className={`num ${q.move >= 0 ? "up" : "down"}`}>
          {q.move >= 0 ? "▲" : "▼"} {Math.abs(q.move).toFixed(2)}% <i>24 h</i>
        </span>
      )}
      <span className="sr-only">{market(symbol).name}</span>
      {children}
    </p>
  );
}

function Plot({ symbol, rows, dots, price, range, line, bet, decider, note, W, H }: { /** What to know before betting on this one. */ note?: string; decider: Decider; symbol: string; rows: Candle[]; dots: Dot[]; price: number; range: Range; line: boolean; bet?: Bet; W: number; H: number }) {
  const now = useNow();
  const id = useId().replace(/:/g, "");
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const step = stepOf(range);
  const R = 74;
  const top = 14;
  const bot = H - 26;
  const right = W - R;
  // The candle being drawn now ends in the future, so the past ends with it.
  const edge = rows.length ? Math.floor(now / step) * step + step : now;
  const from = edge - SPAN[range];
  const ahead = bet && bet.end > now ? Math.max(114, Math.min(230, right * 0.3)) : 14;
  const X0 = right - ahead;
  const past = (t: number) => ((t - from) / SPAN[range]) * X0;
  // The fight keeps more than half of what is ahead, however far away its opening bell is.
  const wait = bet && bet.start > now ? Math.min(0.45, (bet.start - now) / (bet.end - now)) : 0;
  const x = (t: number) => {
    if (t <= now || !bet) return past(t);
    if (t < bet.start) return X0 + ((t - now) / (bet.start - now)) * wait * ahead;
    const open = Math.max(now, bet.start);
    return X0 + (wait + ((t - open) / (bet.end - open)) * (1 - wait)) * ahead;
  };

  const seen = useMemo(() => rows.filter((c) => c.t >= from), [rows, from]);
  const marks = useMemo(() => dots.filter((d) => d.t >= from), [dots, from]);
  const beat = bet && bet.end > now ? decider.beat : null;
  const base = beat?.p ?? price;
  const white = decider.line.filter((d) => d.t >= from);
  const { lo, hi } = useMemo(() => {
    const vals = [...seen.flatMap((c) => [c.h, c.l]), ...marks.map((d) => d.p), ...white.map((d) => d.p), ...(decider.forming ?? []).map((d) => d.p), price, base];
    let a = Math.min(...vals);
    let b = Math.max(...vals);
    const pad = Math.max((b - a) * 0.1, base * 0.0001);
    a -= pad;
    b += pad;
    // Both ways out stay visible: the price never sits closer than a quarter to the top or the bottom.
    if (bet) {
      if (b - base < (b - a) / 4) b = base + (base - a) / 3;
      if (base - a < (b - a) / 4) a = base - (b - base) / 3;
    }
    return { lo: a, hi: b };
  }, [seen, marks, price, base, !!bet, decider]); // eslint-disable-line react-hooks/exhaustive-deps
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (bot - top);
  const value = (py: number) => lo + (1 - (py - top) / (bot - top)) * (hi - lo);

  const slot = (X0 / SPAN[range]) * step;
  const body = Math.max(1.5, Math.min(16, slot * 0.66));
  const drawn = line ? (seen.length ? seen.map((c) => [x(Math.min(now, c.t + step)), y(c.c)] as const) : [...marks.map((d) => [x(d.t), y(d.p)] as const), [x(now), y(price)] as const]) : [];
  const decides = seen.length ? white.map((d, i) => `${i ? "L" : "M"}${x(d.t).toFixed(1)} ${y(d.p).toFixed(1)}`).join("") : "";
  const path = drawn.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(1)} ${b.toFixed(1)}`).join("");
  // Few enough dots to see each one.
  const gap = marks.length > 1 ? x(marks[marks.length - 1].t) - x(marks[marks.length - 2].t) : 99;
  const nth = Math.max(1, Math.ceil(9 / Math.max(0.1, gap)));
  const last = seen[seen.length - 1];
  const rise = last ? last.c >= last.o : marks.length > 1 ? price >= marks[Math.max(0, marks.length - 2)].p : true;

  const yb = y(base);
  const yp = y(price);
  // The two tags stand apart when their prices don't, the higher price on top, and both stay clear of the bell.
  const [tagP, tagB] = ((): [number, number] => {
    const roof = bet && bet.end > now ? 40 : 12;
    if (!beat) return [Math.max(roof, yp), yb];
    const under = yb > yp || (yb === yp && bet?.up === false);
    const near = Math.abs(yb - yp) < 26;
    const high = Math.max(roof, under ? yp : near ? yp - 26 : yb);
    const low = Math.max(high + 26, under ? yb : yp);
    return under ? [high, low] : [low, high];
  })();
  const zone = bet && bet.end > now ? { x: Math.max(0, x(bet.start)), w: 0 } : null;
  if (zone) zone.w = right - zone.x;
  // Its word stands in the larger part of the filled side, clear of the price running through it.
  const [za, zb] = bet?.up ? [top, yb] : [yb, bot];
  const yw = yp <= za || yp >= zb ? (za + zb) / 2 : yp - za > zb - yp ? (za + yp) / 2 : (yp + zb) / 2;
  const setting = !!zone && !!decider.forming?.length;
  const sx = setting ? Math.max(0, x(bet!.start - 300)) : 0;
  const formed = setting ? decider.forming!.map((d, i) => `${i ? "L" : "M"}${x(d.t).toFixed(1)} ${y(d.p).toFixed(1)}`).join("") : "";
  const clocks: { x: number; s: string; hot?: boolean }[] = [];
  if (bet && bet.end > now) {
    clocks.push({ x: right - 20, s: hhmm(bet.end), hot: true });
    if (bet.start > now && right - 20 - x(bet.start) > 42) clocks.push({ x: x(bet.start), s: hhmm(bet.start), hot: true });
  }
  const zoneOff = new Date().getTimezoneOffset() * 60;
  const every = range === "1h" && X0 < 420 ? 1_800 : TICK[range];
  for (let t = Math.ceil((from - zoneOff) / every) * every + zoneOff; t < now; t += every) if (x(t) > 18 && clocks.every((c) => Math.abs(c.x - x(t)) > 42)) clocks.push({ x: x(t), s: hhmm(t) });

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt({ x: Math.max(0, Math.min(right, e.clientX - r.left)), y: Math.max(top, Math.min(bot, e.clientY - r.top)) });
  };
  // Over the past the cross snaps to what happened there; over the future it is just a time and a price.
  const hit = at && at.x < X0 ? nearest(from + (at.x / X0) * SPAN[range], seen, line ? marks : [], step) : null;
  const later = (k: number) => (!bet ? now : k < wait ? now + (k / wait) * (bet.start - now) : Math.max(now, bet.start) + ((k - wait) / (1 - wait)) * (bet.end - Math.max(now, bet.start)));
  const cx = at ? (hit ? past(hit.t) : at.x) : 0;
  const when = at ? (hit ? hit.at : bet ? later((at.x - X0) / ahead) : now) : 0;

  return (
    <svg
      className="pc-svg"
      width={W}
      height={H}
      role="img"
      aria-label={`${symbol} at $${formatUsd(price)}${bet?.up === undefined ? "" : `. ${bet.up ? "Up" : "Down"} is right if Reflector's average is ${bet.up ? "above" : "below"} $${formatUsd(base)} at ${hhmm(bet.end)}`}`}
      onPointerDown={move}
      onPointerMove={(e) => (e.pointerType === "mouse" || at) && move(e)}
      onPointerUp={(e) => e.pointerType !== "mouse" && setAt(null)}
      onPointerCancel={() => setAt(null)}
      onPointerLeave={() => setAt(null)}
    >
      <defs>
        <clipPath id={`${id}p`}>
          <rect x="0" y="0" width={X0} height={H} />
        </clipPath>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand)" stopOpacity="0.2" />
          <stop offset="1" stopColor="var(--brand)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {levels(lo, hi, H < 220 ? 3 : 6).map((v) => (
        <g key={v}>
          <line x1="0" x2={right} y1={y(v)} y2={y(v)} stroke="var(--line)" />
          {Math.abs(y(v) - tagP) > 20 && (!beat || Math.abs(y(v) - tagB) > 20) && y(v) > (zone ? 34 : 8) && y(v) < bot - 4 && (
            <text x={W - R + 8} y={y(v) + 4.5} className="pc-t">
              {formatUsd(v)}
            </text>
          )}
        </g>
      ))}
      {clocks.map((c) => (
        <text key={c.s + c.x} x={c.x} y={H - 7} textAnchor="middle" className={c.hot ? "pc-t hot" : "pc-t"}>
          {c.s}
        </text>
      ))}

      {/* The five minutes that make the opening price, and how much of them has passed. */}
      {setting && (
        <g className="pc-set">
          <rect x={sx} width={zone!.x - sx} y={top} height={bot - top} opacity="0.1" />
          <rect x={sx} width={X0 - sx} y={top} height={bot - top} opacity="0.14" />
        </g>
      )}
      {zone && bet!.up !== undefined && (
        <g className="pc-zone">
          <rect x={zone.x} width={zone.w} y={bet!.up ? top : yb + 1} height={Math.max(0, bet!.up ? yb - 1 - top : bot - yb - 1)} fill={bet!.up ? "var(--up)" : "var(--down)"} opacity="0.24" />
          <text x={zone.x + zone.w / 2} y={yw + 5} textAnchor="middle" fill={bet!.up ? "var(--up)" : "var(--down)"}>
            {bet!.up ? "▲ Up" : "▼ Down"}
          </text>
        </g>
      )}
      {zone && bet!.start > now && <line x1={zone.x} x2={zone.x} y1={top} y2={bot} stroke="var(--muted)" strokeDasharray="3 4" />}
      {zone && (
        <>
          <line x1={right} x2={right} y1={top} y2={bot} stroke="var(--ink)" strokeWidth="2" />
          <BellMark x={right} />
        </>
      )}

      <g clipPath={`url(#${id}p)`}>
        {line ? (
          <>
            {drawn.length > 1 && <path d={`${path}L${drawn[drawn.length - 1][0]} ${bot}L${drawn[0][0]} ${bot}Z`} fill={`url(#${id}f)`} />}
            <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : (
          seen.map((c) => {
            const col = c.c >= c.o ? "var(--up)" : "var(--down)";
            const mid = past(c.t + step / 2);
            const a = y(Math.max(c.o, c.c));
            return (
              <g key={c.t} fill={col} stroke={col}>
                <line x1={mid} x2={mid} y1={y(c.h)} y2={y(c.l)} strokeWidth={Math.min(1.6, body)} />
                <rect x={mid - body / 2} width={body} y={a} height={Math.max(1.5, y(Math.min(c.o, c.c)) - a)} rx={body > 6 ? 1.5 : 0} stroke="none" />
              </g>
            );
          })
        )}
        {decides && <path d={decides} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity={setting ? 0.5 : 1} />}
        {formed && <path d={formed} fill="none" stroke="var(--ink)" strokeWidth="3.4" strokeLinejoin="round" strokeLinecap="round" />}
        {marks.map((d, i) => (marks.length - 1 - i) % nth === 0 && <circle key={d.t} cx={x(d.t)} cy={y(d.p)} r={H < 220 ? 2.8 : 3.4} className="pc-dot" />)}
      </g>

      {/* Worth knowing before the fight, not once it runs. */}
      {note && bet && bet.start > now && (
        <g className="pc-set" transform={`translate(${W >= NARROW ? 8 : 14} ${top + 6})`}>
          <rect width="236" height="28" rx="9" className="on" />
          <text x="118" y="18.5" textAnchor="middle">
            {note}
          </text>
        </g>
      )}
      {setting && !note && (
        <g className="pc-set">
          <g transform={`translate(${Math.max(4, Math.min(X0, zone!.x) - 186)} ${top + 6})`}>
            <rect width="180" height="28" rx="9" className="on" />
            <text x="90" y="18.5" textAnchor="middle">
              Setting the opening price
            </text>
          </g>
        </g>
      )}
      {beat && zone && (
        <g key={beat.locked ? "locked" : "moving"} className={beat.locked ? "pc-beat locked" : "pc-beat"}>
          <line x1={zone.x} x2={right} y1={yb} y2={yb} />
          {/* A handle on the opening bell: this line still slides with the price. */}
          <g transform={`translate(${zone.x} ${yb})`}>
            <circle r={beat.locked ? 5 : 10} />
            {!beat.locked && <path d="M0 -5.6V5.6M-3 -3L0 -6L3 -3M-3 3L0 6L3 3" />}
          </g>
          <Tag y={tagB} W={W} R={R} s={formatUsd(base)} bg="var(--ink)" fg="#000" />
        </g>
      )}
      <line x1={beat ? Math.max(0, X0 - slot) : 0} x2={right} y1={yp} y2={yp} stroke={rise ? "var(--up)" : "var(--down)"} strokeDasharray="2 3" strokeWidth="1.4" />
      <Tag y={tagP} W={W} R={R} s={formatUsd(price)} bg={rise ? "var(--up)" : "var(--down-btn)"} fg={rise ? "#03140a" : "#fff"} />

      {at && (
        <g className="pc-cross">
          <line x1={cx} x2={cx} y1={top} y2={bot} />
          <line x1="0" x2={right} y1={at.y} y2={at.y} />
          <Tag y={at.y} W={W} R={R} s={formatUsd(value(at.y))} bg="var(--brand)" fg="var(--on-brand)" />
          <g transform={`translate(${Math.max(26, Math.min(right - 26, cx))} ${H - 12})`}>
            <rect x="-26" y="-11" width="52" height="22" rx="6" fill="var(--brand)" />
            <text textAnchor="middle" y="4.5" className="pc-t" style={{ fill: "var(--on-brand)" }}>
              {hhmm(when)}
            </text>
          </g>
          {hit && (
            <text x={6} y={12} className="pc-t hot">
              ${formatUsd(hit.p)}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

const Tag = ({ y, W, R, s, bg, fg }: { y: number; W: number; R: number; s: string; bg: string; fg: string }) => (
  <g transform={`translate(${W - R + 2} ${y})`}>
    <rect y="-12" width={R - 10} height="24" rx="7" fill={bg} />
    <text x={(R - 10) / 2} y="4.8" textAnchor="middle" className="pc-t" style={{ fill: fg, fontWeight: 700 }}>
      {s}
    </text>
  </g>
);

/** What was drawn nearest to a time: `t` is where its middle stands, `at` the time to say. */
function nearest(t: number, rows: Candle[], dots: Dot[], step: number): { t: number; at: number; p: number } | null {
  const all = rows.length ? rows.map((c) => ({ t: c.t + step / 2, at: c.t, p: c.c })) : dots.map((d) => ({ t: d.t, at: d.t, p: d.p }));
  let best: (typeof all)[number] | null = null;
  for (const c of all) if (!best || Math.abs(c.t - t) < Math.abs(best.t - t)) best = c;
  return best;
}
