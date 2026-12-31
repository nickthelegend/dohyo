/** Clash pieces shared by Home, the lobby, the landing and a profile: one fight as a row, and a list of them. */
import { useState } from "react";
import { RESOLUTION, closesAt, personUntil, statusOf, stroopsToXlm, type Clash, type Royale, type Side } from "@dohyo/sdk";
import { clock } from "../lib/hooks";
import { clashEnd, phaseOf } from "../lib/arena";
import { wantKind } from "../lib/register";
import { kindOfAll } from "../lib/demo";
import { isLate } from "../lib/late";
import { KindTag, bare, useHouse, useNames, nameOf } from "./common";
import { botComes, botsSit } from "../lib/corner";
import { Avatar, CoinToken, LiveDot } from "./ui";
import { MLink, reveal, useGlide, usePress } from "./motion";

export function ago(sec: number, now: number) {
  const s = Math.max(0, now - sec);
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
}

export function SideText({ s }: { s: Side }) {
  return (
    <span className="side-text">
      {s.market.symbol} <b className={s.up ? "up" : "down"}>{s.up ? "▲ up" : "▼ down"}</b>
    </span>
  );
}

const kindOf = (c: Clash) => kindOfAll([c.creator, c.joiner]);

/** In a row the crest already says it's a squad, so the name goes in whole. */
const fighter = (names: Record<string, string>, a: string | null | undefined) => bare(nameOf(names, a));

/** One clash in a line: who beat whom, on which coin, for how much. `tag` is off when the list says it once. */
export function FightRow({ c, now, i = 0, tag = true }: { c: Clash; now: number; i?: number; tag?: boolean }) {
  const glide = useGlide();
  const press = usePress();
  const names = useNames();
  const ph = phaseOf(c, now);
  const won = ph === "won";
  const first = won ? c.winner : c.creator;
  const second = won && c.winner === c.creator ? c.joiner : won ? c.creator : c.joiner;
  const kind = kindOf(c);
  const { house } = useHouse();
  const free = personUntil(c.start_ts, botComes(house, c.stake, c.invited)) - now;
  return (
    <MLink {...press} {...reveal(i)} layout={glide} to={`/clash/${c.id}`} className={`fight-row is-${ph}`} aria-label={`Fight ${c.id}`}>
      <span className="fr-faces" aria-hidden="true">
        <Avatar address={first} size={48} />
        {second ? <Avatar address={second} size={36} /> : <span className="fr-seat" />}
      </span>
      <span className="fr-who">
        <b className="lines-2">
          {fighter(names, first)} <i>{won ? "beat" : "vs"}</i> {second ? fighter(names, second) : "open seat"}
        </b>
        <span className="fr-sub">
          <CoinToken sym={c.a.market.symbol} size={18} />
          {!c.b_open && c.b.market.symbol !== c.a.market.symbol && <CoinToken sym={c.b.market.symbol} size={18} />}
          {ph === "live" ? (
            <>
              <LiveDot /> {clock(clashEnd(c) - now)}
            </>
          ) : ph === "open" ? (
            free > 0 ? <>open for {clock(free)}</> : "a bot steps in"
          ) : ph === "waiting" ? (
            <>starts in {clock(Number(c.start_ts) - now)}</>
          ) : ph === "settling" ? (
            isLate(clashEnd(c), now) ? "result is late" : "time is up"
          ) : ph === "won" || ph === "draw" || ph === "void" ? (
            c.settled_at ? ago(Number(c.settled_at), now).replace(" ago", "") : "settled"
          ) : (
            ph
          )}
          {tag && kind ? <span className="chip-tag">{kind}</span> : tag ? <KindTag a={[first, second].find((a) => a && kindOfAll([a]))} /> : null}
        </span>
      </span>
      <span className={`fr-sum num ${won ? "gold" : ""}`}>
        {stroopsToXlm(c.stake * 2n, 0)} <i>XLM pot</i>
      </span>
    </MLink>
  );
}

/** One royale in a line: who won it, or how far it is, and the pot. */
export function RoyaleRow({ r, now, i = 0 }: { r: Royale; now: number; i?: number }) {
  const press = usePress();
  const names = useNames();
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  r.entries.forEach((e) => wantKind(e.player));
  const kind = kindOfAll(r.entries.map((e) => e.player));
  const late = isLate(st === "Live" ? start + (r.round + 1) * RESOLUTION : start, now);
  const { house } = useHouse();
  const free = personUntil(start, botsSit(house, r));
  return (
    <MLink {...reveal(i)} {...press} to={`/royale/${r.id}`} className="fight-row" aria-label={`Royale ${r.id}`}>
      <span className="fr-faces" aria-hidden="true">
        {(st === "Finished" ? [...r.entries].sort((a, b) => Number(b.player === r.winner) - Number(a.player === r.winner)) : r.entries).slice(0, 3).map((e, k) => (
          <Avatar key={e.player} address={e.player} size={k ? 36 : 48} />
        ))}
      </span>
      <span className="fr-who">
        <b className="lines-1">{st === "Finished" ? `${nameOf(names, r.winner)} won` : st === "Live" ? `Round ${r.round + 1}` : st === "Open" ? (now < closesAt(start) ? "Joining" : late ? "The deal is late" : "Dealing") : st}</b>
        <span className="fr-sub">
          {st === "Live" && !late && <LiveDot />}
          <span className="num">{st === "Live" && late ? "result is late" : st === "Open" && now < start ? (now < free ? clock(free - now) : now < closesAt(start) ? "bots sit down" : clock(start - now)) : `${r.entries.length} fighters`}</span>
          {kind ? <span className="chip-tag">{kind}</span> : <KindTag a={r.winner} />}
        </span>
      </span>
      <span className="fr-sum num gold">
        {stroopsToXlm(r.stake * BigInt(r.entries.length), 0)} <i>XLM pot</i>
      </span>
    </MLink>
  );
}

/** A list of fights: `max` of them, the rest behind "All". A list with no person in it says so once, at the top. */
export function FightList({ list, now, title, max = 6, more, wide, open = false }: { list: Clash[]; now: number; title: string; max?: number; more?: string; wide?: boolean; open?: boolean }) {
  const [all, setAll] = useState(open);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, max);
  const one = kindOfAll(shown.flatMap((c) => [c.creator, c.joiner]));
  return (
    <section className="fights">
      <div className="fights-h">
        <h2>{title}</h2>
        {one && <span className="chip-tag">{one}</span>}
        {more ? (
          <MLink className="more" to={more}>
            All
          </MLink>
        ) : (
          list.length > max && (
            <button className="more" aria-expanded={all} onClick={() => setAll((x) => !x)}>
              {all ? "Fewer" : "All"}
            </button>
          )
        )}
      </div>
      <div className={`fights-in ${wide ? "wide" : ""}`}>
        {shown.map((c, i) => (
          <FightRow key={String(c.id)} c={c} now={now} i={i} tag={!one} />
        ))}
      </div>
    </section>
  );
}

/** Fights worth a line in a list: decided ones, newest first. */
export const decided = (list: Clash[]) => list.filter((c) => statusOf(c.status) === "Settled");
