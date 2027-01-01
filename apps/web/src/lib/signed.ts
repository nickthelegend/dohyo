/**
 * The signed prices of the Live bout, as they come: every second what three exchanges show. They are the ones the contract
 * pays by, so the lines and the ring move by exactly what decides. One stream for the whole page, and a question for what
 * was before it or got lost on the way.
 */
import { useEffect, useMemo, useReducer, useState } from "react";
import { TICKS_EVERY, tickFromWire, type Tick, type TickWire } from "@dohyo/sdk";
import { SERVER, api } from "./server";
import { onReturn } from "./wake";

/** As long as the server keeps them, in seconds. */
const KEPT = 4_200;
/** This long without a new second: the prices are down, or the line is. */
export const QUIET = 6;
const ticks = new Map<number, Tick>();
let newest = 0;
/** Seconds to add to this computer's clock: what it is for the reporters. The quickest message knows best. */
let ahead: number | null = null;
const subs = new Set<() => void>();
const tell = () => {
  for (const f of subs) f();
};
function put(t: Tick) {
  ticks.set(t.at, t);
  if (t.at <= newest) return;
  newest = t.at;
  for (const at of ticks.keys()) if (at < newest - KEPT) ticks.delete(at);
}

let source: EventSource | null = null;
let again: ReturnType<typeof setTimeout> | undefined;
let tries = 0;
function open() {
  clearTimeout(again);
  if (source || !subs.size) return;
  const s = (source = new EventSource(`${SERVER}/live/ticks/stream`));
  s.onmessage = (e) => {
    tries = 0;
    const t = tickFromWire(JSON.parse(e.data as string) as TickWire);
    const late = t.at - Date.now() / 1000;
    // The first one may be a second old. A clock that is set while the page is open counts again after a while.
    ahead = ahead === null ? late : Math.max(late, ahead - 0.01);
    put(t);
    tell();
  };
  // The browser comes back by itself after a break, but not after a refusal.
  s.onerror = () => {
    if (s.readyState !== EventSource.CLOSED) return;
    close();
    again = setTimeout(open, Math.min(20_000, 1_000 * 2 ** tries++));
  };
}
function close() {
  source?.close();
  source = null;
  clearTimeout(again);
}
onReturn(() => {
  if (!subs.size || seconds() - newest < QUIET) return;
  close();
  open();
});
/** The time by the reporters' clock. */
export const seconds = () => Date.now() / 1000 + (ahead ?? 0);

function useStream(on: boolean) {
  const [n, redraw] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!on) return;
    subs.add(redraw);
    open();
    return () => {
      subs.delete(redraw);
      if (!subs.size) close();
    };
  }, [on]);
  return n;
}

/** The time four times a second, for a clock that counts one minute down. */
export function useSeconds(on = true): number {
  const [now, set] = useState(seconds);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => set(seconds()), 250);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** Asked for once more where a second is missing, and then it is taken for one that nobody signed. */
const ASKS = 3;
/** The signed seconds from `from` to `to`, oldest first. `live`: more of them are still to come. */
export function useSigned(from: number, to: number, live: boolean): Tick[] {
  const n = useStream(live);
  const [filled, done] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!from) return;
    let gone = false;
    let asked = 0;
    const fill = async () => {
      const until = Math.min(to, Math.floor(seconds()) - 1);
      let first = 0;
      for (let at = Math.ceil(from / TICKS_EVERY) * TICKS_EVERY; at <= until && !first; at += TICKS_EVERY) if (!ticks.has(at)) first = at;
      if (!first || asked >= ASKS) return;
      const got = await api.ticks(first, to).catch(() => null);
      if (gone) return;
      // A server that doesn't answer hasn't said that there are none.
      if (got) asked++, got.ticks.map(tickFromWire).forEach(put), done();
    };
    void fill();
    const t = setInterval(() => void fill(), 3_000);
    return () => ((gone = true), clearInterval(t));
  }, [from, to]);
  return useMemo(() => {
    const out: Tick[] = [];
    for (let at = Math.ceil(from / TICKS_EVERY) * TICKS_EVERY; from && at <= Math.min(to, newest); at += TICKS_EVERY) {
      const t = ticks.get(at);
      if (t) out.push(t);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, n, filled]);
}
