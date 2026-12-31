import { actions } from "../lib/action";
/**
 * The way into a quick bout: a coin with its chart, a stake, one button. There is no up or down to pick: the number
 * that draws the minutes draws that as well (docs/QUICK.md).
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { QUICK_COINS, xlmToStroops, stroopsToXlm } from "@dohyo/sdk";
import { warmUp } from "../bout/cut";
import { useMyFighter } from "../bout/cast";
import { pairOf, wrestler } from "../fighters";
import { useNow } from "../lib/hooks";
import { usePicture } from "../lib/names";
import { useMyQuick, useOpenQuick, useQuickList, quickPath } from "../lib/useQuick";
import { useWallet } from "../lib/wallet";
import { useHouse } from "../components/common";
import { Desk } from "../components/Desk";
import { useAct } from "../components/join";
import { QuickList } from "../components/quick-bits";
import { Bar } from "../components/shell";
import { OutOfXlm, Seg } from "../components/ui";
import { Warmup } from "../components/Warmup";

const STAKES = [1, 2, 5];
/** The minutes come out of the last day, so that is what the chart shows. The price of now decides nothing here. */
export const LAST_DAY = { first: "1d", decides: false } as const;
/** What happens to you here, on the chart itself: a light runs over the last day and stops on five minutes of it. */
const DRAW = {
  ...LAST_DAY,
  over: (
    <span className="quick-light" aria-hidden="true">
      <i />
    </span>
  ),
};

export default function QuickLobby() {
  const w = useWallet();
  const now = useNow();
  const act = useAct();
  const nav = useNavigate();
  const open = useOpenQuick();
  const { house, error } = useHouse();
  const list = useQuickList();
  const mine = useMyQuick();
  const [q] = useSearchParams();
  const asked = q.get("coin") ?? "";
  const [coin, setCoin] = useState((QUICK_COINS as readonly string[]).includes(asked) ? asked : "XLM");
  const [stake, setStake] = useState(STAKES.find((s) => String(s) === q.get("stake")) ?? 2);
  // Whoever comes first takes the open corner, and one of the house does after a few seconds. Without a house only a friend can.
  const waiting = !house && !error;
  const alone = !waiting && !house?.ready;
  const short = !!w.address && w.balance !== null && w.balance < xlmToStroops(stake);
  const others = (list.data?.open ?? []).filter((b) => b.a !== (w.address ?? w.guest));
  const picture = usePicture(w.address);
  const myself = useMyFighter();
  useEffect(() => warmUp(w.address ? pairOf(w.address, null, { a: picture }).a : undefined), [w.address, picture]);
  const fight = (friend: boolean) => !friend && !w.address
    ? () => void actions.run(() => w.guestFight(coin, stake).then((bout) => nav(quickPath(bout)), w.report))
    : act((who) => open({ coin, stake, friend }, who));
  const spin = w.busy ? <span className="spinner" /> : null;
  return (
    <div className="screen setup">
      <Bar back="/play" title="Quick" />
      <Warmup me={wrestler(myself, "")} rival={null} name="Anyone" a={{ sym: coin }} b={null} pot={stake * 2} />
      <Desk symbol={coin} onSymbol={setCoin} coins={QUICK_COINS} chart={DRAW} label="Your quick bout">
        <h2 className="desk-ask">Any 5 minutes decide. Pure luck.</h2>
        {house?.out ? (
          <OutOfXlm why={house.out} />
        ) : mine ? (
          <Link className="btn lg" to={quickPath(mine)}>
            Back to your bout
          </Link>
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
        <QuickList list={others} now={now} title="Open corners" />
        <QuickList list={list.data?.over ?? []} now={now} title="Last quick bouts" />
      </div>
    </div>
  );
}
