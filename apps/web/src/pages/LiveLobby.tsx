import { actions } from "../lib/action";
/**
 * The way into a Live bout: a coin with its chart, a stake, one button. The rival picks another coin, and then both race for
 * 60 seconds on live prices (docs/LIVE.md).
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LIVE, LIVE_COINS, stroopsToXlm, xlmToStroops } from "@dohyo/sdk";
import { warmUp } from "../bout/cut";
import { useMyFighter } from "../bout/cast";
import { pairOf, wrestler } from "../fighters";
import { useNow } from "../lib/hooks";
import { usePicture } from "../lib/names";
import { livePath, useLiveList, useMyLive, useOpenLive } from "../lib/useLive";
import { useWallet } from "../lib/wallet";
import { LiveRows } from "../components/bout-bits";
import { useHouse } from "../components/common";
import { Desk } from "../components/Desk";
import { useAct } from "../components/join";
import { Bar } from "../components/shell";
import { OutOfXlm, Seg } from "../components/ui";
import { Warmup } from "../components/Warmup";

const STAKES = [1, 2, 5];
/** What moves in a minute shows in the last quarter of an hour. Reflector, which decides the longer fights, has no part in this one. */
export const LAST_MINUTES = { first: "15m", decides: false } as const;

export default function LiveLobby() {
  const w = useWallet();
  const now = useNow();
  const act = useAct();
  const nav = useNavigate();
  const open = useOpenLive();
  const { house, error } = useHouse();
  const list = useLiveList();
  const mine = useMyLive();
  const [q] = useSearchParams();
  const asked = q.get("coin") ?? "";
  const [coin, setCoin] = useState((LIVE_COINS as readonly string[]).includes(asked) ? asked : "XLM");
  const [stake, setStake] = useState(STAKES.find((s) => String(s) === q.get("stake")) ?? 2);
  // Whoever comes first takes the open corner, and one of the house does after a few seconds. Without a house only a friend can.
  const waiting = !house && !error;
  const alone = !waiting && !house?.ready;
  const priced = list.data?.coins;
  // Nobody could win a bout without prices, so none is opened then. Our server says the same.
  const dark = !!priced && !priced.includes(coin);
  const short = !!w.address && w.balance !== null && w.balance < xlmToStroops(stake);
  const others = (list.data?.open ?? []).filter((b) => b.a !== (w.address ?? w.guest));
  const picture = usePicture(w.address);
  const myself = useMyFighter();
  useEffect(() => warmUp(w.address ? pairOf(w.address, null, { a: picture }).a : undefined), [w.address, picture]);
  const fight = (friend: boolean) => !friend && !w.address
    ? () => void actions.run(() => w.guestFight(coin, stake).then((bout) => nav(livePath(bout)), w.report))
    : act((who) => open({ coin, stake, friend }, who));
  const spin = w.busy ? <span className="spinner" /> : null;
  return (
    <div className="screen setup">
      <Bar back="/play" title="Live" />
      <Warmup me={wrestler(myself, "")} rival={null} name="Rival" a={{ sym: coin }} b={null} pot={stake * 2} />
      <Desk symbol={coin} onSymbol={setCoin} coins={LIVE_COINS} offered={(s) => !priced?.length || priced.includes(s)} chart={LAST_MINUTES} label="Your Live bout">
        <h2 className="desk-ask live-ask">Best coin in {LIVE.length} s wins</h2>
        {house?.out ? (
          <OutOfXlm why={house.out} />
        ) : mine ? (
          <Link className="btn lg" to={livePath(mine)}>
            Back to your bout
          </Link>
        ) : dark ? (
          <p className="desk-dark" role="status">
            {priced.length ? `No live price for ${coin} right now` : "Live prices are down. Trying again."}
          </p>
        ) : (
          <>
            <div className="desk-go">
              <Seg label="Stake" value={stake} onChange={setStake} unit="XLM each" items={STAKES.map((s) => ({ key: s, label: s }))} />
              {short ? (
                <button className="btn lg" disabled={!!w.busy} onClick={() => void actions.run(() => w.topUp()).catch(() => undefined)}>
                  {spin}
                  <span className="two">
                    Get test XLM
                    <i className="pays num">You have {stroopsToXlm(w.balance!, 2)}</i>
                  </span>
                </button>
              ) : (
                <button className="btn lg" disabled={!!w.busy || w.restoring || waiting} onClick={fight(alone)}>
                  {spin}
                  <span className="two">
                    {alone ? "Challenge a friend" : "Fight"}
                    <i className="pays num">{w.busy === "Test key in this browser" ? "Test key" : `Winner gets ${stake * 2} XLM`}</i>
                  </span>
                </button>
              )}
            </div>
            {!alone && !short && (
              <button className="desk-more" disabled={!!w.busy || w.restoring || waiting} onClick={fight(true)}>
                Challenge a friend
              </button>
            )}
          </>
        )}
      </Desk>
      <div className="wrap">
        <LiveRows list={others} now={now} title="Open corners" />
        <LiveRows list={list.data?.over ?? []} now={now} title="Last bouts" />
      </div>
    </div>
  );
}
