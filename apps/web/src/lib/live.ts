/**
 * What happens between Reflector's prices, for watching only.
 *
 * Reflector publishes one price every five minutes, the average of those five minutes, and the contracts settle on
 * those alone. To show a fight moving, the browser also reads Coinbase's public market data (no key): one-minute
 * candles for the path so far, ticks for right now, averaged the same way. It is never sent anywhere and never decides anything. Gold and currencies aren't
 * on it, so those fights show Reflector's two prices and no line in between.
 */
import { useEffect, useMemo, useState } from "react";
import { RESOLUTION, statusOf, type Clash, type Side } from "@agon/sdk";
import { clashEnd, phaseOf } from "./arena";
import { useNow, usePoll } from "./hooks";
import { onReturn } from "./wake";

const COINS = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX", "DOT", "LINK", "ATOM", "UNI"];
export function product(symbol: string): string | null {
  if (symbol === "MATIC") return "POL-USD";
  return COINS.includes(symbol) ? `${symbol}-USD` : null;
}

/* ---- one shared socket ---- */
export type Tick = { price: number; at: number };
export interface Candle {
  /** Its opening time, in seconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}
const last = new Map<string, Tick>();
/** When the exchange last said this coin's price still stands, by a trade or by a heartbeat. */
const alive = new Map<string, number>();
export const aliveAt = (p: string) => alive.get(p) ?? 0;
/** The minutes this page has watched itself, trade by trade: newer than any candle the exchange has finished. */
const watched = new Map<string, Candle[]>();
export const watchedMinutes = (p: string): readonly Candle[] => watched.get(p) ?? [];
function note(p: string, price: number, at: number) {
  const t = Math.floor(at / 60) * 60;
  const list = watched.get(p) ?? [];
  if (!list.length) watched.set(p, list);
  const c = list[list.length - 1];
  if (c?.t === t) Object.assign(c, { h: Math.max(c.h, price), l: Math.min(c.l, price), c: price });
  else if (!c || t > c.t) list.push({ t, o: price, h: price, l: price, c: price });
  if (list.length > 90) list.shift();
}
const listeners = new Map<string, Set<(t: Tick) => void>>();
let ws: WebSocket | null = null;
let retry = 0;
let heard = 0;
/** A socket can die without closing. Heartbeats come every second, so ten quiet seconds mean it is gone. */
let guard: ReturnType<typeof setInterval> | null = null;
const CHANNELS = ["ticker", "heartbeat"];

function open() {
  if (ws || !listeners.size) return;
  ws = new WebSocket("wss://ws-feed.exchange.coinbase.com");
  ws.onopen = () => {
    retry = 0;
    heard = Date.now();
    guard = setInterval(() => Date.now() - heard > 10_000 && ws?.close(), 5_000);
    ws?.send(JSON.stringify({ type: "subscribe", product_ids: [...listeners.keys()], channels: CHANNELS }));
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data as string) as { type: string; product_id?: string; price?: string; time?: string };
    heard = Date.now();
    if (m.product_id) alive.set(m.product_id, heard / 1000);
    if (m.type !== "ticker" || !m.product_id || !m.price) return;
    const t = { price: Number(m.price), at: Date.now() / 1000 };
    last.set(m.product_id, t);
    note(m.product_id, t.price, m.time ? Date.parse(m.time) / 1000 : t.at);
    for (const f of listeners.get(m.product_id) ?? []) f(t);
  };
  ws.onclose = () => {
    ws = null;
    if (guard) clearInterval(guard);
    if (listeners.size) setTimeout(open, Math.min(30_000, 1_000 * 2 ** retry++));
  };
}
// After a while away the old socket is usually dead without having said so. Saying goodbye to it takes ten seconds, so
// nobody waits for that.
onReturn(() => {
  if (!ws || Date.now() - heard < 3_000) return;
  const old = ws;
  old.onopen = old.onmessage = old.onclose = null;
  old.close();
  ws = null;
  retry = 0;
  if (guard) clearInterval(guard);
  open();
});
export function listen(p: string, f: (t: Tick) => void) {
  let set = listeners.get(p);
  if (!set) {
    listeners.set(p, (set = new Set()));
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "subscribe", product_ids: [p], channels: CHANNELS }));
  }
  set.add(f);
  open();
  return () => {
    set.delete(f);
    if (set.size) return;
    listeners.delete(p);
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "unsubscribe", product_ids: [p], channels: CHANNELS }));
    if (!listeners.size) ws?.close();
  };
}

/** The latest traded price of one coin, or null when there is no live line for it. */
export function useTick(symbol?: string): Tick | null {
  const p = symbol ? product(symbol) : null;
  // Kept with its coin: when the coin changes, the old coin's price must not be read as the new one's.
  const [got, setGot] = useState<{ p: string | null; tick: Tick | null }>({ p: null, tick: null });
  useEffect(() => {
    if (!p) return;
    // At most three updates a second: BTC can trade fifty times in one.
    let due: ReturnType<typeof setTimeout> | null = null;
    let next: Tick | null = null;
    const off = listen(p, (t) => {
      next = t;
      due ??= setTimeout(() => {
        due = null;
        setGot({ p, tick: next });
      }, 330);
    });
    return () => {
      off();
      if (due) clearTimeout(due);
    };
  }, [p]);
  return p ? (got.p === p ? got.tick : last.get(p) ?? null) : null;
}

/* ---- the path so far ---- */
export interface Pt {
  /** Seconds since the opening bell. */
  t: number;
  /** % move since the bell, flipped for a down call: the contract's own score rule. */
  v: number;
}

/** The exchange's own candles, oldest first. A minute without a trade has none. */
export async function candles(p: string, from: number, to: number, every: 60 | 300 | 900 = 60): Promise<Candle[]> {
  const iso = (s: number) => new Date(s * 1000).toISOString();
  const r = await fetch(`https://api.exchange.coinbase.com/products/${p}/candles?granularity=${every}&start=${iso(from)}&end=${iso(to)}`);
  if (!r.ok) throw new Error(`Coinbase answered ${r.status}`);
  // [time, low, high, open, close, volume], newest first
  return ((await r.json()) as number[][]).map(([t, l, h, o, c]) => ({ t, o, h, l, c })).reverse();
}

/** The exchange's candles with the trades this page has seen since. */
export function join(rows: readonly Candle[], minutes: readonly Candle[], step = 60): Candle[] {
  const out = rows.slice();
  for (const m of minutes) {
    const t = Math.floor(m.t / step) * step;
    const i = out.length - 1;
    if (i >= 0 && t < out[i].t) continue;
    if (i >= 0 && t === out[i].t) out[i] = { ...out[i], h: Math.max(out[i].h, m.h), l: Math.min(out[i].l, m.l), c: m.c };
    else out.push({ ...m, t });
  }
  return out;
}

/**
 * The average price between two moments. A coin's Reflector price is not the price at its time stamp but the average
 * of the five minutes before it (reflector-node, docs/how-it-works.md), so this is what a bell is worth.
 */
export function average(rows: readonly Candle[], from: number, to: number): number | null {
  let sum = 0;
  let secs = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const c = rows[i];
    if (c.t >= to) continue;
    if (c.t + 60 <= from) break;
    const s = Math.min(c.t + 60, to) - Math.max(c.t, from);
    sum += ((c.o + c.h + c.l + c.c) / 4) * s;
    secs += s;
  }
  return secs ? sum / secs : null;
}
/** What Reflector would publish at `t`, going by one exchange. */
export const trailing = (rows: readonly Candle[], t: number) => average(rows, t - RESOLUTION, t);

/* ---- every trade, for the two coins of the fight on screen ---- */
interface Trade {
  id: number;
  t: number;
  p: number;
}
/** The exchange's public trades, newest first, back to the moment `from` or to the trade `known`. */
async function trades(p: string, from: number, known = 0): Promise<Trade[] | null> {
  const out: Trade[] = [];
  let page = known ? `&before=${known}` : "";
  for (let i = 0; i < 12; i++) {
    const r = await fetch(`https://api.exchange.coinbase.com/products/${p}/trades?limit=1000${page}`);
    if (!r.ok) throw new Error(`Coinbase answered ${r.status}`);
    const rows = (await r.json()) as { trade_id: number; time: string; price: string }[];
    out.push(...rows.map((x) => ({ id: x.trade_id, t: Date.parse(x.time) / 1000, p: Number(x.price) })));
    if (rows.length < 1_000 || out[out.length - 1].t < from || out[out.length - 1].id <= known + 1) return out;
    page = `&after=${rows[rows.length - 1].trade_id}`;
  }
  // Too far back to be worth it: the minute candles draw that fight.
  return null;
}
const BEAT = 10;
/**
 * The five-minute average at any moment, from the trades: every ten seconds count the same, and a quiet stretch keeps
 * the last price. Over 63 bells this stood as close to Reflector as minute candles do. Counting by volume came a little
 * closer, but there one big trade on this one exchange makes the line leap, and Reflector reads many exchanges.
 */
function tape(list: readonly Trade[]) {
  const seen = new Map<number, Trade>();
  for (const x of list) seen.set(x.id, x);
  const beats = new Map<number, { sum: number; n: number }>();
  for (const x of seen.values()) {
    const k = Math.floor(x.t / BEAT);
    const b = beats.get(k);
    if (b) (b.sum += x.p), b.n++;
    else beats.set(k, { sum: x.p, n: 1 });
  }
  const first = Math.min(...beats.keys());
  const last = Math.max(...beats.keys());
  const price: number[] = [];
  const area = [0];
  for (let k = first; k <= last; k++) {
    const b = beats.get(k);
    price.push(b ? b.sum / b.n : price[price.length - 1]);
    area.push(area[area.length - 1] + price[price.length - 1] * BEAT);
  }
  const upTo = (t: number) => {
    const k = Math.min(price.length - 1, Math.max(0, Math.floor(t / BEAT) - first));
    return area[k] + price[k] * (t - (first + k) * BEAT);
  };
  return (t: number) => (upTo(t) - upTo(t - RESOLUTION)) / RESOLUTION;
}
type Tape = ReturnType<typeof tape>;
/** A fight's own tape, kept up to date while it runs. Null while it loads, and for a fight too long or too long ago. */
function useTape(p: string | null, start: number, end: number, on: boolean): Tape | null {
  const [got, setGot] = useState<{ key: string; at: Tape } | null>(null);
  const key = `${p}:${start}:${end}`;
  useEffect(() => {
    const s = () => Date.now() / 1000;
    if (!on || !p || end - start > 900 || s() < start || s() > end + 300) return;
    let gone = false;
    let list: Trade[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = async () => {
      try {
        const more = await trades(p, start - RESOLUTION, list[0]?.id);
        if (gone || !more || (!list.length && !more.length)) return;
        list = [...more, ...list];
        setGot({ key, at: tape(list) });
      } catch {
        // The candles stand in until the next try.
      }
      if (!gone && s() < end + 6) timer = setTimeout(step, 4_000);
    };
    void step();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [p, start, end, on, key]);
  return got?.key === key ? got.at : null;
}

/**
 * One corner's line from the opening bell, in the contract's scoring terms: how far Reflector's five-minute average has
 * moved since the bell. It starts at zero, and at the final bell it is the score.
 */
function useLine(side: Side | undefined, start: number, end: number, live: boolean, exact: Tape | null): Pt[] {
  const symbol = side?.market.symbol;
  const p = symbol ? product(symbol) : null;
  const over = Date.now() / 1000 >= end;
  const key = `${symbol}:${start}`;
  const past = usePoll(
    async () => ({ key, rows: p && Date.now() / 1000 > start ? await candles(p, start - 900, Math.min(end, Date.now() / 1000)) : [] }),
    [p, start, end, over],
    live ? 20_000 : 0,
  );
  const tick = useTick(live ? symbol : undefined);
  const now = useNow();
  return useMemo(() => {
    // The poll keeps its last answer while it loads; after a new bell that answer is the last fight's.
    if (!side || !p || past.data?.key !== key) return [];
    const rows = live ? join(past.data.rows, watchedMinutes(p)) : past.data.rows;
    const worth = exact ?? ((t: number) => trailing(rows, t));
    const base = worth(start);
    if (!base) return [];
    const until = Math.min(now, end) - start;
    const out: Pt[] = [];
    const add = (t: number) => {
      const v = worth(start + t);
      if (v) out.push({ t, v: (v / base - 1) * 100 * (side.up ? 1 : -1) });
    };
    const step = (end - start) / 60;
    for (let t = 0; t < until - 0.5; t += step) add(t);
    if (until >= 0) add(until);
    return out;
    // `tick` stands for the minutes it was just added to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side?.up, p, key, past.data, exact, start, end, live, tick, live && now]);
}
/** The line brought to the number that counts: the exchange's own average is a few hundredths of a percent off it. */
export function settleLine(pts: Pt[], span: number, score: number): Pt[] {
  const last = pts[pts.length - 1];
  if (!last || last.t <= 0) return [{ t: 0, v: 0 }, { t: span, v: score }];
  return [...pts.filter((p) => p.t < span).map((p) => ({ t: p.t, v: p.v + (score - last.v) * (p.t / span) })), { t: span, v: score }];
}

export interface Race {
  a: Pt[];
  b: Pt[];
  /** Each corner's score now: the contract's once it has settled, the live line's until then. */
  aNow: number | null;
  bNow: number | null;
  final: boolean;
  /** Seconds the fight lasts. */
  span: number;
  /** Whether a live line exists for both corners. */
  line: boolean;
}

/** Everything needed to draw a clash as a race, live or long over. `fine` reads every trade, for the fight's own page. */
export function useRace(c: Clash | undefined, now: number, fine = false): Race {
  const ph = c ? phaseOf(c, now) : "open";
  const start = c ? Number(c.start_ts) : 0;
  const end = c ? clashEnd(c) : 0;
  const live = ph === "live" || ph === "settling" || (ph === "waiting" && start - now < 5);
  const known = c && (!c.b_open || c.joiner);
  const [pa, pb] = [c ? product(c.a.market.symbol) : null, known ? product(c.b.market.symbol) : null];
  const ta = useTape(pa, start, end, fine);
  const other = useTape(pb === pa ? null : pb, start, end, fine);
  const tb = pb === pa ? ta : other;
  // Both corners by the same measure: the trades of both, or the candles of both.
  const both = !!ta && !!tb;
  const a = useLine(c?.a, start, end, live, both ? ta : null);
  const b = useLine(known ? c.b : undefined, start, end, live, both ? tb : null);
  const st = c ? statusOf(c.status) : "Open";
  const final = !!c && (st === "Settled" || st === "Refunded") && !c.stale;
  const span = c ? c.rounds * RESOLUTION : RESOLUTION;
  // a_score and b_score are the % move scaled by 1e9.
  const as = final ? Number(c.a_score) / 1e7 : null;
  const bs = final ? Number(c.b_score) / 1e7 : null;
  return {
    a: as === null ? a : settleLine(a, span, as),
    b: bs === null ? b : settleLine(b, span, bs),
    aNow: as ?? a[a.length - 1]?.v ?? null,
    bNow: bs ?? b[b.length - 1]?.v ?? null,
    final,
    span,
    line: !!c && !!product(c.a.market.symbol) && !!(known && product(c.b.market.symbol)),
  };
}

export const pct = (m: number | null) => (m === null ? "–" : `${m >= 0 ? "+" : "−"}${Math.abs(m).toFixed(3)}%`);
