/**
 * One coin's price, for the chart beside every Up and Down.
 *
 * Two sources, never mixed up: Coinbase's public candles and trades show what happens now; Reflector's five-minute
 * prices decide. Gold and currencies aren't on Coinbase, and Coinbase can be down or blocked: then the chart has
 * Reflector's points and nothing drawn between them that didn't happen.
 */
import { useMemo, useSyncExternalStore } from "react";
import { RESOLUTION, market, priceToNumber } from "@agon/sdk";
import { agon } from "./arena";
import { aliveAt, candles, product, useTick, watchedMinutes, type Candle } from "./live";
import { useNow } from "./hooks";

export type Range = "15m" | "1h" | "1d";
export const SPAN: Record<Range, number> = { "15m": 900, "1h": 3_600, "1d": 86_400 };
const STEP = { "15m": 60, "1h": 60, "1d": 900 } as const;

/* ---- one loader per question, shared by every chart that asks it ---- */
interface State<T> {
  value?: T;
  error?: string;
}
class Shared<T> {
  private state: State<T> = {};
  private subs = new Set<() => void>();
  private timer?: ReturnType<typeof setInterval>;
  constructor(
    private load: (was?: T) => Promise<T>,
    private every: number,
  ) {}
  private set(s: State<T>) {
    this.state = s;
    for (const f of this.subs) f();
  }
  private run = () =>
    void this.load(this.state.value).then(
      (value) => this.set({ value }),
      (e: unknown) => this.set({ value: this.state.value, error: e instanceof Error ? e.message : String(e) }),
    );
  subscribe = (f: () => void) => {
    this.subs.add(f);
    if (this.subs.size === 1) {
      this.run();
      this.timer = setInterval(this.run, this.every);
    }
    return () => {
      this.subs.delete(f);
      if (!this.subs.size) clearInterval(this.timer);
    };
  };
  get = () => this.state;
}
const nothing: State<never> = {};
const idle = { subscribe: () => () => undefined, get: () => nothing };
const useShared = <T,>(s: Shared<T> | null): State<T> => useSyncExternalStore((s ?? idle).subscribe, (s ?? idle).get);

/* ---- Coinbase ---- */
const books = new Map<string, Shared<Candle[]>>();
function book(p: string, step: 60 | 900) {
  const key = `${p}:${step}`;
  let b = books.get(key);
  if (!b) {
    const reach = step === 60 ? SPAN["1h"] + 600 : SPAN["1d"] + 1_800;
    b = new Shared(() => candles(p, Math.floor(Date.now() / 1000) - reach, Math.floor(Date.now() / 1000), step), step === 60 ? 20_000 : 60_000);
    books.set(key, b);
  }
  return b;
}
/** The exchange's candles with the trades this page has seen since. */
function join(rows: Candle[], minutes: readonly Candle[], step: number): Candle[] {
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

/* ---- Reflector ---- */
export interface Dot {
  t: number;
  p: number;
}
/** Its last day. The crypto feed is only needed to the half hour before the last two; the other one is the chart. */
const boards = [0, 1].map(
  (feed) =>
    new Shared<Map<string, Dot[]>>(async (was) => {
      const last = Math.floor(Date.now() / 1000 / RESOLUTION) * RESOLUTION;
      const known = Math.max(0, ...[...(was?.values() ?? [])].map((l) => l[l.length - 1]?.t ?? 0));
      const times: number[] = [];
      for (let t = last; t > Math.max(known, last - SPAN["1d"]); t -= RESOLUTION) if (feed === 1 || t > last - 7_200 || t % 1_800 === 0) times.push(t);
      if (!times.length) return was!;
      const got = await agon.oracle.board(feed, times);
      if (was && !got.size) return was;
      const out = new Map(was);
      for (const [s, l] of got) out.set(s, [...(was?.get(s) ?? []).filter((d) => d.t > last - SPAN["1d"]), ...l.map((x) => ({ t: Number(x.timestamp), p: priceToNumber(x.price) }))]);
      return out;
    }, 20_000),
);
const none: Dot[] = [];
export function useDots(symbol: string): { dots: Dot[]; error?: string } {
  const b = useShared(boards[market(symbol).feed]);
  return { dots: b.value?.get(symbol) ?? none, error: b.error };
}
const change = (dots: Dot[], price?: number) => (dots.length > 1 ? ((price ?? dots[dots.length - 1].p) / dots[0].p - 1) * 100 : null);
/** What each coin did in a day, by Reflector. One read answers for a whole feed. */
export function useMoves(symbols: readonly string[]): Record<string, number | null> {
  const crypto = useShared(symbols.some((s) => market(s).feed === 0) ? boards[0] : null);
  const fx = useShared(symbols.some((s) => market(s).feed === 1) ? boards[1] : null);
  return Object.fromEntries(symbols.map((s) => [s, change((market(s).feed ? fx : crypto).value?.get(s) ?? none)]));
}

/* ---- both, as a chart wants them ---- */
export interface Quote {
  symbol: string;
  /** The newest price anyone published for it, and when it was last known to stand. */
  price: number | null;
  at: number;
  /** % over a day. */
  move: number | null;
  /** Trades are coming in. */
  live: boolean;
  /** It has a live line, but Coinbase isn't answering. */
  down: boolean;
  dots: Dot[];
  error?: string;
}
export function useQuote(symbol: string): Quote {
  const p = product(symbol);
  const now = useNow();
  const tick = useTick(symbol);
  const rows = useShared(p ? book(p, 60) : null);
  const { dots, error } = useDots(symbol);
  return useMemo(() => {
    const row = rows.value?.[rows.value.length - 1];
    const dot = dots[dots.length - 1];
    const ticking = !!p && !!tick && now - aliveAt(p) < 30;
    // A quiet minute has no candle, so the last one can be some minutes old while the exchange is fine.
    const polled = !!row && !rows.error && now - row.t < 600;
    if (ticking || polled) {
      const price = ticking ? tick.price : row!.c;
      return { symbol, price, at: ticking ? aliveAt(p!) : Math.min(now, row!.t + 60), move: change(dots, price), live: true, down: false, dots };
    }
    const lost = !!p && (!!rows.error || (!!rows.value && !polled));
    return { symbol, price: dot?.p ?? null, at: dot?.t ?? 0, move: change(dots), live: false, down: lost, dots, error };
  }, [symbol, p, tick, rows, dots, error, now]);
}
/** The candles of one range, up to the last trade. Empty without a live line. */
export function useCandles(symbol: string, range: Range): Candle[] {
  const p = product(symbol);
  const step = STEP[range];
  const rows = useShared(p ? book(p, step) : null);
  const tick = useTick(symbol);
  return useMemo(() => (p && rows.value ? join(rows.value, watchedMinutes(p), step) : []), [p, rows, step, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}
export const stepOf = (range: Range) => STEP[range];
/** Hours and minutes on the viewer's own clock. */
export const hhmm = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
