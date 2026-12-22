/**
 * A room, in Clashy's trade-page layout (app/src/app/trade/*): the market header and big price, the chart,
 * the round's Up/Down pools as Long/Short, then recent rounds, the season podium and the room chat
 * (Clashy's chat bubbles; the chat is off-chain on the Agon server and says so).
 */
import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { DEPLOYMENT, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, type Room, type Round, type PricePoint } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api, type ChatMessage } from "../lib/server";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { agon } from "../lib/arena";
import { useTick } from "../lib/live";
import { AccountGate, ContractLink, ErrorBox, Loading, SignNote, Who, Xlm, useHouse, useNames, nameOf } from "../components/common";
import { ART, AreaChart, Avatar, BackBtn, BalancePill, CoinToken, DirPick, Pending, RankBadge, Seg, SkeletonRows, coinName } from "../components/ui";
import { Coach } from "../components/Coach";
import { Link } from "react-router-dom";
import { CountUp, m as mm, reveal, useGlide } from "../components/motion";

export default function RoomPage() {
  const { id = "" } = useParams();
  const room = usePoll(() => agon.rooms.room(Number(id)), [id], 0);
  if (room.loading && !room.data) return <Loading label={`Loading room #${id}`} />;
  if (room.error)
    return (
      <div className="page narrow">
        <div className="title-row">
          <BackBtn to="/play/rooms" />
        </div>
        <ErrorBox error={/RoomNotFound/.test(room.error) ? `There is no room #${id}.` : room.error} onRetry={room.reload} />
      </div>
    );
  return <RoomView room={room.data!} />;
}

function RoomView({ room }: { room: Room }) {
  const w = useWallet();
  const now = useNow();
  const period = Number(room.period);
  const lock = Math.ceil((now + 1) / period) * period;
  const [target, setTarget] = useState<number | null>(null);
  const lockTs = target && target >= lock ? target : lock;
  const round = usePoll(() => agon.rooms.round(room.id, lockTs), [room.id, lockTs, w.activity.length], 10_000);
  const hist = usePoll(() => agon.oracle.history(room.market, 24), [room.market.symbol, Math.floor(now / 60)], 0);
  const tick = useTick(room.market.symbol);
  const price = tick?.price ?? (hist.data?.[0] ? priceToNumber(hist.data[0].price) : null);

  return (
    <div className="page">
      <div className="title-row">
        <BackBtn to="/play/rooms" />
        <BalancePill balance={w.balance} signedIn={!!w.address} />
      </div>
      <section className="scene-head short room-head">
        <img src={ART.arena} alt="" width={1536} height={1024} />
        <div className="sh-body">
          <div className="row" style={{ gap: 12 }}>
            <CoinToken sym={room.market.symbol} size={48} />
            <span>
              <b style={{ display: "block", fontSize: 22, letterSpacing: "-0.4px" }}>{room.name}</b>
              <span className="t-small">
                {coinName(room.market.symbol)}, {period / 60}-minute rounds
              </span>
            </span>
          </div>
          <h1 className="num">{price === null ? "…" : `$${price.toPrecision(6)}`}</h1>
          <p className="sh-line">
            Round locks in <b className="num sh-clock">{clock(lock - now)}</b>
          </p>
        </div>
      </section>
      <div className="cols areas fight-cols">
        <div className="a-top">
          <PriceCard room={room} hist={hist.data} error={hist.error} />
        </div>
        <div className="side a-act stack" style={{ gap: 12 }}>
          <section className="panel">
            <div className="row between">
              <h2>Round locking {utc(lockTs)}</h2>
              <span className="num" style={{ fontSize: 20, fontWeight: 700 }}>{clock(lockTs - now)}</span>
            </div>
            <div style={{ marginTop: 12 }}>
              <Seg sm label="Which round" value={lockTs - lock} onChange={(k) => setTarget(lock + k)} items={[0, 1, 2].map((k) => ({ key: k * period, label: k === 0 ? "Next" : `+${k}` }))} />
            </div>
            <div style={{ marginTop: 14 }}>{round.error ? <ErrorBox error={round.error} onRetry={round.reload} /> : <Pools r={round.data} />}</div>
            <p className="note left">
              Up wins if {room.market.symbol} at {utc(lockTs + period)} is above its price at {utc(lockTs)}. Winners split the whole pool pro rata; flat, one-sided or missing prices refund everyone.
            </p>
            <div style={{ marginTop: 12 }}>
              <AccountGate why="Bet with a passkey account.">
                <BetForm room={room} lockTs={lockTs} round={round.data} onDone={round.reload} />
              </AccountGate>
            </div>
          </section>
        </div>
        <div className="a-rest stack" style={{ gap: 12 }}>
          <RecentRounds room={room} lock={lock} />
          <Leaderboard room={room} />
          <Chat room={room} />
          <Coach context={{ room: room.id, market: room.market.symbol }} suggestions={[`How has ${room.market.symbol} moved over the last hour?`, "Explain the pools for the next round"]} />
        </div>
      </div>
    </div>
  );
}

function Pools({ r }: { r?: Round }) {
  const { house } = useHouse();
  if (!r) return <div className="skel" style={{ height: 78 }} />;
  const up = Number(r.up_pool);
  const dn = Number(r.down_pool);
  const tot = up + dn;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="splitbar" style={{ height: 12, borderRadius: 6 }}>
        <i className="u" style={{ width: tot ? `${(up / tot) * 100}%` : "50%", opacity: tot ? 1 : 0.25 }} />
        <i className="d" style={{ width: tot ? `${(dn / tot) * 100}%` : "50%", opacity: tot ? 1 : 0.25 }} />
      </div>
      <div className="grid2">
        <div className="stat">
          <div className="k up">▲ Up pool</div>
          <div className="v"><CountUp value={up} format={(n) => stroopsToXlm(Math.round(n))} /> XLM</div>
          <div className="t-small">{up && dn ? `pays ${(tot / up).toFixed(2)}x` : "—"}</div>
        </div>
        <div className="stat" style={{ textAlign: "right" }}>
          <div className="k down">Down pool ▼</div>
          <div className="v"><CountUp value={dn} format={(n) => stroopsToXlm(Math.round(n))} /> XLM</div>
          <div className="t-small">{up && dn ? `pays ${(tot / dn).toFixed(2)}x` : "—"}</div>
        </div>
      </div>
      <div className="t-small">{r.bettors.length ? `${r.bettors.length} player${r.bettors.length > 1 ? "s" : ""} in this round` : house?.ready ? "No bets yet. Go first and Talos, the house bot, takes the other side." : "No bets yet in this round."}</div>
    </div>
  );
}

function BetForm({ room, lockTs, round, onDone }: { room: Room; lockTs: number; round?: Round; onDone: () => void }) {
  const w = useWallet();
  // The market cards in the lobby link here with ?side=up or ?side=down.
  const [params] = useSearchParams();
  const [up, setUp] = useState(params.get("side") !== "down");
  const [amount, setAmount] = useState("1");
  const bal = usePoll(() => agon.rooms.balance(w.address!), [w.address, w.activity.length], 15_000);
  const mine = usePoll(() => agon.rooms.betOf(room.id, lockTs, w.address!), [room.id, lockTs, w.address, w.activity.length], 15_000);
  const useSession = !!w.session;
  const v = (() => {
    try {
      return xlmToStroops(amount || "0");
    } catch {
      return 0n;
    }
  })();
  const pool = round ? (up ? round.up_pool : round.down_pool) : 0n;
  const other = round ? (up ? round.down_pool : round.up_pool) : 0n;
  const est = v > 0n && other > 0n ? v + (other * v) / (pool + v) : null;
  const bet = async () => {
    const tx = await agon.rooms.bet(w.address!, room.id, lockTs, up, v);
    const label = `Bet ${amount} XLM ${up ? "Up" : "Down"} on ${room.market.symbol} (round ${utc(lockTs)})`;
    if (useSession) await w.sendWithSession(tx, label);
    else await w.send(tx, label);
    onDone();
    mine.reload();
    bal.reload();
  };
  const deposit = async () => {
    const tx = await agon.rooms.deposit(w.address!, xlmToStroops("5"));
    await w.send(tx, "Deposited 5 XLM to your room wallet");
    bal.reload();
  };
  const already = mine.data && mine.data.amount > 0n ? mine.data : null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between t-small">
        <span>Room wallet</span>
        <span style={{ color: "var(--ink)" }}>{bal.data === undefined ? "…" : <Xlm v={bal.data} />}</span>
      </div>
      {already && (
        <div className="ok">
          You're in: {stroopsToXlm(already.amount)} XLM <b>{already.up ? "Up" : "Down"}</b>. You can add more on the same side.
        </div>
      )}
      <DirPick up={up} onChange={setUp} sm lockUp={!!already && !already.up} lockDown={!!already && already.up} />
      <label className="stack" style={{ gap: 6 }}>
        <span className="t-small">Amount (XLM)</span>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <div className="row between t-small">
        <span>If right, at current pools</span>
        <span className="num" style={{ color: "var(--ink)" }}>{est === null ? "needs bets on both sides" : `${stroopsToXlm(est)} XLM`}</span>
      </div>
      {bal.data !== undefined && bal.data < v ? (
        <button className="btn block" disabled={!!w.busy} onClick={() => deposit().catch(w.report)}>
          Deposit 5 XLM to the room wallet
        </button>
      ) : (
        <button className={`btn lg block ${up ? "long" : "short"}`} disabled={!!w.busy || v <= 0n} onClick={() => bet().catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Bet {amount || 0} XLM {up ? "Up" : "Down"}
        </button>
      )}
      <SignNote session={useSession} />
      {!useSession && (
        <Link to="/me" className="link" style={{ fontSize: 14.5, textAlign: "center", minHeight: 36, display: "grid", placeItems: "center" }}>
          Start a Rooms session key to skip the passkey prompt ›
        </Link>
      )}
    </div>
  );
}

function PriceCard({ room, hist, error }: { room: Room; hist?: PricePoint[]; error: string | null }) {
  const pts = (hist ?? []).slice().reverse();
  const last = pts[pts.length - 1];
  const first = pts[0];
  const chg = last && first ? ((Number(last.price) - Number(first.price)) / Number(first.price)) * 100 : 0;
  const vals = pts.map((p) => priceToNumber(p.price));
  return (
    <section className="panel">
      <div className="row between wrap" style={{ gap: 8 }}>
        <h2>Reflector's prices</h2>
        <span className="t-small">
          {last && <b className={chg >= 0 ? "up" : "down"}>{`${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(3)}%`}</b>} over {pts.length} records, one every five minutes{last ? `, latest ${utc(last.timestamp)}` : ""}
        </span>
      </div>
      <div className="chart-card">{error ? <ErrorBox error={error} /> : <AreaChart values={vals} labels={pts.map((p) => utc(p.timestamp))} h={280} startAt={0} fmt={(v) => v.toPrecision(5)} ariaLabel={`${room.market.symbol} price over the last ${pts.length} Reflector records`} />}</div>
    </section>
  );
}

function RecentRounds({ room, lock }: { room: Room; lock: number }) {
  const w = useWallet();
  const period = Number(room.period);
  const locks = [1, 2, 3, 4, 5, 6].map((k) => lock - k * period);
  const rounds = usePoll(
    () => Promise.all(locks.map(async (l) => ({ l, r: await agon.rooms.round(room.id, l), mine: w.address ? await agon.rooms.betOf(room.id, l, w.address) : null }))),
    [room.id, lock, w.address, w.activity.length],
    20_000,
  );
  const now = useNow();
  const settle = async (l: number) => {
    const tx = await agon.rooms.settle(room.id, l);
    await w.send(tx, `Settled room ${room.id} round ${utc(l)}`);
    rounds.reload();
  };
  const played = rounds.data?.filter((x) => x.r.bettors.length > 0) ?? [];
  return (
    <section className="panel">
      <div className="row between">
        <h2>Recent rounds</h2>
        <span className="t-small">last 6 locks</span>
      </div>
      {rounds.loading && !rounds.data ? (
        <div style={{ marginTop: 10 }}>
          <SkeletonRows n={2} h={52} />
        </div>
      ) : rounds.error ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={rounds.error} onRetry={rounds.reload} />
        </div>
      ) : played.length === 0 ? (
        <Pending art={ART.emptyRing} title="No recent rounds" body="Nobody played the last six rounds. Bets on the next round show here once it locks." />
      ) : (
        <div className="list" style={{ marginTop: 6 }}>
          {played.map(({ l, r, mine }) => {
            const st = statusOf(r.status);
            const ended = now >= l + period + 20;
            return (
              <div key={l} className="lrow">
                <span className="grow">
                  <span className="t-label num" style={{ display: "block" }}>{utc(l)}</span>
                  <span className="t-small num">
                    <span className="up">{stroopsToXlm(r.up_pool)}</span> up · <span className="down">{stroopsToXlm(r.down_pool)}</span> down
                  </span>
                </span>
                <span style={{ textAlign: "right" }}>
                  {st === "Settled" ? (
                    <span className={`chip-tag ${r.outcome === 1 ? "up" : "down"}`}>{r.outcome === 1 ? "▲ Up won" : "▼ Down won"}</span>
                  ) : st === "Refunded" ? (
                    <span className="chip-tag">refunded{r.stale ? " · no price" : ""}</span>
                  ) : ended ? (
                    <button className="btn sm ghost" disabled={!!w.busy || !w.address} onClick={() => settle(l).catch(w.report)}>
                      Settle
                    </button>
                  ) : (
                    <span className="chip-tag opp">running</span>
                  )}
                  {mine && mine.amount > 0n && (
                    <span className="t-small num" style={{ display: "block", marginTop: 4 }}>
                      you {stroopsToXlm(mine.amount)} {mine.up ? "▲" : "▼"}
                      {st !== "Open" && <span className={mine.payout > mine.amount ? "up" : mine.payout === mine.amount ? "" : "down"}> → {stroopsToXlm(mine.payout)}</span>}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Leaderboard({ room }: { room: Room }) {
  const w = useWallet();
  const names = useNames();
  const board = usePoll(async () => {
    const season = await agon.rooms.season();
    const rows = await agon.rooms.leaderboard(room.id, season, 0, 50);
    return { season, rows: rows.slice().sort((a, b) => Number(b.stats.returned - b.stats.staked - (a.stats.returned - a.stats.staked))) };
  }, [room.id, w.activity.length], 30_000);
  const rows = board.data?.rows ?? [];
  return (
    <section className="panel">
      <div className="row between">
        <h2>Leaderboard</h2>
        <span className="t-small">
          {board.data ? "this week, " : ""}
          <ContractLink id={DEPLOYMENT.rooms!} />
        </span>
      </div>
      {board.loading && !board.data ? (
        <div style={{ marginTop: 10 }}>
          <SkeletonRows n={1} h={120} />
        </div>
      ) : board.error ? (
        <div style={{ marginTop: 10 }}>
          <ErrorBox error={board.error} onRetry={board.reload} />
        </div>
      ) : rows.length === 0 ? (
        <Pending art={ART.trophy} title="Nobody on the board yet" body="Settled rounds put players here: rounds, wins and net XLM for this season." />
      ) : (
        <>
          <div className="podium">
            {[1, 0, 2].map((i) => {
              const s = rows[i];
              const p = `p${i + 1}`;
              if (!s)
                return (
                  <div key={i} className={`pod ${p} empty`}>
                    <div className="who dim">open</div>
                    <div className="step">{i + 1}</div>
                  </div>
                );
              const net = s.stats.returned - s.stats.staked;
              return (
                <Link key={s.player} to={`/u/${s.player}`} className={`pod ${p}`}>
                  {i === 0 && <img className="crown" src={ART.royale} alt="" />}
                  <Avatar address={s.player} size={i === 0 ? 60 : 48} ring={i === 0 ? "gold" : undefined} />
                  <div className="who lines-1">{nameOf(names, s.player)}</div>
                  <div className={`pts ${net > 0n ? "up" : net < 0n ? "down" : ""}`}>
                    {net > 0n ? "+" : ""}
                    {stroopsToXlm(net)} XLM
                  </div>
                  <div className="step">{i + 1}</div>
                </Link>
              );
            })}
          </div>
          <div className="list" style={{ marginTop: 8 }}>
            {rows.map((s, i) => {
              const net = s.stats.returned - s.stats.staked;
              return (
                <div key={s.player} className="lrow">
                  <span className="t-label num" style={{ width: 22 }}>{i + 1}</span>
                  <RankBadge wins={s.stats.wins} size={28} />
                  <span className="grow">
                    <Who a={s.player} you={w.address} />
                    <span className="t-small" style={{ display: "block" }}>
                      {s.stats.wins}/{s.stats.rounds} rounds won
                    </span>
                  </span>
                  <span className={`t-num ${net > 0n ? "up" : net < 0n ? "down" : ""}`}>
                    {net > 0n ? "+" : ""}
                    {stroopsToXlm(net)}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function Chat({ room }: { room: Room }) {
  const w = useWallet();
  const names = useNames();
  const glide = useGlide();
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let es: EventSource | null = null;
    api.chat(room.id).then(
      (m) => {
        setMsgs(m);
        es = api.chatStream(room.id);
        es.onmessage = (e) => setMsgs((prev) => [...prev, JSON.parse(e.data) as ChatMessage].slice(-200));
        es.onerror = () => setErr("Chat connection dropped; retrying.");
        es.onopen = () => setErr(null);
      },
      (e: Error) => setErr(e.message),
    );
    return () => es?.close();
  }, [room.id]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs.length]);
  const send = async () => {
    if (!w.address || !text.trim()) return;
    try {
      await api.say(room.id, w.address, text.trim());
      setText("");
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <section className="panel">
      <div className="row between">
        <h2>Room chat</h2>
        <span className="t-small">kept on Agon's server, not on chain</span>
      </div>
      <div className="chat-list" ref={list} style={{ marginTop: 10 }} aria-live="polite">
        {msgs.length === 0 && !err && <p className="t-small" style={{ textAlign: "center", padding: "18px 0" }}>No messages yet. Say something to the room.</p>}
        {msgs.map((m) => {
          const mine = m.author === w.address;
          return (
            <mm.div key={m.id} {...reveal(0)} layout={glide} className={`bubble ${mine ? "mine" : ""}`}>
              {!mine && <div className="who">{nameOf(names, m.author)}</div>}
              {m.text}
              <span className="at">{new Date(m.at).toISOString().slice(11, 16)}</span>
            </mm.div>
          );
        })}
      </div>
      {err && (
        <div style={{ marginTop: 8 }}>
          <ErrorBox error={err} />
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input className="input grow" maxLength={280} placeholder={w.address ? "Message the room" : "Sign in to chat"} disabled={!w.address} value={text} onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
        <button className="send" disabled={!w.address || !text.trim()} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" />
          </svg>
        </button>
      </form>
    </section>
  );
}
