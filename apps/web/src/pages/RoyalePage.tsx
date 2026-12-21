/**
 * One royale, in the language of Clashy's royale lobby and live screens: the crown art, the pot card, the
 * fighter roster as avatar rows (standing first, knocked out greyed), the drand draw and the referee.
 */
import { useState } from "react";
import { useParams } from "react-router-dom";
import { DEPLOYMENT, RESOLUTION, TESTNET, UNDEALT, fetchRound, uncompressG1, statusOf, stroopsToXlm, type Royale, type Entry } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { agon } from "../lib/arena";
import { AccountGate, ContractLink, ErrorBox, Loading, SignNote, Who, nameOf, useNames } from "../components/common";
import { ART, Avatar, BackBtn, BalancePill, CoinToken, LiveDot, Money } from "../components/ui";

export default function RoyalePage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const r = usePoll(() => agon.royale.get(BigInt(id)), [id, w.activity.length], 10_000);
  if (r.loading && !r.data) return <Loading label={`Loading royale #${id}`} />;
  if (r.error)
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/royale" />
        </div>
        <ErrorBox error={/NotFound/.test(r.error) ? `There is no royale #${id}.` : r.error} onRetry={r.reload} />
      </div>
    );
  return <RoyaleView r={r.data!} reload={r.reload} />;
}

function RoyaleView({ r, reload }: { r: Royale; reload: () => void }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  const nextKo = start + (r.round + 1) * RESOLUTION;
  const alive = r.entries.filter((e) => e.out_round === 0);
  const mine = r.entries.find((e) => e.player === w.address);
  const pot = r.stake * BigInt(r.entries.length);
  const ordered = [...r.entries].sort((a, b) => {
    if (st === "Open") return 0;
    if ((a.out_round === 0) !== (b.out_round === 0)) return a.out_round === 0 ? -1 : 1;
    if (a.out_round !== b.out_round) return b.out_round - a.out_round;
    return Number(b.score - a.score);
  });
  const title = st === "Open" ? (now < start ? "Joining" : "Dealing coins") : st === "Live" ? `Round ${r.round + 1}` : st === "Finished" ? "Last one standing" : st === "Cancelled" ? "Cancelled" : "Void";
  const sub =
    st === "Open"
      ? now < start
        ? `Joins close in ${clock(start - now)}`
        : "Waiting for the drand round, then anyone can deal."
      : st === "Live"
        ? `${alive.length} standing · next knockout ${now < nextKo ? `in ${clock(nextKo - now)}` : "now"}`
        : st === "Finished"
          ? "The last fighter took the pot."
          : st === "Cancelled"
            ? "Not enough fighters joined; every entry was refunded."
            : "An oracle price was missing; every entry was refunded.";

  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/play/royale" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <section className="scene-head">
        <img src={ART.ring} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <p className="sh-line" style={{ marginTop: 0 }}>
            {st === "Live" && <LiveDot />} Royale #{String(r.id)}, {r.entries.length} of {r.max_players} seats
          </p>
          <h1>{title}</h1>
          <p className="lead-text">{sub}</p>
          <div style={{ marginTop: 18 }}>
            <Money stroops={pot} size={58} className="gold" />
          </div>
          <p className="sh-line" style={{ marginTop: 2 }}>
            {st === "Finished" ? `went to ${nameOf(names, r.winner)}` : `in the pot, ${stroopsToXlm(r.stake)} XLM each`}
          </p>
          <div className="seats" role="img" aria-label={st === "Open" ? `${r.entries.length} of ${r.max_players} seats taken` : `${alive.length} standing`}>
            {Array.from({ length: st === "Open" ? r.max_players : r.entries.length }).map((_, i) => (
              <i key={i} className={i < (st === "Open" ? r.entries.length : alive.length) ? "on" : ""} />
            ))}
          </div>
        </div>
      </section>
      <div className="cols areas fight-cols">
        <div className="a-top">
          <section className="panel">
            <div className="row between wrap" style={{ gap: 6 }}>
              <h2>{st === "Finished" ? "How it ended" : st === "Live" ? "Who's still standing" : "Fighters"}</h2>
              {st !== "Open" && <span className="t-small">% move since {utc(start)}</span>}
            </div>
            <div className="list" style={{ marginTop: 6 }}>
              {ordered.map((e) => (
                <FighterRow key={e.player} e={e} r={r} you={e.player === w.address} />
              ))}
              {st === "Open" &&
                Array.from({ length: Math.max(0, r.max_players - r.entries.length) }).map((_, i) => (
                  <div key={i} className="lrow">
                    <span className="seat" style={{ width: 52, height: 52 }} />
                    <span className="grow muted">Open seat</span>
                  </div>
                ))}
            </div>
          </section>
        </div>
        <div className="side a-act">
          {st === "Open" && now < start && !mine && r.entries.length < r.max_players && (
            <AccountGate why="Enter with a passkey account.">
              <JoinRoyale r={r} onDone={reload} />
            </AccountGate>
          )}
          {mine && (
            <section className="panel row" style={{ gap: 12 }}>
              {mine.slot === UNDEALT ? <img src={ART.amphora} alt="" width={44} height={44} /> : <CoinToken sym={r.pool[mine.slot].symbol} size={44} />}
              <span className="grow">
                <span className="t-small" style={{ display: "block" }}>Your fighter</span>
                <span className="t-h2">{mine.slot === UNDEALT ? "Waiting for the deal" : r.pool[mine.slot].symbol}</span>
              </span>
              <span className={`chip-tag ${mine.out_round ? "down" : st === "Finished" ? "up" : "you"}`}>{mine.out_round ? `out in round ${mine.out_round}` : st === "Finished" ? "champion" : "standing"}</span>
            </section>
          )}
          <Keeper r={r} now={now} start={start} nextKo={nextKo} onDone={reload} />
          <Draw r={r} />
        </div>
      </div>
    </div>
  );
}

function FighterRow({ e, r, you }: { e: Entry; r: Royale; you: boolean }) {
  const st = statusOf(r.status);
  const out = e.out_round > 0;
  const winner = r.winner === e.player;
  const sym = e.slot === UNDEALT ? null : r.pool[e.slot].symbol;
  const pct = Number(e.score) / 1e7;
  return (
    <div className={`lrow fighter ${out ? "ko" : ""}`}>
      <Avatar address={e.player} size={52} ring={winner ? "gold" : you ? "you" : undefined} />
      <span className="grow" style={{ minWidth: 0 }}>
        <Who a={e.player} you={you ? e.player : null} />
        <span className="t-small lines-1" style={{ display: "block" }}>
          {sym ?? "to be dealt"} · {e.slot === UNDEALT ? "drand deals" : e.picked ? "picked" : "dealt by drand"}
          {e.place > 0 ? ` · #${e.place}` : ""}
        </span>
      </span>
      {sym && <CoinToken sym={sym} size={34} />}
      <span style={{ textAlign: "right", minWidth: 92 }}>
        <span className={`t-num ${st === "Open" ? "dim" : pct > 0 ? "up" : pct < 0 ? "down" : ""}`} style={{ display: "block" }}>
          {st === "Open" ? "" : `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(3)}%`}
        </span>
        {winner ? <span className="chip-tag up">winner</span> : out ? <span className="chip-tag down">out in round {e.out_round}</span> : st === "Live" ? <span className="chip-tag">in</span> : null}
      </span>
    </div>
  );
}

function JoinRoyale({ r, onDone }: { r: Royale; onDone: () => void }) {
  const w = useWallet();
  const taken = new Set(r.entries.filter((e) => e.picked).map((e) => e.slot));
  const [pick, setPick] = useState<number>(-1);
  const join = async () => {
    const tx = await agon.royale.join(r.id, w.address!, pick < 0 ? undefined : pick);
    await w.send(tx, `Entered royale #${r.id} for ${stroopsToXlm(r.stake)} XLM`);
    onDone();
  };
  return (
    <section className="panel">
      <h2>Enter</h2>
      <div className="field-label">Your coin</div>
      <div className="coin-grid" role="radiogroup" aria-label="Your coin">
        <button aria-pressed={pick < 0} onClick={() => setPick(-1)}>
          <img src={ART.amphora} alt="" width={28} height={28} />
          drand
        </button>
        {r.pool.map((m, i) => (
          <button key={m.symbol} aria-pressed={pick === i} disabled={taken.has(i)} onClick={() => setPick(i)} title={taken.has(i) ? `${m.symbol} is taken` : m.symbol}>
            <CoinToken sym={m.symbol} size={28} />
            {m.symbol}
          </button>
        ))}
      </div>
      <button className="btn gold lg block" style={{ marginTop: 14 }} disabled={!!w.busy} onClick={() => join().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Enter for {stroopsToXlm(r.stake)} XLM
      </button>
      <SignNote />
    </section>
  );
}

function Draw({ r }: { r: Royale }) {
  const seeded = r.seed && r.seed.length && [...r.seed].some((b) => b !== 0);
  const hex = seeded ? Array.from(r.seed, (b) => b.toString(16).padStart(2, "0")).join("") : "";
  return (
    <section className="panel">
      <div className="row between">
        <h2>The draw</h2>
        <ContractLink id={TESTNET.beacon} />
      </div>
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>Beacon commitment</dt>
        <dd>#{String(r.commit_id)}</dd>
        <dt>drand quicknet round</dt>
        <dd>
          <a className="link" href={`https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/${r.draw_round}`} target="_blank" rel="noreferrer">
            {String(r.draw_round)} ↗
          </a>
        </dd>
        <dt>Seed</dt>
        <dd className="num">{seeded ? `${hex.slice(0, 16)}…` : "not revealed yet"}</dd>
      </dl>
      <p className="note left">
        The royale committed to a drand round that was still in the future when it was created. At the start the contract checks drand's BLS signature for that round on chain (Lathra's beacon) and uses the randomness to deal unpicked coins and break ties. Nobody, including Agon, knew it in advance.
      </p>
    </section>
  );
}

function Keeper({ r, now, start, nextKo, onDone }: { r: Royale; now: number; start: number; nextKo: number; onDone: () => void }) {
  const w = useWallet();
  const st = statusOf(r.status);
  const keeper = usePoll(() => api.keeper(), [], 30_000);
  const run = async (what: "start" | "advance") => {
    // The drand signature for the committed round, verified on chain by the beacon.
    const sig = what === "start" ? uncompressG1((await fetchRound(Number(r.draw_round))).signature) : undefined;
    const tx = what === "start" ? await agon.royale.start(r.id, sig) : await agon.royale.advance(r.id);
    await w.send(tx, what === "start" ? `Dealt royale #${r.id}` : `Advanced royale #${r.id}`);
    onDone();
  };
  const canStart = st === "Open" && now >= start + 8;
  const canAdvance = st === "Live" && now >= nextKo + 20;
  return (
    <section className="panel">
      <div className="row between">
        <h2>Referee</h2>
        <span className={`chip-tag ${keeper.data?.keeper ? "up" : ""}`}>{keeper.data?.keeper ? "keeper on" : "no keeper"}</span>
      </div>
      <p className="t-small" style={{ marginTop: 6 }}>Dealing and each knockout are permissionless calls. Agon's keeper makes them on time; anyone can if it doesn't. <ContractLink id={DEPLOYMENT.royale!} /></p>
      {canStart && (
        <button className="btn block" style={{ marginTop: 12 }} disabled={!!w.busy || !w.address} onClick={() => run("start").catch(w.report)}>
          Deal now
        </button>
      )}
      {canAdvance && (
        <button className="btn block" style={{ marginTop: 12 }} disabled={!!w.busy || !w.address} onClick={() => run("advance").catch(w.report)}>
          Run the knockout
        </button>
      )}
    </section>
  );
}

