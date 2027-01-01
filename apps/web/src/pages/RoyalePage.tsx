/**
 * One royale: everybody on a stand of the drawn ring, the cup in the middle. Who is out sits down where they stood, and
 * at the end the winner stands in the middle. One row under the ring holds the thing you can do now; the drand draw and
 * the referee are in Details.
 */
import { ART, pairOf } from "../art";
import { useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { contractFor, PRODUCT, RESOLUTION, TESTNET, closesAt, personUntil, UNDEALT, fetchRound, uncompressG1, statusOf, stroopsToXlm, type Royale, type Entry } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { api } from "../lib/server";
import { usePoll, useNow, clock, useMedia } from "../lib/hooks";
import { agon } from "../lib/arena";
import { bare, ContractLink, ErrorBox, KindTag, SignNote, nameOf, useHouse, useNames } from "../components/common";
import { Loading } from "../components/Loading";
import { botsSit } from "../lib/corner";
import { Avatar, CoinToken, LiveDot } from "../components/ui";
import { Bar } from "../components/shell";
import { Name } from "../components/Fit";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import { RoyaleChart } from "../components/RoyaleChart";
import { useOffline } from "../lib/connection";
import { useRoundPrices } from "../lib/prices";
import { PriceChart } from "../components/PriceChart";
import { kindOfAll } from "../lib/demo";
import { isLate } from "../lib/late";
import { Late } from "../components/Late";
import { usePicture } from "../lib/names";
import { pct } from "../lib/live";

export default function RoyalePage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const r = usePoll(() => agon.royale.get(BigInt(id)), [id, w.activity.length], 10_000);
  if (r.loading && !r.data) return <Loading label={`Loading royale #${id}`} />;
  if (r.error && !r.data)
    return (
      <div className="screen">
        <Bar back="/play/royale" />
        <div className="wrap">
          <ErrorBox error={/NotFound/.test(r.error) ? `There is no royale #${id}.` : r.error} onRetry={r.reload} />
        </div>
      </div>
    );
  return <RoyaleView r={r.data!} reload={r.reload} />;
}

/** Standing first, then the knocked out, last to fall first. */
function byPlace(r: Royale) {
  if (statusOf(r.status) === "Open") return r.entries;
  return [...r.entries].sort((a, b) => {
    if ((a.out_round === 0) !== (b.out_round === 0)) return a.out_round === 0 ? -1 : 1;
    if (a.out_round !== b.out_round) return b.out_round - a.out_round;
    return Number(b.score - a.score);
  });
}

function RoyaleView({ r, reload }: { r: Royale; reload: () => void }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const act = useAct();
  const [sheet, setSheet] = useState<"join" | "details" | null>(null);
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  const nextKo = start + (r.round + 1) * RESOLUTION;
  const alive = r.entries.filter((e) => e.out_round === 0);
  const mine = r.entries.find((e) => e.player === w.address);
  const live = st === "Live";
  const offline = useOffline();
  const roundStart = nextKo - RESOLUTION;
  const lines = useRoundPrices(live ? alive.filter((e) => e.slot !== UNDEALT).map((e) => r.pool[e.slot].symbol) : [], roundStart, now);
  const kind = kindOfAll(r.entries.map((e) => e.player));
  const { house } = useHouse();
  const joining = st === "Open" && now < closesAt(start);
  const seats: (Entry | null)[] = joining ? [...r.entries, ...Array<null>(Math.max(0, r.max_players - r.entries.length)).fill(null)] : byPlace(r);
  const run = (what: "start" | "advance") =>
    act(async () => {
      // The drand signature for the committed round, verified on chain by the beacon.
      const sig = what === "start" ? uncompressG1((await fetchRound(Number(r.draw_round))).signature) : undefined;
      const tx = what === "start" ? await agon.royale.start(r.id, sig) : await agon.royale.advance(r.id);
      await w.send(tx, what === "start" ? `Dealt royale #${r.id}` : `Advanced royale #${r.id}`);
      reload();
    });
  const winner = st === "Finished" && r.winner ? r.entries.find((e) => e.player === r.winner) : undefined;
  // The winner stands in the middle, so the others share the stands.
  const round = seats.filter((e) => !winner || e !== winner);
  const many = round.length > (winner ? 5 : 8);
  const phone = useMedia("(max-width: 699px)");
  const canStart = st === "Open" && now >= start + 8;
  const canAdvance = st === "Live" && now >= nextKo + 20;
  // What should have happened by now and hasn't: the deal, or the next knockout.
  const due = st === "Open" ? start : nextKo;
  const late = (canStart || canAdvance) && isLate(due, now);
  // One clock for a friend and for the host: until our bots may sit down, or, if none come, until joining closes.
  const free = personUntil(start, botsSit(house, r)) - now;
  const line = joining && free <= 0 ? (
    "Bots are sitting down"
  ) : joining ? (
    <>
      Open for <b className="num">{clock(free)}</b>
    </>
  ) : st === "Open" && now < start ? (
    <>
      The deal in <b className="num">{clock(start - now)}</b>
    </>
  ) : st === "Open" ? (
    late ? "Not dealt yet" : "Dealing the coins"
  ) : st === "Live" && late ? (
    "Knockout due"
  ) : st === "Live" ? (
    <>
      {!offline && <LiveDot />} Next knockout {now < nextKo ? <b className="num">{clock(nextKo - now)}</b> : "now"}
    </>
  ) : st === "Finished" ? (
    r.winner === w.address ? "You win" : `${bare(nameOf(names, r.winner))} wins`
  ) : (
    "Every entry went back"
  );
  return (
    <div className="screen royale">
      <Bar back="/play/royale" title={`Royale #${r.id}`} />
      <section
        className={`oval ${live ? "trading" : ""} ${many ? "many" : round.length > 4 ? "some" : ""} ${winner ? "over" : ""} ${winner && round.length > 9 ? "crowd" : ""}`}
        style={{ "--wide": `url(${ART.royaleFloor})`, "--tall": `url(${ART.royaleTall})` } as CSSProperties}
        aria-label={joining ? `${r.entries.length} of ${r.max_players} seats taken` : `${alive.length} standing`}
      >
        {round.map((e, i) => (
          <Seat key={e?.player ?? `s${i}`} e={e} r={r} move={e && lines.find((l) => l.symbol === r.pool[e.slot]?.symbol)?.move} you={!!e && e.player === w.address} tag={!kind} at={place(i, round.length, !!winner, phone)} many={many} />
        ))}
        <div className={`oval-mid ${winner ? "won" : ""}`}>
          {winner ? <Champion e={winner} /> : <img className="oval-cup" src={ART.royaleCup} alt="" />}
          {winner && <p className="oval-line">{line}</p>}
          <p className="big-pot num">
            {stroopsToXlm(r.stake * BigInt(r.entries.length), 0)} <span>XLM{winner ? "" : " pot"}</span>
          </p>
          {!winner && <p>{line}</p>}
          {kind && <span className="chip-tag">{kind}</span>}
        </div>
      </section>
      {live && <RoyaleChart key={roundStart} start={roundStart} lines={lines} mine={mine && r.pool[mine.slot]?.symbol} />}
      {late && <Late due={due} now={now} yours={!!mine && !mine.out_round} what={st === "Open" ? "deal" : "result"} />}

      <section className="dock" aria-label="What you can do">
        {joining && !mine && r.entries.length < r.max_players ? (
          <button className="btn lg" onClick={() => setSheet("join")}>
            Take a seat for {stroopsToXlm(r.stake, 0)} XLM
          </button>
        ) : canStart ? (
          <button className="btn lg" disabled={!!w.busy} onClick={run("start")}>
            Deal now
          </button>
        ) : canAdvance ? (
          <button className="btn lg" disabled={!!w.busy} onClick={run("advance")}>
            Run the knockout
          </button>
        ) : mine ? null : (
          <Link className="btn lg" to="/play/royale">
            Host a royale
          </Link>
        )}
        {mine && (
          <span className="your-fighter">
            {mine.slot === UNDEALT ? <img src={ART.lots} alt="" width={44} height={44} /> : <CoinToken sym={r.pool[mine.slot].symbol} size={44} />}
            <span>
              Your fighter
              <b>{mine.slot === UNDEALT ? "Waiting for the deal" : mine.out_round ? `Out in round ${mine.out_round}` : st === "Finished" ? "Champion" : "Standing"}</b>
            </span>
          </span>
        )}
        <span className="dock-end">
          <button className="btn ghost" onClick={() => setSheet("details")}>
            Details
          </button>
        </span>
      </section>

      <Sheet open={sheet === "join" && joining && !mine} onClose={() => setSheet(null)} title="Pick your coin">
        <JoinRoyale r={r} onDone={() => (setSheet(null), reload())} />
      </Sheet>
      <Sheet open={sheet === "details"} onClose={() => setSheet(null)} title={`Royale #${r.id}`}>
        {live && <h3>Contract scores</h3>}
        <div className="standings">
          {byPlace(r).map((e, i) => (
            <Link key={e.player} to={`/u/${e.player}`} className={e.out_round ? "ko" : ""}>
              <i className="num">{joining ? "" : i + 1}</i>
              <Avatar address={e.player} size={36} />
              <span className="grow">
                <b><span className="lines-1">{nameOf(names, e.player)}</span> <KindTag a={e.player} /></b>
                <span>{e.slot === UNDEALT ? "To be dealt" : `${r.pool[e.slot].symbol}, ${e.picked ? "picked" : "dealt by drand"}`}</span>
              </span>
              <span className="num">{joining ? "" : e.out_round ? `Out ${e.out_round}` : pct(Number(e.score) / 1e7)}</span>
            </Link>
          ))}
        </div>
        <Draw r={r} />
      </Sheet>
    </div>
  );
}

/**
 * Where the `i`th of `n` stands, as a direction from the middle. Nobody stands straight above or below it: that is where
 * the cup and the words are. Around a winner they sit left and right only, last to fall at the top.
 */
function place(i: number, n: number, won: boolean, phone: boolean): [x: number, y: number] {
  const left = i % 2 === 0;
  const side = left ? Math.ceil(n / 2) : Math.floor(n / 2);
  if (phone && !won && n <= 4) {
    return [left ? -0.94 : 0.94, side === 1 ? 0 : i < 2 ? -0.73 : 0.73];
  }
  // The upright ring of a phone holds five to eight whole figures only one above the other, along its two long sides.
  if (phone && !won && n > 4 && n <= 8) {
    const y = -1 + (2 * (i >> 1)) / (side - 1);
    const x = 0.52 + 0.48 * Math.sqrt(1 - y * y);
    return [left ? -x : x, y];
  }
  if (won) {
    const [top, low] = side > 4 ? [-66, 46] : [-52, 38];
    const a = (side === 1 ? 0 : top + ((low - top) * (i >> 1)) / (side - 1)) * (Math.PI / 180);
    return [left ? -Math.cos(a) : Math.cos(a), Math.sin(a)];
  }
  const even = (n % 2 ? 0.5 + i / n : 0.25 + (i + 0.5) / n) * Math.PI * 2;
  // The ring is wide, so the ones at its two ends would stand on each other's heads: they move apart, towards the corners.
  const a = even + (n > 8 ? 0.07 : 0.12) * Math.sin(4 * even);
  return [Math.cos(a), Math.sin(a)];
}

/** One stand of the ring with who is on it, their coin and how they do. */
function Seat({ e, r, move, you, tag, at: [x, y], many }: { e: Entry | null; r: Royale; move?: number | null; you: boolean; tag: boolean; at: [number, number]; many: boolean }) {
  const names = useNames();
  const picture = usePicture(e?.player);
  const style = { "--x": x.toFixed(4), "--y": y.toFixed(4), zIndex: Math.round(10 + y * 8) } as CSSProperties;
  const block = <img className="os-block" src={ART.block} alt="" />;
  if (!e)
    return (
      <span className="os empty" style={style}>
        {block}
      </span>
    );
  const sym = e.slot === UNDEALT ? null : r.pool[e.slot].symbol;
  const fought = statusOf(r.status) !== "Open";
  const out = e.out_round > 0;
  const does = out ? `Out ${e.out_round}` : statusOf(r.status) === "Live" ? pct(move ?? null) : pct(Number(e.score) / 1e7);
  const man = pairOf(e.player, null, { a: picture }).a;
  return (
    <Link to={`/u/${e.player}`} className={`os ${out ? "ko" : ""} ${you ? "you" : ""} ${x > 0.01 ? "r" : ""}`} style={style} aria-label={`${you ? "You" : nameOf(names, e.player)}${fought ? `, ${does}` : ""}`}>
      {block}
      {many ? <Avatar address={e.player} size={56} /> : <img className="os-man" src={out ? (man.sit ?? man.ready) : man.ready} alt="" />}
      {sym && <CoinToken sym={sym} size={many ? 24 : 30} />}
      <span className="os-says">
        <Name name={you ? "You" : nameOf(names, e.player)} />
        {fought && <span className="num">{does}</span>}
        {tag && <KindTag a={e.player} />}
      </span>
    </Link>
  );
}

/** The last one standing, as they won. */
function Champion({ e }: { e: Entry }) {
  const man = pairOf(e.player, null, { a: usePicture(e.player) }).a;
  return (
    <Link to={`/u/${e.player}`} className="oval-champ" aria-label="The winner's profile">
      <img className="os-block" src={ART.block} alt="" />
      <img className="oval-win" src={man.win ?? man.ready} alt="" />
    </Link>
  );
}

function JoinRoyale({ r, onDone }: { r: Royale; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const taken = new Set(r.entries.filter((e) => e.picked).map((e) => e.slot));
  const [pick, setPick] = useState<number>(-1);
  const join = act(async (who) => {
    await mayPlay(r.stake);
    const tx = await agon.royale.join(r.id, who, pick < 0 ? undefined : pick);
    await w.send(tx, `Entered royale #${r.id} for ${stroopsToXlm(r.stake)} XLM`);
    onDone();
  });
  return (
    <>
      <div className="coin-grid" role="group" aria-label="Your coin">
        <button aria-pressed={pick < 0} onClick={() => setPick(-1)}>
          <img src={ART.lots} alt="" width={32} height={32} />
          Deal me
        </button>
        {r.pool.map((c, i) => (
          <button key={c.symbol} aria-pressed={pick === i} disabled={taken.has(i)} onClick={() => setPick(i)} title={taken.has(i) ? `${c.symbol} is taken` : c.symbol}>
            <CoinToken sym={c.symbol} size={32} />
            {c.symbol}
          </button>
        ))}
      </div>
      {pick >= 0 && <PriceChart small symbol={r.pool[pick].symbol} bet={{ up: true, start: Number(r.start_ts), end: Number(r.start_ts) + RESOLUTION }} />}
      <button className="btn lg block" disabled={!!w.busy} onClick={join}>
        {w.busy ? <span className="spinner" /> : null} Enter for {stroopsToXlm(r.stake)} XLM
      </button>
      <SignNote />
    </>
  );
}

function Draw({ r }: { r: Royale }) {
  const keeper = usePoll(() => api.keeper(), [], 30_000);
  const seeded = r.seed && r.seed.length && [...r.seed].some((b) => b !== 0);
  const hex = seeded ? Array.from(r.seed, (b) => b.toString(16).padStart(2, "0")).join("") : "";
  return (
    <>
      <h3>The draw</h3>
      <dl className="kv big">
        <dt>drand round</dt>
        <dd>
          <a className="link" href={`https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/${r.draw_round}`} target="_blank" rel="noreferrer">
            {String(r.draw_round)} ↗
          </a>
        </dd>
        <dt>Beacon commitment</dt>
        <dd>#{String(r.commit_id)}</dd>
        <dt>Seed</dt>
        <dd className="num">{seeded ? `${hex.slice(0, 16)}…` : "Not out yet"}</dd>
        <dt>Beacon contract</dt>
        <dd>
          <ContractLink id={TESTNET.beacon} />
        </dd>
        <dt>Royale contract</dt>
        <dd>
          <ContractLink id={contractFor("royale", r.id)} />
        </dd>
        <dt>Referee</dt>
        <dd>{keeper.data?.keeper ? `${PRODUCT}'s keeper, on` : "Anyone"}</dd>
      </dl>
      <details className="fold">
        <summary>Who deals the coins?</summary>
        <p>drand, a public randomness network. The royale committed to a round nobody knew yet, and the contract checks its signature on chain before the deal.</p>
        <p>Dealing and knockouts are open calls: if the keeper is late, anyone can make them.</p>
      </details>
    </>
  );
}
