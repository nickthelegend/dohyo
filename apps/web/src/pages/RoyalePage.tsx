import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Agon, DEPLOYMENT, RESOLUTION, TESTNET, UNDEALT, fetchRound, uncompressG1, statusOf, stroopsToXlm, type Royale, type Entry } from "@agon/sdk";
import { FighterCard, PrizeCard, StripeMeter, fighterArt } from "../components/hud";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { AccountGate, ContractLink, ErrorBox, Loading, SignNote, Who, Xlm } from "../components/common";

const agon = new Agon();

export default function RoyalePage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const r = usePoll(() => agon.royale.get(BigInt(id)), [id, w.activity.length], 10_000);
  if (r.loading && !r.data) return <Loading label={`Loading royale #${id}`} />;
  if (r.error)
    return (
      <div className="wrap" style={{ padding: "32px var(--side)" }}>
        <ErrorBox error={/NotFound/.test(r.error) ? `There is no royale #${id}.` : r.error} onRetry={r.reload} />
      </div>
    );
  return <RoyaleView r={r.data!} reload={r.reload} />;
}

function RoyaleView({ r, reload }: { r: Royale; reload: () => void }) {
  const w = useWallet();
  const now = useNow();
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
  const title = st === "Open" ? (now < start ? "Joining" : "Dealing assets") : st === "Live" ? `Round ${r.round + 1}: ${alive.length} standing` : st === "Finished" ? "Last one standing" : st === "Cancelled" ? "Cancelled: not enough fighters" : "Void: an oracle price was missing";

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="pagehead row between wrap-row">
        <div>
          <div className="label">
            <Link to="/play/royale">Royale</Link> · #{String(r.id)} · <Xlm v={r.stake} /> entry · <ContractLink id={DEPLOYMENT.royale!} />
          </div>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="split">
        <div className="stack" style={{ gap: 20 }}>
          <section className="card">
            <div className="card-head">
              <span className="label">
                Fighters {r.entries.length}/{r.max_players}
              </span>
              <span className="dim" style={{ fontSize: 12 }}>score = % move since {utc(start)}</span>
            </div>
            <div className="roster" style={{ padding: 16 }}>
              {ordered.map((e, i) => (
                <FighterTile key={e.player} i={i} e={e} r={r} you={e.player === w.address} />
              ))}
              {st === "Open" &&
                Array.from({ length: Math.max(0, r.max_players - r.entries.length) }).map((_, i) => (
                  <div key={i} className="slot-open">
                    <span className="dim label">open slot</span>
                  </div>
                ))}
            </div>
          </section>
          <Draw r={r} />
        </div>
        <aside className="stack sticky" style={{ gap: 20 }}>
          <PrizeCard
            label="Pot · winner takes all"
            amount={<>{stroopsToXlm(pot, 1)} <span className="dim" style={{ fontSize: 22 }}>XLM</span></>}
            sub={`${r.entries.length} × ${stroopsToXlm(r.stake)} XLM entries`}
            art="/art/ui/step-paid.png"
            rows={[
              { icon: "team", k: "Fighters", v: <StripeMeter total={r.max_players} filled={st === "Open" ? r.entries.length : alive.length} tone={st === "Open" ? "volt" : "crimson"} label={st === "Open" ? `${r.entries.length} of ${r.max_players} entered` : `${alive.length} standing`} /> },
              st === "Open" && now < start
                ? { icon: "timer", k: "Joins close", v: clock(start - now) }
                : st === "Live"
                  ? { icon: "skull", k: "Next knockout", v: now < nextKo ? clock(nextKo - now) : "now" }
                  : { icon: "trophy", k: "Status", v: st },
              { icon: "bolt", k: "Deal", v: `drand round ${String(r.draw_round)}` },
            ]}
          />
          {st === "Open" && now < start && !mine && r.entries.length < r.max_players && (
            <AccountGate why="Enter with a passkey account.">
              <JoinRoyale r={r} onDone={reload} />
            </AccountGate>
          )}
          {mine && (
            <section className="card pad stack" style={{ gap: 6 }}>
              <span className="label">Your fighter</span>
              <span style={{ fontFamily: "var(--display)", fontWeight: 800, fontSize: 30 }}>{mine.slot === UNDEALT ? "Waiting for the deal" : r.pool[mine.slot].symbol}</span>
              <span className="muted">{mine.out_round ? `Knocked out in round ${mine.out_round}` : st === "Finished" ? "Champion" : "Still standing"}</span>
            </section>
          )}
          <Keeper r={r} now={now} start={start} nextKo={nextKo} onDone={reload} />
        </aside>
      </div>
    </div>
  );
}

function FighterTile({ e, r, you, i }: { e: Entry; r: Royale; you: boolean; i: number }) {
  const st = statusOf(r.status);
  const out = e.out_round > 0;
  const winner = r.winner === e.player;
  const sym = e.slot === UNDEALT ? "?" : r.pool[e.slot].symbol;
  const pct = Number(e.score) / 1e7;
  return (
    <FighterCard
      img={fighterArt(i, winner ? "flex" : out ? "cry" : undefined)}
      tone={winner || you ? "volt" : out ? "crimson" : undefined}
      dim={out}
      status={winner ? <span className="tag live">winner</span> : out ? <span className="tag red">KO r{e.out_round}</span> : st === "Live" ? <span className="tag live">in</span> : null}
      name={
        <>
          {sym} <span className={`mono ${pct > 0 ? "up" : pct < 0 ? "down" : "dim"}`} style={{ fontSize: 13 }}>{st === "Open" ? "" : `${pct >= 0 ? "+" : ""}${pct.toFixed(3)}%`}</span>
        </>
      }
      sub={
        <>
          <Who a={e.player} you={you ? e.player : null} /> · {e.slot === UNDEALT ? "to be dealt" : e.picked ? "picked" : "drand"}
          {e.place > 0 ? ` · #${e.place}` : ""}
        </>
      }
    />
  );
}

function JoinRoyale({ r, onDone }: { r: Royale; onDone: () => void }) {
  const w = useWallet();
  const taken = new Set(r.entries.filter((e) => e.picked).map((e) => e.slot));
  const [pick, setPick] = useState<number | "">("");
  const join = async () => {
    const tx = await agon.royale.join(r.id, w.address!, pick === "" ? undefined : pick);
    await w.send(tx, `Entered royale #${r.id} for ${stroopsToXlm(r.stake)} XLM`);
    onDone();
  };
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Enter</span>
        <Xlm v={r.stake} />
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <div className="field">
          <label className="label" htmlFor="pick">
            Your asset
          </label>
          <select id="pick" className="select" value={pick} onChange={(e) => setPick(e.target.value === "" ? "" : Number(e.target.value))}>
            <option value="">Let drand deal it</option>
            {r.pool.map((m, i) => (
              <option key={m.symbol} value={i} disabled={taken.has(i)}>
                {m.symbol}
                {taken.has(i) ? " (taken)" : ""}
              </option>
            ))}
          </select>
        </div>
        <button className="btn primary lg block" disabled={!!w.busy} onClick={() => join().catch(w.report)}>
          Enter for {stroopsToXlm(r.stake)} XLM
        </button>
        <SignNote />
      </div>
    </section>
  );
}

function Draw({ r }: { r: Royale }) {
  const seeded = r.seed && r.seed.length && [...r.seed].some((b) => b !== 0);
  const hex = seeded ? Array.from(r.seed, (b) => b.toString(16).padStart(2, "0")).join("") : "";
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">The draw</span>
        <ContractLink id={TESTNET.beacon} />
      </div>
      <div className="card-body stack" style={{ gap: 8, fontSize: 14 }}>
        <dl className="kv">
          <dt>Beacon commitment</dt>
          <dd>#{String(r.commit_id)}</dd>
          <dt>drand quicknet round</dt>
          <dd>
            <a href={`https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/${r.draw_round}`} target="_blank" rel="noreferrer">
              {String(r.draw_round)} ↗
            </a>
          </dd>
          <dt>Seed</dt>
          <dd>{seeded ? `${hex.slice(0, 16)}…` : "not revealed yet"}</dd>
        </dl>
        <p className="muted" style={{ margin: 0 }}>
          The royale committed to a drand round that was still in the future when it was created. At the start, the contract checks drand's BLS signature for that round on chain (Lathra's beacon) and uses the randomness to deal unpicked assets and break ties. Nobody, including Agon, knew it in advance.
        </p>
      </div>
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
    <section className="card">
      <div className="card-head">
        <span className="label">Referee</span>
        <span className="dim" style={{ fontSize: 12 }}>{keeper.data?.keeper ? "Agon keeper on" : "no keeper"}</span>
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Starting and each knockout are permissionless calls. Agon's keeper makes them on time; anyone can, if it doesn't.
        </p>
        {canStart && (
          <button className="btn block" disabled={!!w.busy || !w.address} onClick={() => run("start").catch(w.report)}>
            Deal now
          </button>
        )}
        {canAdvance && (
          <button className="btn block" disabled={!!w.busy || !w.address} onClick={() => run("advance").catch(w.report)}>
            Run the knockout
          </button>
        )}
      </div>
    </section>
  );
}
