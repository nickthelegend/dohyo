/**
 * A room. The price is the object: its line, the two sides you can take with what each pays, and one row to bet.
 * The chat sits beside it on a desk and in a sheet on a phone (it is off-chain, on Agon's server, and says so).
 */
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { DEPLOYMENT, priceToNumber, statusOf, stroopsToXlm, xlmToStroops, type Room, type Round } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { api, type ChatMessage } from "../lib/server";
import { usePoll, useMedia, useNow, useWidth, utc, clock } from "../lib/hooks";
import { agon } from "../lib/arena";
import { useTick } from "../lib/live";
import { ContractLink, ErrorBox, KindTag, Loading, useNames, nameOf } from "../components/common";
import { ART, AreaChart, Avatar, CoinToken, Empty, RankBadge, Seg, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import { Coach } from "../components/Coach";
import { m as mm, reveal, useGlide } from "../components/motion";

export default function RoomPage() {
  const { id = "" } = useParams();
  const room = usePoll(() => agon.rooms.room(Number(id)), [id], 0);
  if (room.loading && !room.data) return <Loading label={`Loading room #${id}`} />;
  if (room.error)
    return (
      <div className="screen">
        <Bar back="/play/rooms" />
        <div className="wrap">
          <ErrorBox error={/RoomNotFound/.test(room.error) ? `There is no room #${id}.` : room.error} onRetry={room.reload} />
        </div>
      </div>
    );
  return <RoomView key={room.data!.id} room={room.data!} />;
}

function RoomView({ room }: { room: Room }) {
  const w = useWallet();
  const now = useNow();
  const [box, W] = useWidth(800);
  const beside = useMedia("(min-width: 1240px)");
  const [sheet, setSheet] = useState<"rounds" | "board" | "chat" | "coach" | "rules" | null>(null);
  const period = Number(room.period);
  const lock = Math.ceil((now + 1) / period) * period;
  const [target, setTarget] = useState<number | null>(null);
  const lockTs = target && target >= lock ? target : lock;
  const round = usePoll(() => agon.rooms.round(room.id, lockTs), [room.id, lockTs, w.activity.length], 10_000);
  const hist = usePoll(() => agon.oracle.history(room.market, 24), [room.market.symbol, Math.floor(now / 60)], 0);
  const tick = useTick(room.market.symbol);
  const pts = (hist.data ?? []).slice().reverse();
  const vals = pts.map((p) => priceToNumber(p.price));
  const price = tick?.price ?? (vals.length ? vals[vals.length - 1] : null);
  const chg = vals.length > 1 ? ((vals[vals.length - 1] - vals[0]) / vals[0]) * 100 : null;
  const close = () => setSheet(null);

  return (
    <div className="screen room">
      <Bar back="/play/rooms" title={room.name} />
      <div className="room-cols">
        <div className="room-main">
          <header className="room-h">
            <CoinToken sym={room.market.symbol} size={56} />
            <p className="room-price num">{price === null ? "…" : `$${price.toPrecision(6)}`}</p>
            {chg !== null && <span className={`num ${chg >= 0 ? "up" : "down"}`}>{`${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(2)}%`}</span>}
            <span className="room-lock">
              Locks in <b className="num">{clock(lockTs - now)}</b>
            </span>
          </header>
          <div ref={box} className="room-chart">
            {hist.error ? <ErrorBox error={hist.error} onRetry={hist.reload} /> : <AreaChart values={vals} labels={pts.map((p) => utc(p.timestamp))} h={W < 700 ? 220 : 400} startAt={0} fmt={(v) => v.toPrecision(5)} ariaLabel={`${room.market.symbol} price over the last ${pts.length} Reflector records`} />}
          </div>
          <Bet room={room} lock={lock} lockTs={lockTs} period={period} pickRound={(k) => setTarget(lock + k)} round={round.data} error={round.error} onDone={round.reload} />
          <Rounds room={room} lock={lock} open={sheet === "rounds"} onOpen={() => setSheet("rounds")} onClose={close} />
          <nav className="room-nav" aria-label="More about this room">
            {!beside && (
              <button className="btn ghost" onClick={() => setSheet("chat")}>
                Chat
              </button>
            )}
            <button className="btn ghost" onClick={() => setSheet("board")}>
              Board
            </button>
            <button className="btn ghost" onClick={() => setSheet("coach")}>
              Coach
            </button>
            <button className="btn ghost" onClick={() => setSheet("rules")}>
              Rules
            </button>
          </nav>
        </div>
        {beside && (
          <aside className="room-chat" aria-label="Room chat">
            <Chat room={room} />
          </aside>
        )}
      </div>

      <Sheet open={sheet === "chat"} onClose={close} title="Room chat">
        <Chat room={room} />
      </Sheet>
      <Sheet open={sheet === "board"} onClose={close} title="This week in the room">
        <Board room={room} />
      </Sheet>
      <Sheet open={sheet === "coach"} onClose={close} title="Coach">
        <Coach context={{ room: room.id, market: room.market.symbol }} suggestions={[`How has ${room.market.symbol} moved over the last hour?`, "Explain the pools for the next round"]} />
      </Sheet>
      <Sheet open={sheet === "rules"} onClose={close} title="Rules">
        <div className="fold-open">
          <p>
            Up wins if {room.market.symbol} is higher at {utc(lockTs + period)} than at {utc(lockTs)}. Reflector's prices decide.
          </p>
          <p>Winners split the whole pool by what they put in. A flat price, one empty side or a missing price sends every bet back.</p>
          <p>An empty side gets a bet from Talos, the house bot, when he is on.</p>
        </div>
        <p className="links">
          <span>
            Contract <ContractLink id={DEPLOYMENT.rooms!} />
          </span>
        </p>
      </Sheet>
    </div>
  );
}

/** Both sides with their pools and what they pay, then the amount and one button. */
function Bet({ room, lock, lockTs, period, pickRound, round, error, onDone }: { room: Room; lock: number; lockTs: number; period: number; pickRound: (k: number) => void; round?: Round; error: string | null; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  // The rows in the lobby link here with ?side=up or ?side=down.
  const [params] = useSearchParams();
  const [up, setUp] = useState(params.get("side") !== "down");
  const [amount, setAmount] = useState("1");
  const bal = usePoll(() => (w.address ? agon.rooms.balance(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 15_000);
  const mine = usePoll(() => (w.address ? agon.rooms.betOf(room.id, lockTs, w.address) : Promise.resolve(null)), [room.id, lockTs, w.address, w.activity.length], 15_000);
  const useSession = !!w.session;
  const v = (() => {
    try {
      return xlmToStroops(amount || "0");
    } catch {
      return 0n;
    }
  })();
  const already = mine.data && mine.data.amount > 0n ? mine.data : null;
  const side = already ? already.up : up;
  const pools = { up: round?.up_pool ?? 0n, down: round?.down_pool ?? 0n };
  const tot = Number(pools.up + pools.down);
  const [pool, other] = side ? [pools.up, pools.down] : [pools.down, pools.up];
  const est = v > 0n && other > 0n ? v + (other * v) / (pool + v) : null;
  const bet = act(async (who) => {
    const tx = await agon.rooms.bet(who, room.id, lockTs, side, v);
    const label = `Bet ${amount} XLM ${side ? "Up" : "Down"} on ${room.market.symbol} (round ${utc(lockTs)})`;
    if (useSession) await w.sendWithSession(tx, label);
    else await w.send(tx, label);
    onDone();
    mine.reload();
    bal.reload();
  });
  const deposit = act(async (who) => {
    await w.send(await agon.rooms.deposit(who, xlmToStroops("5")), "Deposited 5 XLM to your room wallet");
    bal.reload();
  });
  const zone = (isUp: boolean) => {
    const p = isUp ? pools.up : pools.down;
    const o = isUp ? pools.down : pools.up;
    return (
      <button className={isUp ? "u" : "d"} aria-label={isUp ? "Up" : "Down"} aria-describedby={isUp ? "pool-up" : "pool-down"} aria-pressed={side === isUp} disabled={!!already && already.up !== isUp} onClick={() => setUp(isUp)} style={{ flexGrow: tot ? 1 + (Number(p) / tot) * 1.2 : 1 }}>
        <b>
          <span aria-hidden="true">{isUp ? "▲" : "▼"}</span> {isUp ? "Up" : "Down"}
        </b>
        <span id={isUp ? "pool-up" : "pool-down"} className="num">
          {round ? `${stroopsToXlm(p, p ? 1 : 0)} XLM` : "…"}
          {p > 0n && o > 0n ? <i>pays {(tot / Number(p)).toFixed(2)}x</i> : null}
        </span>
      </button>
    );
  };
  const short = w.address && bal.data !== undefined && bal.data !== null && bal.data < v;
  return (
    <section className="bet" aria-label="Bet on this round">
      {error && <ErrorBox error={error} onRetry={onDone} />}
      <div className="pools" role="group" aria-label="Direction">
        {zone(true)}
        {zone(false)}
      </div>
      <div className="dock flat">
        <Seg sm label="Which round" value={lockTs - lock} onChange={pickRound} items={[0, 1, 2].map((k) => ({ key: k * period, label: k === 0 ? "Next" : utc(lock + k * period).slice(0, 5) }))} />
        <label className="amount">
          <span className="sr-only">Amount (XLM)</span>
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <i>XLM</i>
        </label>
        {short ? (
          <button className="btn lg" disabled={!!w.busy} onClick={deposit}>
            {w.busy ? <span className="spinner" /> : null} Deposit 5 XLM
          </button>
        ) : (
          <button className="btn lg" disabled={!!w.busy || v <= 0n} onClick={bet}>
            {w.busy ? <span className="spinner" /> : null} Bet {amount || 0} XLM {side ? "Up" : "Down"}
          </button>
        )}
        <span className="dock-note">
          {already ? (
            <b className="in">
              You're in: {stroopsToXlm(already.amount)} XLM {already.up ? "Up" : "Down"}
            </b>
          ) : est !== null ? (
            <>
              Pays <b className="num gold">{stroopsToXlm(est)} XLM</b>
            </>
          ) : null}
          {w.address && bal.data && !useSession ? (
            <Link className="link" to="/me#session">
              Skip the passkey
            </Link>
          ) : null}
          {w.address && bal.data !== null && bal.data !== undefined && (
            <span className="num">
              Room wallet <b>{stroopsToXlm(bal.data)}</b>
            </span>
          )}
        </span>
      </div>
    </section>
  );
}

/** The last six locks as medals; tap for the pools, your payout and a manual settle. */
function Rounds({ room, lock, open, onOpen, onClose }: { room: Room; lock: number; open: boolean; onOpen: () => void; onClose: () => void }) {
  const w = useWallet();
  const act = useAct();
  const now = useNow();
  const period = Number(room.period);
  const locks = [1, 2, 3, 4, 5, 6].map((k) => lock - k * period);
  const rounds = usePoll(
    () => Promise.all(locks.map(async (l) => ({ l, r: await agon.rooms.round(room.id, l), mine: w.address ? await agon.rooms.betOf(room.id, l, w.address) : null }))),
    [room.id, lock, w.address, w.activity.length],
    20_000,
  );
  const settle = (l: number) =>
    act(async () => {
      await w.send(await agon.rooms.settle(room.id, l), `Settled room ${room.id} round ${utc(l)}`);
      rounds.reload();
    });
  if (rounds.error) return <ErrorBox error={rounds.error} onRetry={rounds.reload} />;
  const played = (rounds.data ?? []).filter((x) => x.r.bettors.length > 0);
  if (!played.length) return null;
  const word = (r: Round, l: number) => {
    const st = statusOf(r.status);
    return st === "Settled" ? (r.outcome === 1 ? "Up won" : "Down won") : st === "Refunded" ? "Refunded" : now >= l + period + 20 ? "Settling" : "Running";
  };
  return (
    <>
      <button className="medals" onClick={onOpen} aria-label="Recent rounds">
        {[...played].reverse().map(({ l, r }) => {
          const st = statusOf(r.status);
          return (
            <span key={l} className={st === "Settled" ? (r.outcome === 1 ? "u" : "d") : ""} title={`${utc(l)}: ${word(r, l)}`}>
              <i aria-hidden="true">{st === "Settled" ? (r.outcome === 1 ? "▲" : "▼") : st === "Refunded" ? "=" : "…"}</i>
              <span className="num">{utc(l).slice(0, 5)}</span>
            </span>
          );
        })}
        <em>Rounds</em>
      </button>
      <Sheet open={open} onClose={onClose} title="Recent rounds">
        <div className="standings">
          {played.map(({ l, r, mine }) => (
            <div key={l}>
              <span className="grow">
                <b className="num">{utc(l)}</b>
                <span className="num">
                  <i className="up">{stroopsToXlm(r.up_pool)} up</i>, <i className="down">{stroopsToXlm(r.down_pool)} down</i>
                </span>
              </span>
              <span className="end">
                {statusOf(r.status) === "Open" && now >= l + period + 20 ? (
                  <button className="btn sm ghost" disabled={!!w.busy} onClick={settle(l)}>
                    Settle
                  </button>
                ) : (
                  <b className={word(r, l) === "Up won" ? "up" : word(r, l) === "Down won" ? "down" : ""}>{word(r, l)}</b>
                )}
                {mine && mine.amount > 0n && (
                  <span className="num">
                    you {stroopsToXlm(mine.amount)} {mine.up ? "▲" : "▼"}
                    {statusOf(r.status) !== "Open" && ` → ${stroopsToXlm(mine.payout)}`}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      </Sheet>
    </>
  );
}

function Board({ room }: { room: Room }) {
  const w = useWallet();
  const names = useNames();
  const board = usePoll(async () => {
    const season = await agon.rooms.season();
    const rows = await agon.rooms.leaderboard(room.id, season, 0, 50);
    return rows.slice().sort((a, b) => Number(b.stats.returned - b.stats.staked - (a.stats.returned - a.stats.staked)));
  }, [room.id, w.activity.length], 30_000);
  if (board.error) return <ErrorBox error={board.error} onRetry={board.reload} />;
  if (!board.data) return <SkeletonRows n={4} h={56} />;
  if (!board.data.length) return <Empty art={ART.emptyRing}>No settled rounds this week.</Empty>;
  return (
    <div className="standings">
      {board.data.map((s, i) => {
        const net = s.stats.returned - s.stats.staked;
        return (
          <Link key={s.player} to={`/u/${s.player}`}>
            <i className="num">{i + 1}</i>
            <Avatar address={s.player} size={40} />
            <RankBadge wins={s.stats.wins} size={28} />
            <span className="grow">
              <b className="lines-1">
                {s.player === w.address ? "You" : nameOf(names, s.player)} <KindTag a={s.player} />
              </b>
              <span className="num">
                {s.stats.wins} of {s.stats.rounds} won
              </span>
            </span>
            <span className={`num ${net > 0n ? "up" : net < 0n ? "down" : ""}`}>
              {net > 0n ? "+" : ""}
              {stroopsToXlm(net)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function Chat({ room }: { room: Room }) {
  const w = useWallet();
  const act = useAct();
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
  const send = act(async (who) => {
    try {
      await api.say(room.id, who, text.trim());
      setText("");
    } catch (e) {
      setErr((e as Error).message);
    }
  });
  return (
    <div className="chat">
      <div className="chat-list" ref={list} aria-live="polite">
        {msgs.length === 0 && !err && <Empty art={ART.wave}>Say hello.</Empty>}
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
      {err && <ErrorBox error={err} />}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send();
        }}
      >
        <input className="input grow" maxLength={280} placeholder="Message the room" value={text} onChange={(e) => setText(e.target.value)} aria-label="Chat message" />
        <button className="send" disabled={!text.trim()} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z" />
          </svg>
        </button>
      </form>
      <p className="chat-src">Chat is off chain</p>
    </div>
  );
}
