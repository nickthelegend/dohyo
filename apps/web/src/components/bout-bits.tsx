/** Small parts of the Live bout that more than one page shows. */
import { statusOf, type LiveBout } from "@dohyo/sdk";
import { kindOfAll } from "../lib/demo";
import { livePath } from "../lib/useLive";
import { xlmOf } from "./BoutStage";
import { KindTag, bare, nameOf, useNames } from "./common";
import { ago } from "./clash-bits";
import { MLink, reveal, usePress } from "./motion";
import { Avatar, CoinToken } from "./ui";

/** One bout in a line, as every other fight. */
export function LiveRow({ b, now, i = 0, tag = true }: { b: LiveBout; now: number; i?: number; tag?: boolean }) {
  const press = usePress();
  const names = useNames();
  const st = statusOf(b.status);
  const won = st === "Won";
  const [first, second] = won && b.winner !== b.a ? [b.b, b.a] : [b.a, b.b];
  const [c1, c2] = first === b.a ? [b.a_coin, b.b_coin] : [b.b_coin, b.a_coin];
  const kind = kindOfAll([b.a, b.b]);
  const name = (a?: string) => bare(nameOf(names, a));
  return (
    <MLink {...press} {...reveal(i)} to={livePath(b)} className={`fight-row ${won ? "is-won" : ""}`} aria-label={`Live bout, ${b.a_coin}${b.b_coin ? ` against ${b.b_coin}` : ""}`}>
      <span className="fr-faces" aria-hidden="true">
        <Avatar address={first} size={48} />
        {second ? <Avatar address={second} size={36} /> : <span className="fr-seat" />}
      </span>
      <span className="fr-who">
        <b className="lines-2">
          {name(first)} <i>{won ? "beat" : "vs"}</i> {second ? name(second) : "open seat"}
        </b>
        <span className="fr-sub">
          {c1 && <CoinToken sym={c1} size={18} />}
          {c2 && <CoinToken sym={c2} size={18} />}
          {st === "Open" ? "open" : st === "Matched" ? "live" : ago(Number(b.over_at), now).replace(" ago", "")}
          {tag && kind ? <span className="chip-tag">{kind}</span> : tag ? <KindTag a={[first, second].find((a) => a && kindOfAll([a]))} /> : null}
        </span>
      </span>
      <span className={`fr-sum num ${won ? "gold" : ""}`}>
        {xlmOf(b.stake * 2n)} <i>XLM pot</i>
      </span>
    </MLink>
  );
}

export function LiveRows({ list, now, title, max = 3 }: { list: LiveBout[]; now: number; title: string; max?: number }) {
  if (!list.length) return null;
  const shown = list.slice(0, max);
  const one = kindOfAll(shown.flatMap((b) => [b.a, b.b]));
  return (
    <section className="fights">
      <div className="fights-h">
        <h2>{title}</h2>
        {one && <span className="chip-tag">{one}</span>}
      </div>
      <div className="fights-in wide">
        {shown.map((b, i) => (
          <LiveRow key={livePath(b)} b={b} now={now} i={i} tag={!one} />
        ))}
      </div>
    </section>
  );
}
