/**
 * The ring over a chart, before there is a fight: you, your rival and the pot, pushing by what your two calls would have
 * made over the last five minutes. Another coin, the other side or a higher stake shows there at once. It decides nothing.
 */
import { useEffect, useRef } from "react";
import { stroopsToXlm } from "@dohyo/sdk";
import { wrestler, type Wrestler } from "../fighters";
import { useNow } from "../lib/hooks";
import { pct } from "../lib/live";
import { useCandles, useQuote } from "../lib/prices";
import { leadIn } from "../bout/facts";
import { Ring, type RingHandle } from "../bout/Ring";
import { CoinToken } from "./ui";
import "../warmup.css";

export interface Call {
  sym: string;
  /** Left out where nobody picks a side. */
  up?: boolean;
}
/** % since five minutes ago, as it counts for this call. Null while nobody knows. */
export function useLastFive({ sym, up = true }: Call): number | null {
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
  const on = !!rival && !!b && a.up !== undefined && mine !== null && theirs !== null;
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
        <b>{c && c.up === undefined ? c.sym : c ? <span key={`${c.up}`} className={`wu-flip ${c.up ? "up" : "down"}`}>{`${c.up ? "▲ up" : "▼ down"}`}</span> : "Any coin"}</b>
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

const [UPS, DOWNS] = [wrestler("taku", ""), wrestler("leo", "-white")];
/** The same ring over a room: everybody who says up against everybody who says down, by what they put in, for the whole pool. */
export function Crowd({ up, down }: { /** In stroops. Left out where it isn't about one round. */ up?: bigint; down?: bigint }) {
  const ring = useRef<RingHandle>(null);
  const all = (up ?? 0n) + (down ?? 0n);
  const lead = all ? (Number((up ?? 0n) - (down ?? 0n)) / Number(all)) * 0.8 : 0;
  useEffect(() => ring.current?.score(lead, 0), [lead]);
  const team = (side: "a" | "b", isUp: boolean, pool?: bigint) => (
    <span className={`wu-tag team ${side}`} data-lead={(isUp ? lead > 0 : lead < 0) || undefined}>
      <span>
        <small>{pool ? `${stroopsToXlm(pool, 0)} XLM` : "Team"}</small>
        <b className={`wu-flip ${isUp ? "up" : "down"}`}>{isUp ? "▲ up" : "▼ down"}</b>
      </span>
    </span>
  );
  return (
    <section className="warmup" aria-label="Team up against team down">
      <Ring ref={ring} quiet a={UPS} b={DOWNS} phase="live" pace={0.4} leads={{ a: "", b: "" }} label="Team up against team down. The winners split the pot.">
        <span className="wu-sky" />
      </Ring>
      {team("a", true, up)}
      {team("b", false, down)}
      <span className="wu-pot">
        <CoinToken sym="XLM" size={30} />
        <b className="num">Winners split {all ? `${stroopsToXlm(all, 0)} XLM` : "the pot"}</b>
      </span>
    </section>
  );
}
