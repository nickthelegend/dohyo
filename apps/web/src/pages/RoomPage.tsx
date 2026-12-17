import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Agon, DEPLOYMENT, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, type Room, type Round, type PricePoint } from "@agon/sdk";
import { Podium, RankBadge } from "../components/hud";
import { useWallet } from "../lib/wallet";
import { api, type ChatMessage } from "../lib/server";
import { usePoll, useNow, utc, clock } from "../lib/hooks";
import { AccountGate, ContractLink, Empty, ErrorBox, Loading, SignNote, Who, Xlm } from "../components/common";
import { Coach } from "../components/Coach";

const agon = new Agon();

export default function RoomPage() {
  const { id = "" } = useParams();
  const room = usePoll(() => agon.rooms.room(Number(id)), [id], 0);
  if (room.loading && !room.data) return <Loading label={`Loading room #${id}`} />;
  if (room.error)
    return (
      <div className="wrap" style={{ padding: "32px var(--side)" }}>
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
  const hist = usePoll(() => agon.oracle.history(room.market, 20), [room.market.symbol, Math.floor(now / 60)], 0);

  return (
    <div className="wrap" style={{ paddingBottom: 48 }}>
      <div className="pagehead">
        <div className="label">
          <Link to="/play/rooms">Rooms</Link> · #{room.id} · {period / 60}-minute rounds · <ContractLink id={DEPLOYMENT.rooms!} />
        </div>
        <h1>{room.name}</h1>
      </div>
      <div className="split">
        <div className="stack" style={{ gap: 20 }}>
          <PriceCard room={room} hist={hist.data} error={hist.error} />
          <RecentRounds room={room} lock={lock} />
          <Leaderboard room={room} />
          <Chat room={room} />
        </div>
        <aside className="stack sticky" style={{ gap: 20 }}>
          <section className="card">
            <div className="card-head">
              <span className="label">Round locking {utc(lockTs)}</span>
              <span className="tag amber">{clock(lockTs - now)}</span>
            </div>
            <div className="card-body stack" style={{ gap: 14 }}>
              <div className="seg" role="group" aria-label="Which round">
                {[0, 1, 2].map((k) => (
                  <button key={k} aria-pressed={lockTs === lock + k * period} onClick={() => setTarget(lock + k * period)}>
                    {k === 0 ? "Next" : `+${k}`}
                  </button>
                ))}
              </div>
              {round.error ? <ErrorBox error={round.error} onRetry={round.reload} /> : <Pools r={round.data} />}
              <p className="dim" style={{ margin: 0, fontSize: 13 }}>
                Up wins if {room.market.symbol} at {utc(lockTs + period)} is above its price at {utc(lockTs)}. Winners split the whole pool pro rata; flat, one-sided or missing prices refund everyone.
              </p>
              <AccountGate why="Bet with a passkey account.">
                <BetForm room={room} lockTs={lockTs} round={round.data} onDone={round.reload} />
              </AccountGate>
            </div>
          </section>
          <Coach context={{ room: room.id, market: room.market.symbol }} suggestions={[`How has ${room.market.symbol} moved over the last hour?`, "Explain the pools for the next round"]} />
        </aside>
      </div>
    </div>
  );
}

function Pools({ r }: { r?: Round }) {
  if (!r) return <div className="skeleton" style={{ height: 64 }} />;
  const up = Number(r.up_pool);
  const dn = Number(r.down_pool);
  const tot = up + dn;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="poolbar">
        <i className="u" style={{ width: tot ? `${(up / tot) * 100}%` : "50%", opacity: tot ? 1 : 0.25 }} />
        <i className="d" style={{ width: tot ? `${(dn / tot) * 100}%` : "50%", opacity: tot ? 1 : 0.25 }} />
      </div>
      <div className="row between">
        <div>
          <div className="label up">▲ Up pool</div>
          <div className="mono">{stroopsToXlm(r.up_pool)} XLM</div>
          <div className="dim mono" style={{ fontSize: 12 }}>{up && dn ? `pays ${(tot / up).toFixed(2)}x` : "—"}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="label down">Down pool ▼</div>
          <div className="mono">{stroopsToXlm(r.down_pool)} XLM</div>
          <div className="dim mono" style={{ fontSize: 12 }}>{up && dn ? `pays ${(tot / dn).toFixed(2)}x` : "—"}</div>
        </div>
      </div>
      <div className="dim" style={{ fontSize: 13 }}>{r.bettors.length ? `${r.bettors.length} player${r.bettors.length > 1 ? "s" : ""} in this round` : "No bets yet in this round."}</div>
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
      <div className="row between" style={{ fontSize: 14 }}>
        <span className="muted">Room wallet</span>
        <span>{bal.data === undefined ? "…" : <Xlm v={bal.data} />}</span>
      </div>
      {already && (
        <div className="okbox">
          You're in: {stroopsToXlm(already.amount)} XLM <b className={already.up ? "up" : "down"}>{already.up ? "Up" : "Down"}</b>. You can add more on the same side.
        </div>
      )}
      <div className="seg" role="group" aria-label="Direction">
        <button className="up" aria-pressed={up} disabled={!!already && !already.up} onClick={() => setUp(true)}>
          ▲ Up
        </button>
        <button className="down" aria-pressed={!up} disabled={!!already && already.up} onClick={() => setUp(false)}>
          ▼ Down
        </button>
      </div>
      <div className="field">
        <label className="label" htmlFor="bet-amt">
          Amount (XLM)
        </label>
        <input id="bet-amt" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="row between dim" style={{ fontSize: 13 }}>
        <span>If right, at current pools</span>
        <span className="mono">{est === null ? "needs bets on both sides" : `${stroopsToXlm(est)} XLM`}</span>
      </div>
      {bal.data !== undefined && bal.data < v ? (
        <button className="btn primary block" disabled={!!w.busy} onClick={() => deposit().catch(w.report)}>
          Deposit 5 XLM to the room wallet
        </button>
      ) : (
        <button className={`btn lg block ${up ? "primary" : "red"}`} disabled={!!w.busy || v <= 0n} onClick={() => bet().catch(w.report)}>
          {w.busy ? <span className="spinner" /> : null} Bet {amount || 0} XLM {up ? "Up" : "Down"}
        </button>
      )}
      <SignNote session={useSession} />
      {!useSession && (
        <Link to="/me" className="dim" style={{ fontSize: 13 }}>
          Start a Rooms session key to skip the passkey prompt each round →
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
  const W = 640;
  const H = 180;
  const vals = pts.map((p) => priceToNumber(p.price));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * W;
  const y = (v: number) => (max === min ? H / 2 : H - 10 - ((v - min) / (max - min)) * (H - 20));
  const d = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <div className="label">{room.market.symbol} / USD · Reflector testnet</div>
          <div className="row" style={{ gap: 10, marginTop: 4 }}>
            <span style={{ fontFamily: "var(--mono)", fontSize: 26 }}>{last ? `$${priceToNumber(last.price).toPrecision(6)}` : "…"}</span>
            {last && <span className={chg >= 0 ? "up mono" : "down mono"}>{`${chg >= 0 ? "+" : ""}${chg.toFixed(3)}%`}</span>}
          </div>
        </div>
        <span className="dim" style={{ fontSize: 12, textAlign: "right" }}>
          {pts.length} boundaries
          <br />
          {last ? `latest ${utc(last.timestamp)}` : ""}
        </span>
      </div>
      <div className="card-body">
        {error ? (
          <ErrorBox error={error} />
        ) : pts.length < 2 ? (
          <div className="skeleton" style={{ height: H }} />
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={`${room.market.symbol} price over the last ${pts.length} Reflector boundaries`}>
            <path d={`${d} L${W},${H} L0,${H} Z`} fill={chg >= 0 ? "rgba(200,255,46,0.08)" : "rgba(255,59,74,0.08)"} />
            <path d={d} fill="none" stroke={chg >= 0 ? "#c8ff2e" : "#ff3b4a"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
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
    <section className="card">
      <div className="card-head">
        <span className="label">Recent rounds</span>
        <span className="dim" style={{ fontSize: 12 }}>last 6 locks</span>
      </div>
      {rounds.loading && !rounds.data ? (
        <Loading />
      ) : rounds.error ? (
        <div className="card-body">
          <ErrorBox error={rounds.error} onRetry={rounds.reload} />
        </div>
      ) : played.length === 0 ? (
        <Empty title="No recent rounds" art="/art/empty.png">
          Nobody played the last six rounds. Bets on the next round show here once it locks.
        </Empty>
      ) : (
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>Lock</th>
                <th className="num">Up / Down</th>
                <th>Result</th>
                <th className="num">You</th>
              </tr>
            </thead>
            <tbody>
              {played.map(({ l, r, mine }) => {
                const st = statusOf(r.status);
                const ended = now >= l + period + 20;
                return (
                  <tr key={l}>
                    <td className="mono">{utc(l)}</td>
                    <td className="num">
                      <span className="up">{stroopsToXlm(r.up_pool)}</span> / <span className="down">{stroopsToXlm(r.down_pool)}</span>
                    </td>
                    <td>
                      {st === "Settled" ? (
                        <span className={r.outcome === 1 ? "up" : "down"}>
                          {r.outcome === 1 ? "▲ Up" : "▼ Down"}{" "}
                          <span className="dim mono" style={{ fontSize: 12 }}>
                            {priceToNumber(r.start_price).toPrecision(6)}→{priceToNumber(r.end_price).toPrecision(6)}
                          </span>
                        </span>
                      ) : st === "Refunded" ? (
                        <span className="muted">refunded{r.stale ? " (no price)" : ""}</span>
                      ) : ended ? (
                        <button className="btn sm" disabled={!!w.busy || !w.address} onClick={() => settle(l).catch(w.report)}>
                          Settle
                        </button>
                      ) : (
                        <span className="tag live">running</span>
                      )}
                    </td>
                    <td className="num">
                      {mine && mine.amount > 0n ? (
                        <span>
                          {stroopsToXlm(mine.amount)} {mine.up ? "▲" : "▼"}
                          {st !== "Open" && <span className={mine.payout > mine.amount ? "up" : mine.payout === mine.amount ? "" : "down"}> → {stroopsToXlm(mine.payout)}</span>}
                        </span>
                      ) : (
                        <span className="dim">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Leaderboard({ room }: { room: Room }) {
  const w = useWallet();
  const board = usePoll(async () => {
    const season = await agon.rooms.season();
    const rows = await agon.rooms.leaderboard(room.id, season, 0, 50);
    return { season, rows: rows.slice().sort((a, b) => Number(b.stats.returned - b.stats.staked - (a.stats.returned - a.stats.staked))) };
  }, [room.id, w.activity.length], 30_000);
  return (
    <section className="card">
      <div className="card-head">
        <span className="label">Leaderboard</span>
        <span className="dim" style={{ fontSize: 12 }}>{board.data ? `season ${board.data.season} · on chain` : ""}</span>
      </div>
      {board.loading && !board.data ? (
        <Loading />
      ) : board.error ? (
        <div className="card-body">
          <ErrorBox error={board.error} onRetry={board.reload} />
        </div>
      ) : board.data!.rows.length === 0 ? (
        <Empty title="Nobody on the board yet" art="/art/belt.png">
          Settled rounds put players here: rounds, wins and net XLM for this season.
        </Empty>
      ) : (
        <>
        <div style={{ padding: 16, borderBottom: "1px solid var(--line)" }}>
          <Podium
            rows={board.data!.rows.map((s) => {
              const net = s.stats.returned - s.stats.staked;
              return {
                key: s.player,
                who: <Who a={s.player} you={w.address} />,
                wins: s.stats.wins,
                value: <span className={net > 0n ? "up" : net < 0n ? "down" : ""}>{net > 0n ? "+" : ""}{stroopsToXlm(net)} XLM</span>,
                sub: `${s.stats.wins}/${s.stats.rounds} rounds won`,
              };
            })}
          />
        </div>
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Player</th>
                <th className="num">Rounds</th>
                <th className="num">Wins</th>
                <th className="num">Net XLM</th>
              </tr>
            </thead>
            <tbody>
              {board.data!.rows.map((s, i) => {
                const net = s.stats.returned - s.stats.staked;
                return (
                  <tr key={s.player}>
                    <td className="mono">{i + 1}</td>
                    <td>
                      <span className="row" style={{ gap: 8 }}>
                        <RankBadge wins={s.stats.wins} size={24} />
                        <Who a={s.player} you={w.address} />
                      </span>
                    </td>
                    <td className="num">{s.stats.rounds}</td>
                    <td className="num">{s.stats.wins}</td>
                    <td className={`num ${net > 0n ? "up" : net < 0n ? "down" : ""}`}>
                      {net > 0n ? "+" : ""}
                      {stroopsToXlm(net)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}

function Chat({ room }: { room: Room }) {
  const w = useWallet();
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
    <section className="card">
      <div className="card-head">
        <span className="label">Room chat</span>
        <span className="tag">off-chain · Agon server</span>
      </div>
      <div className="chat">
        <div className="chat-list" ref={list}>
          {msgs.length === 0 && !err && <p className="dim" style={{ margin: "auto" }}>No messages yet.</p>}
          {msgs.map((m) => (
            <div key={m.id} className="chat-msg">
              <b>
                <Who a={m.author} you={w.address} />
              </b>
              <span>{m.text}</span>
              <span className="dim mono" style={{ fontSize: 11, marginLeft: 8 }}>
                {new Date(m.at).toISOString().slice(11, 16)}
              </span>
            </div>
          ))}
        </div>
        {err && (
          <div style={{ padding: "0 12px" }}>
            <ErrorBox error={err} />
          </div>
        )}
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input className="input grow" style={{ fontFamily: "var(--body)" }} maxLength={280} placeholder={w.address ? "Say something to the room" : "Sign in to chat"} disabled={!w.address} value={text} onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
          <button className="btn sm" disabled={!w.address || !text.trim()}>
            Send
          </button>
        </form>
      </div>
    </section>
  );
}
