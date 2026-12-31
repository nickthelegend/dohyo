/**
 * A room is the trading desk for one coin: its chart with the round on it, the two sides with what each pays, and one
 * button. A round you are already in stays on the chart until it is over.
 * The chat sits beside it on a desk and in a sheet on a phone (it is kept on the game's server, not on chain).
 */
import { ART, CAST } from "../art";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { RESOLUTION, openRound, roomChannel, roomsFor, statusOf, stroopsToXlm, xlmToStroops, type Room, type Round } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { botsAmong } from "../lib/register";
import { OldWallet } from "../components/OldWallet";
import { mayPlay } from "../lib/limits";
import { BET_LEAD } from "../lib/fight";
import { notToday } from "../lib/offer";
import { Chat } from "../chat/Chat";
import { usePoll, useMedia, useNow, hhmm } from "../lib/hooks";
import { agon } from "../lib/arena";
import { useOffer } from "../lib/prices";
import { ContractLink, ErrorBox, KindTag, Loading, useNames, nameOf } from "../components/common";
import { Avatar, Empty, Seg, SkeletonRows } from "../components/ui";
import { Bar } from "../components/shell";
import { Sheet } from "../components/sheet";
import { useAct } from "../components/join";
import { Coach } from "../components/Coach";
import { Late } from "../components/Late";
import { isLate } from "../lib/late";
import { Desk } from "../components/Desk";
import { Crowd } from "../components/Warmup";
import { useStore, useThread } from "../lib/social";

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
  const beside = useMedia("(min-width: 1240px)");
  const [sheet, setSheet] = useState<"rounds" | "board" | "chat" | "coach" | "rules" | null>(null);
  const period = Number(room.period);
  const open = openRound(period, now, BET_LEAD);
  // Closed rounds that aren't over: the one running, and the one whose opening price is being set.
  const closed = Array.from({ length: Math.ceil(open / period) - Math.floor(now / period) }, (_, k) => Math.floor(now / period) * period + k * period);
  const bets = usePoll(() => (w.address ? Promise.all(closed.map((l) => agon.rooms.betOf(room.id, l, w.address!))) : Promise.resolve([])), [room.id, closed[0], closed.length, w.address, w.activity.length], 0);
  const mine = closed.filter((_, k) => (bets.data?.[k]?.amount ?? 0n) > 0n);
  // The contract takes bets three rounds ahead, so this one and the next always fit.
  const rounds = [...mine, open, open + period];
  const [target, setTarget] = useState<number | null>(null);
  const lockTs = target && rounds.includes(target) ? target : (mine[0] ?? open);
  const round = usePoll(() => agon.rooms.round(room.id, lockTs), [room.id, lockTs, w.activity.length], 10_000);
  // The rows in the lobby used to link here with ?side=down; those links still work.
  const [params] = useSearchParams();
  const [pick, setPick] = useState(params.get("side") !== "down");
  const bet = usePoll(() => (w.address ? agon.rooms.betOf(room.id, lockTs, w.address) : Promise.resolve(null)), [room.id, lockTs, w.address, w.activity.length], 15_000);
  const already = bet.data && bet.data.amount > 0n ? bet.data : null;
  const up = already ? already.up : pick;
  const taking = lockTs >= open;
  const close = () => setSheet(null);
  // An empty talk takes no room from the chart: its column opens with the first message, or when somebody asks for it.
  const said = useStore().thread(roomChannel(room.id)).messages.length > 0;
  const [talking, setTalking] = useState(false);
  const column = beside && (talking || said);

  return (
    <div className="screen room">
      <div className="room-cols">
        <div className="room-main">
          <Bar back="/play/rooms" title={room.name} />
          <Crowd up={round.data?.up_pool ?? 0n} down={round.data?.down_pool ?? 0n} />
          <Desk symbol={room.market.symbol} bet={{ up, start: lockTs, end: lockTs + period }} bell={taking ? { word: "Bets close in", at: lockTs - BET_LEAD } : now < lockTs ? { word: "Bell in", at: lockTs } : { word: "Ends in", at: lockTs + period }} label="Bet on this round">
            <Bet room={room} lockTs={lockTs} taking={taking} rounds={rounds} onRound={setTarget} up={up} onUp={setPick} round={round.data} error={round.error} already={already} onDone={() => (round.reload(), bet.reload(), bets.reload())} />
          </Desk>
          <div className="wrap">
            <Rounds room={room} lock={Math.floor(now / period) * period + period} open={sheet === "rounds"} onOpen={() => setSheet("rounds")} onClose={close} />
            <nav className="room-nav" aria-label="More about this room">
              {!column && (
                <button className="btn ghost" onClick={() => (beside ? setTalking(true) : setSheet("chat"))}>
                  Chat
                </button>
              )}
              <button className="btn ghost" onClick={() => setSheet("board")}>
                Board
              </button>
              <button className="btn ghost" onClick={() => setSheet("coach")}>
                AI coach
              </button>
              <button className="btn ghost" onClick={() => setSheet("rules")}>
                Rules
              </button>
            </nav>
          </div>
        </div>
        {column ? (
          <aside className="room-chat" aria-label="Room chat">
            <Chat channel={roomChannel(room.id)} label="Message the room" />
          </aside>
        ) : (
          beside && <Listen channel={roomChannel(room.id)} />
        )}
      </div>

      <Sheet open={sheet === "chat"} onClose={close} title="Room chat">
        <Chat channel={roomChannel(room.id)} label="Message the room" />
      </Sheet>
      <Sheet open={sheet === "board"} onClose={close} title="This week in the room">
        <Board room={room} />
      </Sheet>
      <Sheet open={sheet === "coach"} onClose={close} title="AI coach">
        <Coach context={{ room: room.id, market: room.market.symbol }} suggestions={[`How has ${room.market.symbol} moved over the last hour?`, "Explain the pools for the next round"]} />
      </Sheet>
      <Sheet open={sheet === "rules"} onClose={close} title="Rules">
        <div className="fold-open">
          <p>
            Up wins if {room.market.symbol} is higher at {hhmm(lockTs + period)} than at {hhmm(lockTs)}. Reflector's prices decide, each the average of the five minutes before.
          </p>
          <p>Winners split the whole pool by what they put in. A flat price, one empty side or a missing price sends every bet back.</p>
          <p>Bets close a little over four minutes before the first of the two. An empty side gets a bet from {CAST.rival}, the house bot, when he is on.</p>
        </div>
        <p className="links">
          <span>
            Contract <ContractLink id={roomsFor(lockTs)} />
          </span>
        </p>
      </Sheet>
    </div>
  );
}

/** Hears a talk whose column is closed, so the first message opens it. */
function Listen({ channel }: { channel: string }) {
  useThread(channel);
  return null;
}

/** Both sides with their pools and what they pay, then the round, the amount and one button. */
function Bet({ room, lockTs, taking, rounds, onRound, up, onUp, round, error, already, onDone }: { room: Room; lockTs: number; /** Bets are still open. */ taking: boolean; rounds: number[]; onRound: (lock: number) => void; up: boolean; onUp: (up: boolean) => void; round?: Round; error: string | null; already: { up: boolean; amount: bigint } | null; onDone: () => void }) {
  const w = useWallet();
  const act = useAct();
  const [amount, setAmount] = useState("1");
  const bal = usePoll(() => (w.address ? agon.rooms.balance(w.address) : Promise.resolve(null)), [w.address, w.activity.length], 15_000);
  const useSession = !!w.session;
  const period = Number(room.period);
  const open = rounds[rounds.length - 2];
  const offer = useOffer();
  const still = !offer.ok(room.market.symbol, null, Number(room.period) / RESOLUTION);
  const v = (() => {
    try {
      return xlmToStroops(amount || "0");
    } catch {
      return 0n;
    }
  })();
  const pools = { up: round?.up_pool ?? 0n, down: round?.down_pool ?? 0n };
  const tot = Number(pools.up + pools.down);
  const [pool, other] = up ? [pools.up, pools.down] : [pools.down, pools.up];
  const est = v > 0n && other > 0n ? v + (other * v) / (pool + v) : null;
  const bet = act(async (who) => {
    await mayPlay(v);
    const tx = await agon.rooms.bet(who, room.id, lockTs, up, v);
    const label = `Bet ${amount} XLM ${up ? "Up" : "Down"} on ${room.market.symbol} (round ${hhmm(lockTs)})`;
    if (useSession) await w.sendWithSession(tx, label);
    else await w.send(tx, label);
    onDone();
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
      <button className={isUp ? "u" : "d"} aria-label={isUp ? "Up" : "Down"} aria-describedby={isUp ? "pool-up" : "pool-down"} aria-pressed={up === isUp} disabled={(!!already && already.up !== isUp) || !taking || still} onClick={() => onUp(isUp)}>
        <b>
          <span aria-hidden="true">{isUp ? "▲" : "▼"}</span> {isUp ? "Up" : "Down"}
        </b>
        <span id={isUp ? "pool-up" : "pool-down"} className="num">
          {round ? `${stroopsToXlm(p, p ? 1 : 0)} XLM in` : "…"}
          {p > 0n && o > 0n ? <i>pays {(tot / Number(p)).toFixed(2)}x</i> : null}
        </span>
      </button>
    );
  };
  const short = w.address && bal.data !== undefined && bal.data !== null && bal.data < v;
  return (
    <>
      {error && <ErrorBox error={error} onRetry={onDone} />}
      <h2 className="desk-ask">
        {room.market.symbol} in {period / 60} minutes: up or down?
      </h2>
      <div className="pools" role="group" aria-label="Direction">
        {zone(true)}
        {zone(false)}
      </div>
      <div className="room-row2">
        <Seg sm label="Which round" value={lockTs} onChange={onRound} items={rounds.map((l) => ({ key: l, label: l === open ? "Next round" : l === open + period ? "Later" : `Yours, ${hhmm(l)}` }))} />
        {taking && (
          <label className="amount">
            <span className="sr-only">Amount (XLM)</span>
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <i>XLM</i>
          </label>
        )}
      </div>
      {!taking ? null : still ? (
        <button className="btn lg" disabled>
          {notToday(offer, room.market.symbol)}
        </button>
      ) : short ? (
        <button className="btn lg" disabled={!!w.busy} onClick={deposit}>
          {w.busy ? <span className="spinner" /> : null} Deposit 5 XLM
        </button>
      ) : (
        <button className="btn lg" disabled={!!w.busy || v <= 0n} onClick={bet}>
          {w.busy ? <span className="spinner" /> : null}
          <span className="two">
            Bet {amount || 0} XLM {up ? "Up" : "Down"}
            {est !== null && <i className="pays num">Pays {stroopsToXlm(est)} XLM</i>}
          </span>
        </button>
      )}
      {(already || w.address) && (
        <p className="room-note">
          {already && (
            <b className={already.up ? "up" : "down"}>
              You're in: {stroopsToXlm(already.amount)} XLM {already.up ? "Up" : "Down"}
            </b>
          )}
          {w.address && bal.data && !useSession && taking ? (
            <Link className="link" to="/me#session">
              {w.sessionMoved ? "Rooms moved: get a new key" : "Skip the passkey"}
            </Link>
          ) : null}
          {w.address && bal.data !== null && bal.data !== undefined && (
            <span className="num">
              Room wallet <b>{stroopsToXlm(bal.data)}</b>
            </span>
          )}
        </p>
      )}
      <OldWallet />
    </>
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
      await w.send(await agon.rooms.settle(room.id, l), `Settled room ${room.id} round ${hhmm(l)}`);
      rounds.reload();
    });
  if (rounds.error) return <ErrorBox error={rounds.error} onRetry={rounds.reload} />;
  const played = (rounds.data ?? []).filter((x) => x.r.bettors.length > 0);
  if (!played.length) return null;
  const late = played.filter((x) => statusOf(x.r.status) === "Open" && isLate(x.l + period, now));
  const word = (r: Round, l: number) => {
    const st = statusOf(r.status);
    return st === "Settled" ? (r.outcome === 1 ? "Up won" : "Down won") : st === "Refunded" ? "Refunded" : isLate(l + period, now) ? "Late" : now >= l + period + 20 ? "Settling" : "Running";
  };
  return (
    <>
      {late[0] && <Late due={late[0].l + period} now={now} yours={late.some((x) => !!x.mine && x.mine.amount > 0n)} />}
      <button className="medals" onClick={onOpen} aria-label="Recent rounds">
        {[...played].reverse().map(({ l, r }) => {
          const st = statusOf(r.status);
          return (
            <span key={l} className={st === "Settled" ? (r.outcome === 1 ? "u" : "d") : ""} title={`${hhmm(l)}: ${word(r, l)}`}>
              <i aria-hidden="true">{st === "Settled" ? (r.outcome === 1 ? "▲" : "▼") : st === "Refunded" ? "=" : "…"}</i>
              <span className="num">{hhmm(l)}</span>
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
                <b className="num">{hhmm(l)}</b>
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
    await botsAmong(rows.map((s) => s.player));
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
            <span className="grow">
              <b>
                <span className="lines-1">{s.player === w.address ? "You" : nameOf(names, s.player)}</span> <KindTag a={s.player} />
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
