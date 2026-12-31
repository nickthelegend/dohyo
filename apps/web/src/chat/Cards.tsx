import { actions } from "../lib/action";
/**
 * Cards inside a message: a challenge, a fight, a vault's vote, a bet, a royale, a squad, a party game. All but the
 * last say what the server read from the chain; a live fight's lead comes from the same live line as the fight's own page.
 */
import { ART } from "../art";
import { useState } from "react";
import { Link } from "react-router-dom";
import { closesAt, canAccept, personUntil, stroopsToXlm, type BetCard, type Card, type CardSide, type ClashCard, type PartyCard, type RoyaleCard, type SquadCard, type VoteCard } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { useNow, usePoll, clock } from "../lib/hooks";
import { agon } from "../lib/arena";
import { botComes } from "../lib/corner";
import { sideOf } from "../lib/fight";
import { isLate } from "../lib/late";
import { useRace, pct } from "../lib/live";
import { api } from "../lib/server";
import { voteWords, timely, canFightAs, cosign, cosignSecond, loadSquad, type Proposal } from "../lib/squad";
import { storedSecond, MISSING_SECOND } from "../lib/second-key";
import { useStore, useTalk } from "../lib/social";
import { KindTag, TxLink, useHouse } from "../components/common";
import { useAct } from "../components/join";
import { Avatar, CoinToken, LiveDot } from "../components/ui";
import { pushOf } from "../components/Push";
import { AcceptWar, useMyVaults } from "../components/war";
import { Crest } from "./crest";

export function CardView({ card }: { card: Card }) {
  if (card.kind === "clash") return <Clash c={card} />;
  if (card.kind === "vote") return <Vote v={card} />;
  if (card.kind === "bet") return <Bet b={card} />;
  if (card.kind === "royale") return <Royale r={card} />;
  if (card.kind === "party") return <Party p={card} />;
  return <SquadLine s={card} />;
}

const Call = ({ symbol, up }: { symbol: string; up: boolean }) => (
  <span className="cc-call">
    <CoinToken sym={symbol} size={20} />
    {symbol} <b className={up ? "up" : "down"}>{up ? "▲" : "▼"}</b>
  </span>
);

function Corner({ s, side, war, won, lost, score }: { s: CardSide; side: "a" | "b"; war?: { id: string; crest: string; name: string }; won: boolean; lost: boolean; score?: number | null }) {
  return (
    <span className={`cc-corner ${side} ${won ? "won" : ""} ${lost ? "lost" : ""}`}>
      {war ? <Crest s={war} size={48} /> : s.player ? <Avatar address={s.player} size={48} ring={won ? "gold" : side === "a" ? "you" : "opp"} /> : <span className="seat" style={{ width: 54, height: 54 }} />}
      <b className="lines-1">{war?.name ?? (s.player ? s.name || "Fighter" : "Open corner")} <KindTag a={s.player} /></b>
      {score !== undefined && score !== null ? <span className="cc-score num">{pct(score)}</span> : s.symbol ? <Call symbol={s.symbol} up={s.up} /> : <span className="dim">Any coin</span>}
    </span>
  );
}

/** Two corners on one rope. Before the bell the button takes the open one; after it the rope shows who is being pushed. */
function Clash({ c }: { c: ClashCard }) {
  const w = useWallet();
  const act = useAct();
  const now = useNow();
  const live = c.status === "Live" || (c.status === "Matched" && now >= c.startTs);
  const chain = usePoll(() => (live ? agon.clash.get(BigInt(c.id)) : Promise.resolve(undefined)), [live, c.id]);
  const race = useRace(chain.data, now);
  const over = c.status === "Settled" || c.status === "Refunded";
  const open = c.status === "Open" && now < closesAt(c.startTs);
  const { house } = useHouse();
  const free = personUntil(c.startTs, botComes(house, BigInt(c.stake), c.invited)) - now;
  const final = (s: CardSide) => (s.score === undefined ? null : Number(s.score) / 1e7);
  const [a, b] = over ? [final(c.a), final(c.b)] : live ? [race.aNow, race.bNow] : [undefined, undefined];
  const share = typeof a === "number" && typeof b === "number" ? 50 + pushOf(a, b) * 42 : 50;
  const take = act(async (who) => {
    await mayPlay(BigInt(c.stake));
    const side = c.b.symbol ? sideOf(c.b.symbol, c.b.up) : sideOf(c.a.symbol, !c.a.up);
    await w.send(await agon.clash.join(BigInt(c.id), who, side), `Joined fight #${c.id} with a stake of ${stroopsToXlm(BigInt(c.stake))} XLM`);
  });
  // Your squad was called out, and you hold one of its keys.
  const mine = useMyVaults();
  const answer = open && !!c.invited && mine.some((s) => s.vault === c.invited);
  const invite = usePoll(() => (answer ? agon.clash.get(BigInt(c.id)) : Promise.resolve(undefined)), [answer, c.id]);
  const title = open ? (c.war ? "Called out" : "Challenge") : c.war ? "Squad war" : "Fight";
  return (
    <div className={`card cc ${live ? "live" : ""}`}>
      <header>
        <b>
          {title} <span className="num">#{c.id}</span>
        </b>
        <span className="cc-state num">
          {live ? (
            now < c.endTs ? (
              <>
                <LiveDot /> {clock(c.endTs - now)}
              </>
            ) : (
              isLate(c.endTs, now) ? "Result is late" : "Time is up"
            )
          ) : over ? (
            c.winner ? "Over" : "Stakes went back"
          ) : open ? (
            free > 0 ? `Open for ${clock(free)}` : "A bot steps in"
          ) : now < c.startTs && c.status === "Matched" ? (
            `Starts in ${clock(c.startTs - now)}`
          ) : (
            "Never started"
          )}
        </span>
      </header>
      <div className="cc-ring">
        <Corner s={c.a} side="a" war={c.war?.a} won={!!c.winner && c.winner === c.a.player} lost={!!c.winner && c.winner !== c.a.player} score={a} />
        <span className={`cc-pot num ${c.winner ? "gold" : ""}`}>
          <b>{stroopsToXlm(BigInt(c.stake) * 2n, 0)}</b> XLM pot
        </span>
        <Corner s={c.b} side="b" war={c.war?.b} won={!!c.winner && c.winner === c.b.player} lost={!!c.winner && c.winner !== c.b.player} score={b} />
        {(live || over) && (
          <i className="cc-rope" aria-hidden="true">
            <i style={{ width: `${share}%` }} />
          </i>
        )}
      </div>
      <footer>
        {open && canAccept(c, w.address, now * 1000) ? (
          <button className="btn sm grow" disabled={!!w.busy} onClick={take}>
            {w.busy ? <span className="spinner" /> : null} Fight it · stake {stroopsToXlm(BigInt(c.stake), 0)} XLM
          </button>
        ) : null}
        {answer && invite.data && <AcceptWar c={invite.data} className="btn sm grow" />}
        <Link className={`btn sm ghost ${(open && canAccept(c, w.address, now * 1000)) || answer ? "" : "grow"}`} to={`/clash/${c.id}`}>
          {live ? "Watch" : over ? "See the fight" : "View"}
        </Link>
      </footer>
    </div>
  );
}

/** A vault's vote: three keys, two of them move it. */
function Vote({ v: card }: { v: VoteCard }) {
  const now = useNow();
  const live = card.status === "collecting";
  const check = usePoll(() => live ? api.get<Proposal>(`/squads/${card.squad}/proposals/${card.id}`) : Promise.resolve(null),
    [card.squad, card.id, live], live ? 10_000 : 0);
  const v = live && check.data?.id === card.id ? { ...card, ...timely(check.data, now) } : card;
  const open = v.status === "collecting" && !!check.data && !check.error;
  const w = useWallet();
  const s = useStore();
  const talk = useTalk();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const holders = (s.mates.get(v.squad) ?? []).filter((x) => x.key);
  const second = s.squads.get(v.squad)?.secondKey;
  const next = second && holders.some((x) => x.role === "captain" && x.address === w.address) && v.signers.length === 1 && v.signers[0] === w.address;
  const mine = holders.some((x) => x.address === w.address) && !v.signers.includes(w.address ?? "");
  const sign = async (useSecond = false) => {
    setBusy(true);
    setErr(null);
    try {
      const [squad, votes] = await Promise.all([loadSquad(v.squad), api.get<Proposal[]>(`/squads/${v.squad}/proposals`)]);
      const pr = votes.find((x) => x.id === v.id);
      const me = squad.members.find((x) => x.address === w.address && x.credentialId);
      if (!pr || !me || !canFightAs(squad)) throw new Error("This vote can't be signed from this browser.");
      const done = await talk(me.address, () => useSecond ? cosignSecond(squad, pr, me.address) : cosign(squad, pr, me));
      if (done.status === "failed") setErr(done.error ?? "The relay rejected the transaction.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`card vc is-${v.status}`}>
      <header>
        <b>The vault votes</b>
        <span className={`cc-state num ${v.status === "submitted" ? "up" : v.status === "failed" ? "down" : ""}`}>{v.status === "submitted" ? "Sent" : v.status === "failed" ? (v.error === "Vote expired" ? v.error : "Failed") : `${v.signers.length} of ${v.needed}`}</span>
      </header>
      <p>{voteWords(v)}</p>
      {v.status === "collecting" && v.needsTwo && <p className="hint">{v.needsTwo}</p>}
      <div className="vc-keys">
        {holders.map((x) => {
          const signed = v.signers.includes(x.address);
          if (x.address === second) return <b key={x.address}>Second key{signed ? " ✓" : ""}</b>;
          return (
            <span key={x.address} className={signed ? "signed" : ""} title={`${x.name || "Fighter"}${signed ? " signed" : " hasn't signed"}`}>
              <Avatar address={x.address} size={36} /><KindTag a={x.address} />
              <i aria-hidden="true">{signed ? "✓" : ""}</i>
              <span className="sr-only">
                {x.name || "Fighter"} {signed ? "signed" : "hasn't signed"}
              </span>
            </span>
          );
        })}
        {open && next && (storedSecond(v.squad, second!) ? (
          <button className="btn sm grow" disabled={busy} onClick={() => void actions.run(() => sign(true))}>{busy && <span className="spinner" />} Sign with second key</button>
        ) : <p>{MISSING_SECOND}</p>)}
        {open && mine && (
          <button className="btn sm grow" disabled={busy} onClick={() => void actions.run(() => sign())}>
            {busy ? <span className="spinner" /> : null} Sign with my passkey
          </button>
        )}
        {v.hash && <TxLink hash={v.hash} />}
      </div>
      {(err || (v.error && v.error !== "Vote expired")) && <p className="card-err">{err ?? v.error}</p>}
    </div>
  );
}

function Bet({ b }: { b: BetCard }) {
  return (
    <Link className="card line" to={`/rooms/${b.room}`}>
      <CoinToken sym={b.symbol} size={44} />
      <span className="grow">
        <b className="lines-1">{b.roomName}</b>
        <Call symbol={b.symbol} up={b.up} />
      </span>
      <span className="num">
        {b.won === true ? <b className="gold">{stroopsToXlm(BigInt(b.payout))}</b> : <b>{stroopsToXlm(BigInt(b.amount))}</b>}
        <span>{b.won === null ? "XLM on it" : b.won ? "XLM paid out" : "XLM lost"}</span>
      </span>
    </Link>
  );
}

function Royale({ r }: { r: RoyaleCard }) {
  return (
    <Link className="card line" to={`/royale/${r.id}`}>
      <img src={ART.royale} alt="" width={52} height={52} />
      <span className="grow">
        <b>Royale #{r.id}</b>
        <span className="num">
          {r.players} of {r.maxPlayers} in
        </span>
      </span>
      <span className="num">
        <b className="gold">{stroopsToXlm(BigInt(r.stake) * BigInt(r.players), 0)}</b>
        <span>XLM pot</span>
      </span>
    </Link>
  );
}

/** A party game's table: who sits at it, and their points once they have some. Never an amount of XLM. */
function Party({ p }: { p: PartyCard }) {
  const me = useWallet().address;
  const table = [...p.players].sort((a, b) => b.points - a.points);
  return (
    <div className={`card party ${p.state === "on" ? "live" : ""}`}>
      <header>
        <b>Closest</b>
        {p.state === "on" ? <LiveDot /> : <span>{{ lobby: `${table.length} in`, over: "Final", off: "Called off" }[p.state]}</span>}
      </header>
      {p.why && <p>{p.why}</p>}
      <ul>
        {table.map((q) => (
          <li key={q.address}>
            <Avatar address={q.address} size={40} ring={p.winners.includes(q.address) ? "gold" : undefined} />
            <b className="lines-1">{q.name || "Fighter"} <KindTag a={q.address} /></b>
            {p.state !== "lobby" && <span className="num">{q.points}</span>}
          </li>
        ))}
      </ul>
      {(p.state === "lobby" || p.state === "on") && (
        <Link className="btn sm ghost" to={`/party/${p.id}`}>
          {p.players.some((q) => q.address === me) ? "Back to the game" : p.state === "on" ? "Watch" : "Join"}
        </Link>
      )}
    </div>
  );
}

function SquadLine({ s }: { s: SquadCard }) {
  return (
    <Link className="card line" to={`/squads/${s.id}`}>
      <Crest s={s} size={52} />
      <span className="grow">
        <b className="lines-1">{s.name}</b>
        <span>Level {s.level}{s.secondKey && " · Second key"}</span>
      </span>
      <span className="num">
        <b>{s.wins} won</b>
        <span>{stroopsToXlm(BigInt(s.balance), 0)} XLM in the vault</span>
      </span>
    </Link>
  );
}

