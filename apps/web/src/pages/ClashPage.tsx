/**
 * One clash: Clashy's live duel screen (big countdown, the two faces on a tug bar, both scores, the price
 * chart) and its result screen (win/lose art, the amount, "Clash again"). Everything is read from the Clash
 * contract and Reflector; scores are coloured by their sign, not by corner.
 */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DEPLOYMENT, RESOLUTION, market, priceToNumber, statusOf, stroopsToXlm, type Clash, type Side } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api } from "../lib/server";
import { usePoll, useNow, utc, clock, short } from "../lib/hooks";
import { agon, phaseOf } from "../lib/arena";
import { AccountGate, CoinPicker, ContractLink, ErrorBox, Loading, SignNote, Who, Xlm, useNames, nameOf } from "../components/common";
import { ART, AreaChart, Avatar, BackBtn, BalancePill, CoinToken, DirPick, LivePill } from "../components/ui";
import { Coach } from "../components/Coach";

export default function ClashPage() {
  const { id = "" } = useParams();
  const w = useWallet();
  const now = useNow();
  const c = usePoll(() => agon.clash.get(BigInt(id)), [id, w.activity.length], 12_000);
  if (c.loading && !c.data) return <Loading label={`Loading clash #${id}`} />;
  if (c.error)
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/clash" />
        </div>
        <ErrorBox error={/NotFound/.test(c.error) ? `There is no clash #${id}.` : c.error} onRetry={c.reload} />
      </div>
    );
  return <Fight c={c.data!} now={now} reload={c.reload} />;
}

/** Live % move of one side between the start boundary and the latest Reflector price. */
function useLiveScore(side: Side | undefined, startTs: number, endTs: number, now: number) {
  const started = now >= startTs;
  const start = usePoll(() => (side && started ? agon.oracle.at(side.market, startTs) : Promise.resolve(null)), [side?.market.symbol, startTs, started], 30_000);
  const last = usePoll(() => (side && started ? agon.oracle.last(side.market) : Promise.resolve(null)), [side?.market.symbol, started], 20_000);
  if (!side || !start.data || !last.data) return null;
  const s = priceToNumber(start.data.price);
  const l = priceToNumber(last.data.price);
  const move = ((l - s) / s) * 100 * (side.up ? 1 : -1);
  return { start: s, last: l, lastTs: Math.min(Number(last.data.timestamp), endTs), move };
}

const pct = (m: number | null) => (m === null ? "—" : `${m >= 0 ? "+" : "−"}${Math.abs(m).toFixed(3)}%`);
const signCls = (m: number | null) => (m === null ? "dim" : m > 0 ? "up" : m < 0 ? "down" : "");

function Fight({ c, now, reload }: { c: Clash; now: number; reload: () => void }) {
  const w = useWallet();
  const names = useNames();
  const st = statusOf(c.status);
  const ph = phaseOf(c, now);
  const start = Number(c.start_ts);
  const end = start + c.rounds * RESOLUTION;
  const done = st === "Settled" || st === "Refunded";
  const bSide = c.b_open && !c.joiner ? undefined : c.b;
  const a = useLiveScore(c.a, start, end, now);
  const b = useLiveScore(bSide, start, end, now);
  const aMove = done && !c.stale ? Number(c.a_score) / 1e7 : (a?.move ?? null);
  const bMove = done && !c.stale ? Number(c.b_score) / 1e7 : (b?.move ?? null);
  const diff = aMove !== null && bMove !== null ? aMove - bMove : 0;
  // 1 point of % difference pulls the bar fully to one side: the same numbers as the scores, drawn.
  const aShare = 50 + Math.max(-1, Math.min(1, diff)) * 46;
  const youA = !!w.address && w.address === c.creator;
  const youB = !!w.address && w.address === c.joiner;
  const sec = ph === "open" || ph === "waiting" ? start - now : ph === "live" ? end - now : 0;
  const countLabel = ph === "open" ? "Joins close in" : ph === "waiting" ? "Bell in" : ph === "live" ? "Final bell in" : "";

  return (
    <div className="page narrow">
      <div className="title-row">
        <BackBtn to="/play/clash" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <div className="banner scene" style={{ marginBottom: 12 }}>
        <img src={ART.clashScene} alt="" width={1280} height={853} />
      </div>

      <section className="duel" aria-label={`Clash ${c.id}`}>
        {done ? (
          <Result c={c} you={w.address} aMove={aMove} bMove={bMove} />
        ) : (
          <>
            <div style={{ display: "flex", justifyContent: "center" }}>
              {ph === "live" ? <LivePill /> : <span className="live-pill" style={{ background: "var(--s2)", color: "var(--muted)" }}>{ph === "open" ? "OPEN CHALLENGE" : ph === "waiting" ? "MATCHED" : ph === "settling" ? "SETTLING" : ph === "expired" ? "EXPIRED" : "CANCELLED"}</span>}
            </div>
            {ph === "waiting" || ph === "settling" || ph === "expired" ? (
              <img className="duel-art float" src={ph === "waiting" ? ART.wait : ph === "settling" ? ART.bell : ART.refund} alt="" width={96} height={96} style={{ marginTop: 10 }} />
            ) : null}
            {sec > 0 ? (
              <>
                <div className={`count ${sec >= 600 ? "small" : ""}`} role="timer" aria-label={`${countLabel} ${clock(sec)}`}>
                  {sec < 60 ? sec : clock(sec)}
                </div>
                <p className="t-small" style={{ marginTop: 6 }}>
                  {countLabel} · Clash #{String(c.id)} · {c.rounds * 5} min · {stroopsToXlm(c.stake)} XLM each
                </p>
              </>
            ) : (
              <>
                <div className="count small">{ph === "settling" ? "Bell" : ph === "expired" ? "No rival" : "—"}</div>
                <p className="t-small" style={{ marginTop: 6 }}>
                  {ph === "settling" ? "Waiting for Reflector's closing price, then anyone can settle." : ph === "expired" ? "Nobody took the other corner before the start. The creator gets the stake back." : `Clash #${String(c.id)}`}
                </p>
              </>
            )}
          </>
        )}

        <div className="tug">
          <Avatar address={c.creator} size={48} ring={youA ? "you" : "gold"} />
          <div className="tug-bar" role="meter" aria-label="Who is ahead" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(aShare)}>
            <i style={{ width: `${aShare}%` }} />
          </div>
          {c.joiner ? <Avatar address={c.joiner} size={48} ring={youB ? "you" : "opp"} /> : <span className="av" style={{ width: 54, height: 54, border: "2px dashed var(--s4)", background: "var(--s3)" }} aria-label="Open seat" />}
        </div>

        <div className="duel-sides">
          <Corner side={c.a} who={c.creator} move={aMove} you={youA} live={a} done={done} startPx={c.a_start} endPx={c.a_end} stale={c.stale} />
          <Corner side={bSide} who={c.joiner ?? null} move={bMove} you={youB} live={b} done={done} startPx={c.b_start} endPx={c.b_end} stale={c.stale} />
        </div>

        <PriceCard side={c.a} start={start} end={end} now={now} stored={done && !c.stale && c.a_start > 0n} />
        {bSide && bSide.market.symbol !== c.a.market.symbol && <PriceCard side={bSide} start={start} end={end} now={now} stored={done && !c.stale && c.b_start > 0n} />}
      </section>

      <div className="stack" style={{ gap: 12, marginTop: 18 }}>
        {ph === "open" && !youA && (
          <AccountGate why="Take the other corner with a passkey account.">
            <JoinCard c={c} onDone={reload} />
          </AccountGate>
        )}
        {ph === "open" && youA && (
          <div className="card pad" style={{ textAlign: "center" }}>
            <img className="state-art float" src={ART.search} alt="" width={96} height={96} />
            <div className="t-label">Waiting for a rival</div>
            <p className="t-small" style={{ marginTop: 4 }}>Send this page to a friend. Their passkey locks the same {stroopsToXlm(c.stake)} XLM and the fight starts at {utc(start)}.</p>
            <CopyLink label="Copy challenge link" />
          </div>
        )}
        {done && (
          <>
            <Link to="/play/clash" className="btn white block" style={{ height: 52 }}>
              Clash again
            </Link>
            <ShareCard c={c} />
          </>
        )}
        <Actions c={c} now={now} start={start} end={end} onDone={reload} names={names} />
        <Rules c={c} start={start} end={end} />
        <Coach context={{ clash: Number(c.id) }} suggestions={["Explain this fight's score so far", `How has ${c.a.market.symbol} moved in the last hour?`]} />
      </div>
    </div>
  );
}

function Corner(props: { side?: Side; who: string | null; move: number | null; you: boolean; live: ReturnType<typeof useLiveScore>; done: boolean; startPx: bigint; endPx: bigint; stale: boolean }) {
  const { side, who, move, you, live, done } = props;
  return (
    <div style={{ minWidth: 0 }}>
      <div className={`duel-score ${signCls(move)}`}>{pct(move)}</div>
      <div className="t-label lines-1" style={{ marginTop: 2 }}>
        {who ? <Who a={who} you={you ? who : null} /> : <span className="dim">Open seat</span>}
      </div>
      <div className="t-small lines-1">
        {side ? (
          <>
            {market(side.market.symbol).name} · <span className={side.up ? "up" : "down"}>{side.up ? "▲ up" : "▼ down"}</span>
          </>
        ) : (
          "The challenger picks"
        )}
      </div>
      <div className="t-small num lines-1" style={{ fontSize: 12.5 }}>
        {done && !props.stale && props.startPx > 0n ? `$${priceToNumber(props.startPx).toPrecision(6)} → $${priceToNumber(props.endPx).toPrecision(6)}` : live ? `$${live.start.toPrecision(6)} → $${live.last.toPrecision(6)}` : side ? "scores start at the bell" : ""}
      </div>
    </div>
  );
}

function Result({ c, you, aMove, bMove }: { c: Clash; you: string | null; aMove: number | null; bMove: number | null }) {
  const names = useNames();
  const st = statusOf(c.status);
  const inIt = !!you && (you === c.creator || you === c.joiner);
  const won = !!c.winner && c.winner === you;
  const lost = inIt && !!c.winner && !won;
  const art = c.winner ? (won ? ART.win : lost ? ART.ko : ART.trophy) : c.stale || st === "Refunded" ? ART.refund : ART.draw;
  const title = !c.winner ? (c.stale ? "Void" : st === "Refunded" ? "Dead heat" : "Draw") : won ? "You won" : lost ? "You lost" : `${nameOf(names, c.winner)} won`;
  return (
    <div>
      <img className="result-art float" src={art} alt="" width={180} height={180} />
      <div className={`result-title ${won ? "up" : lost ? "down" : ""}`}>{title}</div>
      <div className={`result-amt ${won ? "up" : lost ? "down" : ""}`}>
        {!c.winner ? "Both refunded" : won ? `+${stroopsToXlm(c.stake * 2n)} XLM` : lost ? `−${stroopsToXlm(c.stake)} XLM` : `${stroopsToXlm(c.stake * 2n)} XLM pot`}
      </div>
      <p className="t-small" style={{ marginTop: 6 }}>
        Clash #{String(c.id)} · {c.a.market.symbol} {pct(aMove)} vs {c.b.market.symbol} {pct(bMove)}
        {c.stale ? " · an oracle price was missing, so the contract refunded both" : ""}
      </p>
    </div>
  );
}

function PriceCard({ side, start, end, now, stored }: { side: Side; start: number; end: number; now: number; stored: boolean }) {
  // Live: Reflector's latest records. Over: the fight's own window, read boundary by boundary.
  const over = now >= end;
  const hist = usePoll(
    async () => {
      if (!over) return (await agon.oracle.history(side.market, 14)).slice().reverse();
      const ts: number[] = [];
      for (let t = start - 6 * RESOLUTION; t <= end; t += RESOLUTION) ts.push(t);
      return (await Promise.all(ts.map((t) => agon.oracle.at(side.market, t)))).filter((p): p is NonNullable<typeof p> => !!p);
    },
    [side.market.symbol, over ? end : Math.floor(now / 60)],
    0,
  );
  const pts = (hist.data ?? []).filter((p) => Number(p.timestamp) <= Math.max(end, start));
  const idx = pts.findIndex((p) => Number(p.timestamp) >= start);
  const vals = pts.map((p) => priceToNumber(p.price));
  return (
    <div className="chart-card" style={{ textAlign: "left" }}>
      <div className="row between" style={{ marginBottom: 6 }}>
        <span className="row" style={{ gap: 8 }}>
          <CoinToken sym={side.market.symbol} size={24} />
          <span className="t-label">{side.market.symbol} / USD</span>
        </span>
        <span className="t-small">{over ? "Reflector · the fight's window" : "Reflector · 5-min records"}</span>
      </div>
      {hist.error ? (
        <ErrorBox error={hist.error} onRetry={hist.reload} />
      ) : hist.data && vals.length < 2 ? (
        <p className="t-small" style={{ padding: "40px 24px", textAlign: "center" }}>
          {!over
            ? "Reflector has no records for this window yet."
            : stored
              ? "Reflector's rolling history no longer covers this window. The start and end prices above are the ones the contract stored when it settled."
              : "Reflector's rolling history no longer covers this window."}
        </p>
      ) : (
        <AreaChart values={vals} labels={pts.map((p) => utc(p.timestamp))} startAt={idx < 0 ? vals.length - 1 : idx} h={200} fmt={(v) => v.toPrecision(5)} ariaLabel={`${side.market.symbol} price over ${vals.length} Reflector records; the dashed line is the start price`} />
      )}
    </div>
  );
}

function CopyLink({ label }: { label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn ghost block"
      style={{ marginTop: 12 }}
      onClick={() =>
        navigator.clipboard.writeText(location.href).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? "Link copied" : label}
    </button>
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
    <section className="card pad">
      <div className="row between">
        <h2 className="t-h2 row" style={{ gap: 8 }}><img src={ART.escrow} alt="" width={40} height={40} loading="lazy" />Take the other corner</h2>
        <Xlm v={c.stake} />
      </div>
      {invited ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={`This challenge is reserved for ${short(c.invited!)}.`} />
        </div>
      ) : c.b_open ? (
        <>
          <div className="field-label">Your coin</div>
          <CoinPicker value={sym} onChange={setSym} label="Your coin" />
          <div className="field-label">Your call</div>
          <DirPick up={up} onChange={setUp} sm />
        </>
      ) : (
        <p className="t-small" style={{ marginTop: 6 }}>
          You fight as <b style={{ color: "var(--ink)" }}>{c.b.market.symbol}</b> <span className={c.b.up ? "up" : "down"}>{c.b.up ? "▲ up" : "▼ down"}</span>.
        </p>
      )}
      <button className="btn opp lg block" style={{ marginTop: 14 }} disabled={!!w.busy || !!invited} onClick={() => join().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Lock {stroopsToXlm(c.stake)} XLM and fight
      </button>
      <SignNote />
    </section>
  );
}

function Actions({ c, now, start, end, onDone, names }: { c: Clash; now: number; start: number; end: number; onDone: () => void; names: Record<string, string> }) {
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
    <section className="card pad">
      <div className="row between">
        <h2 className="t-h2 row" style={{ gap: 8 }}><img src={ART.reflector} alt="" width={40} height={40} loading="lazy" />Settlement</h2>
        <ContractLink id={DEPLOYMENT.clash!} />
      </div>
      <dl className="kv" style={{ marginTop: 12 }}>
        <dt>Start boundary</dt>
        <dd>{utc(start)}</dd>
        <dt>End boundary</dt>
        <dd>{utc(end)}</dd>
        <dt>Pot</dt>
        <dd>{stroopsToXlm(c.stake * (c.joiner ? 2n : 1n))} XLM</dd>
        {c.winner && (
          <>
            <dt>Winner</dt>
            <dd>{nameOf(names, c.winner)}</dd>
          </>
        )}
      </dl>
      {canSettle && (
        <>
          <p className="note left">Anyone can settle once Reflector has the end price. {keeper.data?.keeper ? "Agon's keeper also settles automatically." : ""}</p>
          <div style={{ marginTop: 10 }}>
            <AccountGate why="Settling needs a signed transaction.">
              <button className="btn block" disabled={!!w.busy} onClick={() => settle().catch(w.report)}>
                Settle now
              </button>
            </AccountGate>
          </div>
        </>
      )}
      {st === "Matched" && now < end + 20 && <p className="note left">Settles after the end boundary once Reflector publishes it (usually under a minute).</p>}
      {canCancel && w.address && (
        <button className="btn ghost block" style={{ marginTop: 10 }} disabled={!!w.busy} onClick={() => cancel().catch(w.report)}>
          {st === "Open" ? "Cancel and refund" : "Refund (oracle never answered)"}
        </button>
      )}
    </section>
  );
}

function ShareCard({ c }: { c: Clash }) {
  const url = api.cardUrl(c.id);
  const [failed, setFailed] = useState(false);
  return (
    <section className="card pad">
      <div className="row between">
        <h2 className="t-h2">Share the result</h2>
        <span className="t-small">drawn from the on-chain result</span>
      </div>
      {failed ? (
        <p className="t-small" style={{ marginTop: 8 }}>The share card comes from the Agon server, which isn't reachable right now.</p>
      ) : (
        <img src={url} alt={`Clash #${c.id} result card`} onError={() => setFailed(true)} style={{ width: "100%", borderRadius: 14, marginTop: 10, aspectRatio: "1200 / 630", objectFit: "cover", background: "var(--s3)" }} />
      )}
      <div className="grid2" style={{ marginTop: 10 }}>
        <CopyLink label="Copy link" />
        <a className="btn ghost" style={{ marginTop: 12 }} href={url} target="_blank" rel="noreferrer" download={`agon-clash-${c.id}.svg`}>
          Open card
        </a>
      </div>
    </section>
  );
}

function Rules({ c, start, end }: { c: Clash; start: number; end: number }) {
  return (
    <details className="card pad">
      <summary className="t-h2" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>How this fight is scored</summary>
      <div className="stack" style={{ gap: 8, marginTop: 10, fontSize: 14 }}>
        <p>
          Each corner's score is its coin's % move from the Reflector price at <b>{utc(start)}</b> to the price at <b>{utc(end)}</b>, flipped for a down call. The contract reads both prices itself with <code>price(asset, timestamp)</code>, so nobody can time the result.
        </p>
        <p className="t-small">The higher score takes both stakes in one transfer. Equal scores, or a boundary Reflector never published, refund both. The bar between the faces is the same score gap drawn (1 point of % difference pulls it fully across); scores are green when positive and red when negative.</p>
        {c.stale && <ErrorBox error="An oracle price for one of the boundaries was missing, so the contract refunded both corners." />}
      </div>
    </details>
  );
}
