/**
 * One royale: the fighters on the ring around the pot, each with their coin and score. The knocked out fade where they
 * stood. One row under the ring holds the thing you can do now; the drand draw and the referee are in Details.
 */
import { ART } from "../art";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { contractFor, PRODUCT, RESOLUTION, TESTNET, closesAt, UNDEALT, fetchRound, uncompressG1, statusOf, stroopsToXlm, type Royale, type Entry } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { mayPlay } from "../lib/limits";
import { api } from "../lib/server";
import { usePoll, useMedia, useNow, clock } from "../lib/hooks";
import { agon } from "../lib/arena";
import { bare, ContractLink, ErrorBox, KindTag, Loading, SignNote, nameOf, useNames } from "../components/common";
import { Avatar, CoinToken, LiveDot } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import { PriceChart } from "../components/PriceChart";
import { kindOfAll } from "../lib/demo";
import { pct } from "../lib/live";

export default function RoyalePage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const r = usePoll(() => agon.royale.get(BigInt(id)), [id, w.activity.length], 10_000);
  if (r.loading && !r.data) return <Loading label={`Loading royale #${id}`} />;
  if (r.error)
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
  // The ring is upright on a phone, so there is more room between the pot and whoever stands above and below it.
  const upright = useMedia("(max-width: 699px)");
  const [sheet, setSheet] = useState<"join" | "details" | null>(null);
  const st = statusOf(r.status);
  const start = Number(r.start_ts);
  const nextKo = start + (r.round + 1) * RESOLUTION;
  const alive = r.entries.filter((e) => e.out_round === 0);
  const mine = r.entries.find((e) => e.player === w.address);
  const kind = kindOfAll(r.entries.map((e) => e.player));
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
  const [middle, reach] = seats.length > 8 ? [56, 27] : upright ? [53, 25] : [55, 20];
  const canStart = st === "Open" && now >= start + 8;
  const canAdvance = st === "Live" && now >= nextKo + 20;
  const line = joining ? (
    <>
      Joining closes in <b className="num">{clock(closesAt(start) - now)}</b>
    </>
  ) : st === "Open" && now < start ? (
    <>
      The deal in <b className="num">{clock(start - now)}</b>
    </>
  ) : st === "Open" ? (
    "Dealing the coins"
  ) : st === "Live" ? (
    <>
      <LiveDot /> Next knockout {now < nextKo ? <b className="num">{clock(nextKo - now)}</b> : "now"}
    </>
  ) : st === "Finished" ? (
    r.winner === w.address ? "You win" : `${bare(nameOf(names, r.winner))} wins`
  ) : (
    "Every entry went back"
  );
  return (
    <div className="screen royale">
      <Bar back="/play/royale" title={`Royale #${r.id}`} />
      <section className={`oval ${seats.length > 8 ? "many" : ""}`} aria-label={joining ? `${r.entries.length} of ${r.max_players} seats taken` : `${alive.length} standing`}>
        <Floor />
        {seats.map((e, i) => {
          // The first place stands at the bottom, nearest to you.
          const a = Math.PI / 2 + (i / seats.length) * Math.PI * 2;
          return <Seat key={e?.player ?? `s${i}`} e={e} r={r} you={!!e && e.player === w.address} tag={!kind} x={50 + Math.cos(a) * 33} y={middle + Math.sin(a) * reach} />;
        })}
        <div className="oval-mid">
          <p className="big-pot num">
            {stroopsToXlm(r.stake * BigInt(r.entries.length), 0)} <span>XLM pot</span>
          </p>
          <p>{line}</p>
          {kind && <span className="chip-tag">{kind}</span>}
        </div>
      </section>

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
        <div className="standings">
          {byPlace(r).map((e, i) => (
            <Link key={e.player} to={`/u/${e.player}`} className={e.out_round ? "ko" : ""}>
              <i className="num">{joining ? "" : i + 1}</i>
              <Avatar address={e.player} size={36} />
              <span className="grow">
                <b className="lines-1">{nameOf(names, e.player)}</b>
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

/** A point on the round floor, as a fraction `t` of the way round and `r` out from the middle. The box squashes it into an oval. */
const at = (t: number, r: number) => `${(500 + Math.cos(t * Math.PI * 2) * r).toFixed(1)} ${(500 + Math.sin(t * Math.PI * 2) * r).toFixed(1)}`;
const line = (pts: [number, number][]) => pts.map(([t, r], i) => `${i ? "L" : "M"}${at(t, r)}`).join("");

const RIM = 494;
const STONE = 436;
/** The Greek key on the rim: one hook, repeated all the way round. */
const HOOK: [number, number][] = [[0, 0], [0, 1], [0.76, 1], [0.76, 0.32], [0.36, 0.32], [0.36, 0.66]];
const KEYS = 66;
const KEY = Array.from({ length: KEYS }, (_, k) => line(HOOK.map(([u, v]) => [(k + u) / KEYS, STONE + 11 + v * (RIM - STONE - 22)]))).join("");
/** The joints between the floor stones: an outer course and an inner one, laid like bricks. */
const JOINTS = [...Array.from({ length: 18 }, (_, k) => line([[(k + 0.5) / 18, 312], [(k + 0.5) / 18, STONE]])), ...Array.from({ length: 11 }, (_, k) => line([[k / 11, 196], [k / 11, 312]]))].join("");
const CRACKS = [
  [[0.06, 430], [0.075, 398], [0.066, 366], [0.088, 338]],
  [[0.41, 196], [0.4, 232], [0.422, 262], [0.41, 300]],
  [[0.57, 432], [0.582, 404], [0.57, 380]],
  [[0.645, 312], [0.66, 284], [0.65, 252], [0.67, 226]],
  [[0.86, 434], [0.848, 400], [0.866, 372], [0.852, 340], [0.87, 316]],
  [[0.31, 420], [0.322, 388], [0.312, 356]],
].map((c) => line(c as [number, number][])).join("");

/** The ring everyone stands on: paved stone inside a gold key, like the one in the arena art. */
function Floor() {
  return (
    <svg className="oval-floor" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <radialGradient id="stone">
          <stop offset="0" stopColor="#0a3a45" />
          <stop offset="1" stopColor="#031a20" />
        </radialGradient>
      </defs>
      <circle className="of-base" cx="500" cy="522" r={RIM} />
      <circle className="of-rim" cx="500" cy="500" r={RIM} />
      <path className="of-key" d={KEY} />
      <circle className="of-stone" cx="500" cy="500" r={STONE} fill="url(#stone)" />
      <circle className="of-joint" cx="500" cy="500" r={312} />
      <circle className="of-joint" cx="500" cy="500" r={196} />
      <path className="of-joint" d={JOINTS} />
      <path className="of-crack" d={CRACKS} />
    </svg>
  );
}

/** One place on the ring: the fighter, their coin, and where they stand. */
function Seat({ e, r, you, tag, x, y }: { e: Entry | null; r: Royale; you: boolean; tag: boolean; x: number; y: number }) {
  const names = useNames();
  const place = { left: `${x}%`, top: `${y}%` };
  if (!e)
    return (
      <span className="os empty" style={place}>
        <span className="seat" />
      </span>
    );
  const won = r.winner === e.player;
  const sym = e.slot === UNDEALT ? null : r.pool[e.slot].symbol;
  const fought = statusOf(r.status) !== "Open";
  return (
    <Link to={`/u/${e.player}`} className={`os ${e.out_round ? "ko" : ""} ${won ? "won" : ""}`} style={place} aria-label={`${you ? "You" : nameOf(names, e.player)}${fought ? `, ${e.out_round ? `Out ${e.out_round}` : pct(Number(e.score) / 1e7)}` : ""}`}>
      <span className="os-face">
        <Avatar address={e.player} size={won ? 108 : 84} ring={won ? "gold" : you ? "you" : undefined} />
        {sym && <CoinToken sym={sym} size={32} />}
      </span>
      <b className="lines-1">{you ? "You" : nameOf(names, e.player)}</b>
      {fought && <span className="num">{e.out_round ? `Out ${e.out_round}` : pct(Number(e.score) / 1e7)}</span>}
      {tag && <KindTag a={e.player} />}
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
