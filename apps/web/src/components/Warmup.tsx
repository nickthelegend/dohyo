/**
 * The ring over a chart, before there is a fight: you, your rival and the pot, pushing by what your two calls would have
 * made over the last five minutes. Another coin, the other side or a higher stake shows there at once. It decides nothing.
 */
import { useEffect, useRef } from "react";
import type { Wrestler } from "../fighters";
import { useNow } from "../lib/hooks";
import { pct } from "../lib/live";
import { useCandles, useQuote } from "../lib/prices";
import { leadIn } from "../bout/facts";
import { Ring, type RingHandle } from "../bout/Ring";
import { CoinToken } from "./ui";
import "../warmup.css";

export interface Call {
  sym: string;
  up: boolean;
}
/** % since five minutes ago, as it counts for this call. Null while nobody knows. */
function useLastFive({ sym, up }: Call): number | null {
  const now = useNow();
  const rows = useCandles(sym, "15m");
  const { price, dots } = useQuote(sym);
  let then: number | undefined;
  for (const r of rows) if (r.t + 60 <= now - 300) then = r.c;
  // Without a live line there is one price every five minutes.
  then ??= rows.length ? undefined : dots[dots.length - 2]?.p;
  return price === null || !then ? null : (price / then - 1) * 100 * (up ? 1 : -1);
}

export function Warmup({ me, rival, name, a, b, pot }: { me: Wrestler; /** Null while the corner is open. */ rival: Wrestler | null; name: string; a: Call; b: Call | null; pot: number }) {
  const ring = useRef<RingHandle>(null);
  const mine = useLastFive(a);
  const theirs = useLastFive(b ?? a);
  const on = !!rival && !!b && mine !== null && theirs !== null;
  const lead = on ? leadIn(mine, theirs, null) : 0;
  useEffect(() => ring.current?.score(lead, 0), [lead, on]);
  // Your wrestler answers when you change your mind.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    ring.current?.cheer("a", 3);
  }, [a.up, a.sym]);
  const tag = (side: "a" | "b", who: string, c: Call | null, move: number | null) => (
    <span className={`wu-tag ${side}`} data-lead={(on && (side === "a" ? lead > 0.04 : lead < -0.04)) || undefined}>
      {c ? <CoinToken sym={c.sym} size={40} /> : <i className="wu-none">?</i>}
      <span>
        <small>{who}</small>
        <b>{c ? <span key={`${c.up}`} className={`wu-flip ${c.up ? "up" : "down"}`}>{`${c.up ? "▲ up" : "▼ down"}`}</span> : "Any coin"}</b>
      </span>
      {on && <b className="num">{pct(move)}</b>}
    </span>
  );
  return (
    <section className="warmup" aria-label={`You against ${name}`}>
      <Ring ref={ring} quiet a={me} b={rival} phase={on ? "live" : "rest"} pace={0.4} leads={{ a: "", b: "" }} label={`You against ${name}. The winner gets ${pot} XLM.`}>
        <span className="wu-sky" />
      </Ring>
      {tag("a", "You", a, mine)}
      {tag("b", name, b, theirs)}
      <span className="wu-pot">
        <CoinToken sym="XLM" size={30} />
        <b key={pot} className="num">
          {pot} XLM
        </b>
      </span>
      {on && <small className="wu-last">Last 5 min</small>}
    </section>
  );
}
