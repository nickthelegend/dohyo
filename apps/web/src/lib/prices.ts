/**
 * One coin's price, for the chart beside every Up and Down.
 *
 * Two sources, never mixed up: Coinbase's public candles and trades show what happens now; Reflector's five-minute
 * prices decide. Gold and currencies aren't on Coinbase, and Coinbase can be down or blocked: then the chart has
 * Reflector's points and nothing drawn between them that didn't happen.
 */
import { useEffect, useMemo, useReducer, useSyncExternalStore } from "react";
import { RESOLUTION, market, priceToNumber, type Still } from "@dohyo/sdk";
import { agon } from "./arena";
import { aliveAt, average, candles, join, product, trailing, useTick, useTicks, watchedMinutes, type Candle } from "./live";
import { useNow } from "./hooks";
import { offerOf, type Offer } from "./offer";
import { api } from "./server";
import { useOffline } from "./connection";
import { offlineSince, onReturn } from "./wake";
import { roundLine } from "./royale";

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
  private off?: () => void;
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
      this.off = onReturn(this.run);
    }
    return () => {
      this.subs.delete(f);
      if (this.subs.size) return;
      clearInterval(this.timer);
      this.off?.();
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
export interface Now {
  price: number;
  /** % over a day. */
  move: number | null;
  /** The day so far, oldest first, up to `price`. */
  day: number[];
}
/**
 * Several coins at once, for buttons and lists: the live price and its day, by the same sources as a chart's headline
 * (`useQuote`), so one coin never shows two prices. One read of Reflector answers for a whole feed.
 */
export function useNowPrices(symbols: readonly string[]): Record<string, Now | undefined> {
  const crypto = useShared(symbols.some((s) => market(s).feed === 0) ? boards[0] : null);
  const fx = useShared(symbols.some((s) => market(s).feed === 1) ? boards[1] : null);
  const live = useTicks(symbols);
  return Object.fromEntries(
    symbols.map((s) => {
      const dots = (market(s).feed ? fx : crypto).value?.get(s) ?? none;
      const price = live[s] ?? dots[dots.length - 1]?.p;
      return [s, price === undefined ? undefined : { price, move: change(dots, price), day: [...dots.map((d) => d.p), price] }];
    }),
  );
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
  old?: boolean;
  dots: Dot[];
  error?: string;
}
export function useQuote(symbol: string): Quote {
  const p = product(symbol);
  const now = useNow();
  const tick = useTick(symbol);
  const rows = useShared(p ? book(p, 60) : null);
  const { dots, error } = useDots(symbol);
  const offline = useOffline();
  return useMemo(() => {
    const row = rows.value?.[rows.value.length - 1];
    const dot = dots[dots.length - 1];
    // Trades alone draw no chart: while the candles can't be had, Reflector's points are the picture, and its price goes with them.
    const ticking = !!p && !!tick && now - aliveAt(p) < 30 && !(rows.error && !rows.value);
    // A quiet minute has no candle, so the last one can be some minutes old while the exchange is fine.
    const polled = !!row && !rows.error && now - row.t < 600;
    if (offline || (rows.error && rows.value && !ticking)) {
      const price = tick?.price ?? row?.c ?? dot?.p ?? null;
      return { symbol, price, at: tick?.at ?? row?.t ?? dot?.t ?? 0, move: change(dots, price ?? undefined),
        live: false, old: true, down: !!p && !rows.value, dots, error };
    }
    if (ticking || polled) {
      const price = ticking ? tick.price : row!.c;
      return { symbol, price, at: ticking ? aliveAt(p!) : Math.min(now, row!.t + 60), move: change(dots, price), live: true, down: false, dots };
    }
    const lost = !!p && (!!rows.error || (!!rows.value && !polled));
    return { symbol, price: dot?.p ?? null, at: dot?.t ?? 0, move: change(dots), live: false, down: lost, dots, error };
  }, [symbol, p, tick, rows, dots, error, now, offline]);
}
/** The candles of one range, up to the last trade. Empty without a live line. */
export function useCandles(symbol: string, range: Range): Candle[] {
  const p = product(symbol);
  const step = STEP[range];
  const rows = useShared(p ? book(p, step) : null);
  const tick = useTick(symbol);
  return useMemo(() => (p && rows.value ? join(rows.value, watchedMinutes(p), step) : []), [p, rows, step, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Coinbase answers, but not with this range. */
export function useNoCandles(symbol: string, range: Range): boolean {
  const p = product(symbol);
  const rows = useShared(p ? book(p, STEP[range]) : null);
  return !!rows.error && !rows.value;
}

/* ---- the price that decides ---- */
export interface Decider {
  /** Reflector's line: through every price it published, and between them the exchange's average of five minutes. */
  line: Dot[];
  /** What the price has to end above or below. It moves until its bell, and Reflector's own price fixes it. */
  beat: { p: number; locked: boolean } | null;
  /** The five minutes before the opening bell are running: their average so far, ending at now. */
  forming?: Dot[];
}
export function useDecider(symbol: string, range: Range, start?: number): Decider {
  const p = product(symbol);
  const q = useQuote(symbol);
  const rows = useCandles(symbol, "1h");
  const now = useNow();
  return useMemo(() => {
    const { dots, price } = q;
    const from = now - SPAN[range];
    const own = start ? dots.find((d) => d.t === start) : undefined;
    if (!p || q.down || !rows.length || price === null)
      return { line: dots.filter((d) => d.t >= from), beat: !start ? null : own ? { p: own.p, locked: true } : dots.length ? { p: dots[dots.length - 1].p, locked: false } : null };
    // One exchange's average sits a little beside all of them together. Each published price says by how much.
    const off = dots.flatMap((d) => {
      const v = d.t - 300 >= rows[0].t && d.t <= now ? trailing(rows, d.t) : null;
      return v ? [{ t: d.t, k: d.p / v }] : [];
    });
    const k = (t: number) => {
      const i = off.findIndex((o) => o.t >= t);
      if (i <= 0) return (i < 0 ? off[off.length - 1] : off[0])?.k ?? 1;
      const [a, b] = [off[i - 1], off[i]];
      return a.k + (b.k - a.k) * ((t - a.t) / (b.t - a.t));
    };
    const setting = !!start && now < start && now > start - 300;
    const line: Dot[] = [];
    const covered = rows[0].t + 300;
    for (const d of dots) if (d.t >= from && d.t < covered) line.push(d);
    for (let t = Math.ceil(Math.max(from, covered) / 60) * 60; t < (setting ? start! - 299 : now); t += 60) {
      const v = trailing(rows, t);
      if (v) line.push({ t, p: v * k(t) });
    }
    const v = trailing(rows, now);
    if (v && !setting) line.push({ t: now, p: v * k(now) });
    if (!start) return { line, beat: null };
    if (own) return { line, beat: { p: own.p, locked: true } };
    if (now >= start) return { line, beat: { p: (trailing(rows, start) ?? price) * k(start), locked: false } };
    // Still open: the part of its five minutes that has passed, and the price now for the rest.
    const since = start - 300;
    const seen = now > since ? average(rows, since, now) : null;
    const share = seen ? (now - since) / 300 : 0;
    const beat = { p: ((seen ?? 0) * share + price * (1 - share)) * k(now), locked: false };
    if (!setting) return { line, beat };
    const forming: Dot[] = [];
    for (let t = since + 20; t < now; t += 20) {
      const m = average(rows, since, t);
      if (m) forming.push({ t, p: m * k(t) });
    }
    if (seen) forming.push({ t: now, p: seen * k(now) });
    return { line, beat, forming };
  }, [p, q, rows, now, range, start]);
}
export const stepOf = (range: Range) => STEP[range];
export { hhmm } from "./hooks";

/* ---- What may be picked (offer.ts) ---- */
const measured = new Shared<Still | null>(async () => {
  const s = await api.get<Still | null>("/still");
  return s && typeof s.at === "number" && Array.isArray(s.not) ? s : null;
}, 300_000);
export const useOffer = (): Offer => offerOf(useShared(measured).value, useNow());

/** A variable number of markets, subscribed to the same minute books and socket as PriceChart. */
export function useRoundPrices(symbols: string[], start: number, now: number) {
  const key = [...new Set(symbols)].join();
  const markets = useMemo(() => key ? key.split(",").map((symbol) => {
    const p = product(symbol);
    return { symbol, p, source: p ? book(p, 60) : null };
  }) : [], [key]);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = markets.map(({ source }) => source?.subscribe(refresh));
    return () => off.forEach((stop) => stop?.());
  }, [markets]);
  const ticks = useTicks(symbols);
  const offline = useOffline();
  return markets.map(({ symbol, p, source }) => {
    const state = source?.get();
    const rows = p && state?.value ? join(state.value, watchedMinutes(p)) : [];
    const old = offline || (!ticks[symbol] && (!!state?.error || now - (rows.at(-1)?.t ?? now) > 120));
    const at = offlineSince() ?? (old ? Math.min(now, (rows.at(-1)?.t ?? 0) + 60) : now);
    const points = roundLine(rows, start, at);
    return { symbol, points, move: points.at(-1)?.v ?? null, old };
  });
}
