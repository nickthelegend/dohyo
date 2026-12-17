import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Agon, DEPLOYMENT, RESOLUTION, market, priceToNumber, scorePct, statusOf, stroopsToXlm, type Clash, type Side } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, utc, clock, short } from "../lib/hooks";
import { AccountGate, ContractLink, Empty, ErrorBox, Loading, MarketSelect, SignNote, Who, Xlm } from "../components/common";
import { Countdown } from "../components/hud";
import { Coach } from "../components/Coach";

const agon = new Agon();

/** Live % move of one side between the start boundary and the latest Reflector price. */
function useLiveScore(side: Side | undefined, startTs: number, endTs: number, now: number) {
  const started = now >= startTs;
  const start = usePoll(() => (side && started ? agon.oracle.at(side.market, startTs) : Promise.resolve(null)), [side?.market.symbol, startTs, started], 30_000);
  const last = usePoll(() => (side && started ? agon.oracle.last(side.market) : Promise.resolve(null)), [side?.market.symbol, started], 20_000);
  if (!side || !start.data || !last.data) return null;
  const s = priceToNumber(start.data.price);
  const capped = Number(last.data.timestamp) > endTs ? null : last.data;
  const l = priceToNumber((capped ?? last.data).price);
  const move = ((l - s) / s) * 100 * (side.up ? 1 : -1);
  return { start: s, last: l, lastTs: Number(last.data.timestamp), move };
}

function hpWidth(a: number | null, b: number | null): [number, number] {
  if (a === null || b === null) return [100, 100];
  const d = a - b;
  // 1 percentage point of difference drains one bar fully: honest, simple, visible on a 5-minute move.
  const k = Math.min(1, Math.abs(d) / 1);
  return d >= 0 ? [100, Math.max(4, 100 - k * 96)] : [Math.max(4, 100 - k * 96), 100];
}

export default function ClashPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const now = useNow();
  const c = usePoll(() => agon.clash.get(BigInt(id)), [id, w.activity.length], 12_000);
  if (c.loading && !c.data) return <Loading label={`Loading clash #${id}`} />;
  if (c.error)
    return (
      <div className="wrap" style={{ padding: "32px var(--side)" }}>
        <ErrorBox error={/NotFound/.test(c.error) ? `There is no clash #${id}.` : c.error} onRetry={c.reload} />
      </div>
    );
  return <Fight c={c.data!} now={now} reload={c.reload} />;
}

function Fight({ c, now, reload }: { c: Clash; now: number; reload: () => void }) {
  const w = useWallet();
  const st = statusOf(c.status);
  const start = Number(c.start_ts);
  const end = start + c.rounds * RESOLUTION;
  const done = st === "Settled" || st === "Refunded";
  const a = useLiveScore(c.a, start, end, now);
  const b = useLiveScore(c.b_open && !c.joiner ? undefined : c.b, start, end, now);
  const aFinal = done && !c.stale ? Number(c.a_score) / 1e7 : null;
  const bFinal = done && !c.stale ? Number(c.b_score) / 1e7 : null;
  const aMove = aFinal ?? a?.move ?? null;
  const bMove = bFinal ?? b?.move ?? null;
  const [hpA, hpB] = hpWidth(aMove, bMove);
  const youA = w.address === c.creator;
  const youB = !!w.address && w.address === c.joiner;
  const phase = st === "Open" ? (now < start ? "Waiting for a challenger" : "Expired: nobody joined") : st === "Matched" ? (now < start ? "Fight starts" : now < end ? "Live" : "Waiting for the closing price") : st === "Settled" ? "Knockout" : st === "Refunded" ? (c.stale ? "Void: an oracle price was missing, both refunded" : "Draw: both refunded") : "Cancelled";

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="pagehead row between wrap-row">
        <div>
          <div className="label">
            <Link to="/play/clash">Clash</Link> · #{String(c.id)} · {c.rounds * 5} min · <Xlm v={c.stake} /> each
          </div>
          <h1>{phase}</h1>
        </div>
        {st === "Matched" && now < start && <TimerBlock label="Bell in" sec={start - now} />}
        {st === "Matched" && now >= start && now < end && <TimerBlock label="Final bell in" sec={end - now} />}
        {st === "Open" && now < start && <TimerBlock label="Joins close in" sec={start - now} />}
      </div>

      <section className="vs" aria-label="Fight">
        <Corner which="a" side={c.a} who={c.creator} you={youA} move={aMove} hp={hpA} live={a} final={done} won={c.winner === c.creator} startPx={done ? c.a_start : null} endPx={done ? c.a_end : null} />
        <div className="vs-mid">
          <span className="slash" />
          <span className="display">VS</span>
          <span className="slash" />
        </div>
        <Corner which="b" side={c.b_open && !c.joiner ? undefined : c.b} who={c.joiner ?? null} you={youB} move={bMove} hp={hpB} live={b} final={done} won={!!c.winner && c.winner === c.joiner} startPx={done ? c.b_start : null} endPx={done ? c.b_end : null} />
      </section>

      <div className="split" style={{ marginTop: 20 }}>
        <div className="stack" style={{ gap: 20 }}>
          {st === "Open" && now < start && !youA && (
            <AccountGate why="Take the other corner with a passkey account.">
              <JoinCard c={c} onDone={reload} />
            </AccountGate>
          )}
          {done && <ShareCard c={c} />}
          <Rules c={c} start={start} end={end} />
        </div>
        <aside className="stack" style={{ gap: 20 }}>
          <Actions c={c} now={now} start={start} end={end} onDone={reload} />
          <Coach context={{ clash: Number(c.id) }} suggestions={["Explain this fight's score so far", `How has ${c.a.market.symbol} moved in the last hour?`]} />
        </aside>
      </div>
    </div>
  );
}

function TimerBlock({ label, sec }: { label: string; sec: number }) {
  return <Countdown label={label} sec={sec} />;
}

function Corner(props: {
  which: "a" | "b";
  side?: Side;
  who: string | null;
  you: boolean;
  move: number | null;
  hp: number;
  live: ReturnType<typeof useLiveScore>;
  final: boolean;
  won: boolean;
  startPx: bigint | null;
  endPx: bigint | null;
}) {
  const { which, side, who, you, move, hp, live, final, won } = props;
  const color = which === "a" ? "var(--volt)" : "var(--crimson)";
  const mood = final && won ? "flex" : final && !won && who ? "cry" : who ? "angry" : "salute";
  return (
    <div className={`corner ${which}`}>
      <div className={`corner-art ${who ? "" : "empty"}`} aria-hidden="true">
        {final && won && <img className="ko-burst" src="/art/kit/ko-burst.png" alt="" />}
        <img className="corner-fighter" src={`/art/kit/fighter-${mood}.png`} alt="" />
      </div>
      <div className="hp" role="meter" aria-label={`Corner ${which.toUpperCase()} health`} aria-valuenow={Math.round(hp)} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${hp}%` }} />
      </div>
      <div className="stack" style={{ gap: 6, marginTop: 16, alignItems: which === "b" ? "flex-end" : "flex-start" }}>
        <span className="label">
          Corner {which.toUpperCase()} {you && <span className="tag live" style={{ height: 20, marginLeft: 6 }}>you</span>}
        </span>
        {side ? (
          <span className="asset">
            {side.market.symbol} <span style={{ color: side.up ? "var(--volt)" : "var(--crimson)" }}>{side.up ? "▲" : "▼"}</span>
          </span>
        ) : (
          <span className="asset dim">?</span>
        )}
        <span className="muted" style={{ fontSize: 14 }}>
          {side ? `${market(side.market.symbol).name} ${side.up ? "up" : "down"}` : "Challenger picks"}
        </span>
        <span>
          <Who a={who} />
        </span>
        <span className="score" style={{ color }}>
          {move === null ? "—" : `${move >= 0 ? "+" : ""}${move.toFixed(3)}%`}
          {final && won && <span className="tag live" style={{ marginLeft: 8 }}>winner</span>}
        </span>
        {final && props.startPx !== null && props.startPx > 0n ? (
          <span className="mono dim">
            ${priceToNumber(props.startPx).toPrecision(6)} → ${priceToNumber(props.endPx!).toPrecision(6)}
          </span>
        ) : live ? (
          <span className="mono dim">
            ${live.start.toPrecision(6)} → ${live.last.toPrecision(6)} <span title="latest Reflector record">({utc(live.lastTs)})</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function JoinCard({ c, onDone }: { c: Clash; onDone: () => void }) {
  const w = useWallet();
  const [sym, setSym] = useState(c.a.market.symbol === "BTC" ? "ETH" : "BTC");
  const [up, setUp] = useState(true);
  const invited = c.invited && c.invited !== w.address;
  const join = async () => {
    const side = c.b_open ? { market: { feed: market(sym).feed, symbol: sym }, up } : c.b;
    const tx = await agon.clash.join(c.id, w.address!, side);
    await w.send(tx, `Joined clash #${c.id} for ${stroopsToXlm(c.stake)} XLM`);
    onDone();
  };
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Take corner B</span>
        <Xlm v={c.stake} />
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        {invited ? (
          <ErrorBox error={`This challenge is reserved for ${short(c.invited!)}.`} />
        ) : c.b_open ? (
          <>
            <div className="field">
              <label className="label" htmlFor="join-asset">
                Your asset
              </label>
              <MarketSelect id="join-asset" value={sym} onChange={setSym} />
            </div>
            <div className="seg" role="group" aria-label="Your direction">
              <button className="up" aria-pressed={up} onClick={() => setUp(true)}>
                ▲ Up
              </button>
              <button className="down" aria-pressed={!up} onClick={() => setUp(false)}>
                ▼ Down
              </button>
            </div>
          </>
        ) : (
          <p style={{ margin: 0 }}>
            You fight as <b>{c.b.market.symbol}</b> <span className={c.b.up ? "up" : "down"}>{c.b.up ? "up" : "down"}</span>.
          </p>
        )}
        <button className="btn red lg block" disabled={!!w.busy || !!invited} onClick={() => join().catch(w.report)}>
          Lock {stroopsToXlm(c.stake)} XLM and fight
        </button>
        <SignNote />
      </div>
    </section>
  );
}

function Actions({ c, now, start, end, onDone }: { c: Clash; now: number; start: number; end: number; onDone: () => void }) {
  const w = useWallet();
  const st = statusOf(c.status);
  const keeper = usePoll(() => api.keeper(), [], 30_000);
  const canSettle = st === "Matched" && now >= end + 20;
  const canCancel = (st === "Open" && (w.address === c.creator || now >= start)) || (st === "Matched" && now >= end + 86400);
  const settle = async () => {
    const tx = await agon.clash.settle(c.id);
    await w.send(tx, `Settled clash #${c.id}`);
    onDone();
  };
  const cancel = async () => {
    const tx = await agon.clash.cancel(c.id);
    await w.send(tx, `Cancelled clash #${c.id}`);
    onDone();
  };
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Settlement</span>
        <ContractLink id={DEPLOYMENT.clash!} />
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <dl className="kv">
          <dt>Start boundary</dt>
          <dd>{utc(start)}</dd>
          <dt>End boundary</dt>
          <dd>{utc(end)}</dd>
          <dt>Pot</dt>
          <dd>{stroopsToXlm(c.stake * (c.joiner ? 2n : 1n))} XLM</dd>
          {c.winner && (
            <>
              <dt>Winner</dt>
              <dd>
                <Who a={c.winner} />
              </dd>
            </>
          )}
        </dl>
        {canSettle && (
          <>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Anyone can settle once Reflector has the end price. {keeper.data?.keeper ? "Agon's keeper also settles automatically." : ""}
            </p>
            <AccountGate why="Settling needs a signed transaction.">
              <button className="btn primary block" disabled={!!w.busy} onClick={() => settle().catch(w.report)}>
                Settle now
              </button>
            </AccountGate>
          </>
        )}
        {st === "Matched" && now < end + 20 && <p className="dim" style={{ margin: 0, fontSize: 13 }}>Settles after the end boundary once Reflector publishes it (usually under a minute).</p>}
        {canCancel && w.address && (
          <button className="btn ghost block" disabled={!!w.busy} onClick={() => cancel().catch(w.report)}>
            {st === "Open" ? "Cancel and refund" : "Refund (oracle never answered)"}
          </button>
        )}
      </div>
    </section>
  );
}

function ShareCard({ c }: { c: Clash }) {
  const url = api.cardUrl(c.id);
  const page = `${location.origin}/clash/${c.id}`;
  const [copied, setCopied] = useState(false);
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Share card</span>
        <span className="dim" style={{ fontSize: 12 }}>rendered from the on-chain result</span>
      </div>
      <div className="card-body stack">
        <img src={url} alt={`Clash #${c.id} result card`} style={{ width: "100%", borderRadius: 4, border: "1px solid var(--line)" }} />
        <div className="row wrap-row">
          <button
            className="btn sm"
            onClick={() =>
              navigator.clipboard.writeText(page).then(
                () => setCopied(true),
                () => setCopied(false),
              )
            }
          >
            {copied ? "Link copied" : "Copy link"}
          </button>
          <a className="btn sm ghost" href={url} target="_blank" rel="noreferrer" download={`agon-clash-${c.id}.svg`}>
            Open card
          </a>
        </div>
      </div>
    </section>
  );
}

function Rules({ c, start, end }: { c: Clash; start: number; end: number }) {
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">How this fight is scored</span>
      </div>
      <div className="card-body stack" style={{ gap: 8, fontSize: 14 }}>
        <p style={{ margin: 0 }}>
          Each corner's score is its asset's % move from the Reflector price at <span className="mono">{utc(start)}</span> to the price at <span className="mono">{utc(end)}</span>, flipped for a down call. The contract reads both prices itself with <span className="mono">price(asset, timestamp)</span>, so nobody can time the result.
        </p>
        <p className="muted" style={{ margin: 0 }}>
          Higher score takes both stakes in one transfer. Equal scores, or a boundary Reflector never published, refund both. Health bars drain by the live score gap (1 point of % difference empties a bar); they are a view of the same numbers, not a separate game.
        </p>
        {c.stale && <ErrorBox error="An oracle price for one of the boundaries was missing, so the contract refunded both corners." />}
      </div>
    </section>
  );
}

export function NoClash() {
  return <Empty title="No such clash" art="/art/mascot-ko.png" />;
}
