/** The live board under every practice game: a coin's own trades running into the space where you play. */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useSize } from "../lib/hooks";
import { lastOf, type Trail } from "./feed";
import { priceAt } from "./ticks";

/** Redraws with the screen, thirty times a second at most, and only while `on`. */
export function useFrame(on = true): number {
  const [now, set] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!on) return;
    let id = 0;
    let last = 0;
    const step = (ms: number) => {
      if (ms - last > 31) {
        last = ms;
        set(Date.now() / 1000);
      }
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [on]);
  return now;
}

/** From moments and prices to the board's pixels, and back. */
export interface Scale {
  now: number;
  price: number;
  W: number;
  H: number;
  x: (t: number) => number;
  y: (p: number) => number;
  t: (x: number) => number;
  p: (y: number) => number;
}
export interface Hold {
  /** The price in the middle of the board, and how far it reaches up and down from there, as a fraction. */
  mid: number;
  reach: number;
}
interface Props {
  feed: Trail;
  /** Seconds behind and ahead of now. */
  back: number;
  ahead: number;
  /** The moment "now" stood at when the round began: the window stops there and the price runs through it. */
  from?: number;
  /** Keeps the board still while a round runs. Without it the board follows the price. */
  hold?: Hold | null;
  /** Follows up and down even while held, for boards without edges. */
  follow?: boolean;
  /** How far the board reaches when it isn't held, in usual moves over `ahead`. */
  spread?: number;
  under?: (s: Scale) => ReactNode;
  over?: (s: Scale) => ReactNode;
  onDown?: (s: Scale, x: number, y: number) => void;
  onMove?: (s: Scale, x: number, y: number) => void;
  onUp?: (s: Scale) => void;
  label: string;
}
export const reachOf = (f: Trail, secs: number, spread = 2.6) => Math.max(f.sigma * Math.sqrt(secs) * spread, 2e-5);

export function Board({ feed, back, ahead, from, hold, follow, spread = 2.6, under, over, onDown, onMove, onUp, label }: Props) {
  const [box, W, H] = useSize();
  const now = useFrame();
  const eased = useRef<{ of: string; mid: number } | null>(null);
  const price = lastOf(feed);
  if (price && (eased.current?.of !== feed.symbol || !eased.current.mid)) eased.current = { of: feed.symbol, mid: price };
  // The camera glides after the price, or a big trade would make the whole board jump.
  if (eased.current && price) eased.current.mid += (price - eased.current.mid) * 0.06;
  const mid = hold && !follow ? hold.mid : (eased.current?.mid ?? price);
  const reach = hold?.reach ?? reachOf(feed, ahead + back / 3, spread);
  const zero = from ?? now;
  const s: Scale = {
    now,
    price,
    W,
    H,
    x: (t) => ((t - zero + back) / (back + ahead)) * W,
    y: (p) => H / 2 - ((p / mid - 1) / reach) * (H / 2 - 14),
    t: (x) => zero - back + (x / W) * (back + ahead),
    p: (y) => mid * (1 + ((H / 2 - y) / (H / 2 - 14)) * reach),
  };
  const at = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const first = priceAt(feed.pts, zero - back);
  const pts = first ? [{ t: zero - back, p: first }, ...feed.pts.filter((x) => x.t > zero - back), { t: now, p: price }] : [];
  // A price holds until the next trade, so the line goes in steps, not slopes.
  const line = pts.map((x, i) => (i ? `L${s.x(x.t).toFixed(1)} ${s.y(pts[i - 1].p).toFixed(1)}L${s.x(x.t).toFixed(1)} ${s.y(x.p).toFixed(1)}` : `M${s.x(x.t).toFixed(1)} ${s.y(x.p).toFixed(1)}`)).join("");
  return (
    <div
      ref={box}
      className="board"
      role="img"
      aria-label={label}
      style={onMove ? { touchAction: "none" } : undefined}
      onPointerDown={onDown && ((e) => (e.currentTarget.setPointerCapture(e.pointerId), onDown(s, ...at(e))))}
      onPointerMove={onMove && ((e) => e.buttons > 0 && onMove(s, ...at(e)))}
      onPointerUp={onUp && (() => onUp(s))}
    >
      {W > 0 && H > 0 && feed.ready && (
        <svg width={W} height={H} aria-hidden="true">
          {under?.(s)}
          <path d={`${line}V${H}H0Z`} className="board-fill" />
          <path d={line} className="board-line" />
          <circle cx={s.x(now)} cy={s.y(price)} r="11" className="board-halo" />
          <circle cx={s.x(now)} cy={s.y(price)} r="5.5" className="board-dot" />
          {over?.(s)}
        </svg>
      )}
      {!feed.ready && (feed.error ? <span className="board-err">{feed.error}</span> : <span className="spinner big" role="status" aria-label="Loading the price" />)}
    </div>
  );
}
