/**
 * The way into a quick bout: a coin with its chart, a stake, one button. There is no up or down to pick: the number
 * that draws the minutes draws that as well (docs/QUICK.md).
 */
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { QUICK_COINS, xlmToStroops, stroopsToXlm } from "@dohyo/sdk";
import { useNow } from "../lib/hooks";
import { useMyQuick, useOpenQuick, useQuickList, quickPath } from "../lib/useQuick";
import { useWallet } from "../lib/wallet";
import { useHouse } from "../components/common";
import { Desk } from "../components/Desk";
import { useAct } from "../components/join";
import { QuickList } from "../components/quick-bits";
import { Bar } from "../components/shell";
import { OutOfXlm, Seg } from "../components/ui";

const STAKES = [1, 2, 5];
/** The minutes come out of the last day, so that is what the chart shows. The price of now decides nothing here. */
export const LAST_DAY = { first: "1d", decides: false } as const;

export default function QuickLobby() {
  const w = useWallet();
  const now = useNow();
  const act = useAct();
  const open = useOpenQuick();
  const { house } = useHouse();
  const list = useQuickList();
  const mine = useMyQuick();
  const [q] = useSearchParams();
  const asked = q.get("coin") ?? "";
  const [coin, setCoin] = useState((QUICK_COINS as readonly string[]).includes(asked) ? asked : "XLM");
  const [stake, setStake] = useState(STAKES.find((s) => String(s) === q.get("stake")) ?? 2);
  const [picked, setRival] = useState<"bot" | "friend" | null>(null);
  const bots = !!house?.ready;
  const rival = picked ?? (bots ? "bot" : "friend");
  const short = w.balance !== null && w.balance < xlmToStroops(stake);
  const others = (list.data?.open ?? []).filter((b) => b.a !== w.address);
  const spin = w.busy ? <span className="spinner" /> : null;
  return (
    <div className="screen setup">
      <Bar back="/play" title="Quick" />
      <Desk symbol={coin} onSymbol={setCoin} coins={QUICK_COINS} chart={LAST_DAY} label="Your quick bout">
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
                <button className="btn lg" disabled={!!w.busy} onClick={() => void w.topUp().catch(() => undefined)}>
                  {spin}
                  <span className="two">
                    Get test XLM
                    <i className="pays num">You have {stroopsToXlm(w.balance!, 2)}</i>
                  </span>
                </button>
              ) : (
                <button className="btn lg" disabled={!!w.busy} onClick={act((who) => open({ coin, stake, friend: rival === "friend" }, who))}>
                  {spin}
                  <span className="two">
                    {rival === "bot" ? "Fight a bot" : "Challenge a friend"}
                    <i className="pays num">Winner gets {stake * 2} XLM</i>
                  </span>
                </button>
              )}
            </div>
            <div className="quick-odds">
              <b>50:50. Pure luck.</b>
              <button className="link" onClick={() => setRival(rival === "bot" ? "friend" : "bot")} disabled={!bots}>
                {rival === "bot" ? "Invite a friend" : bots ? "Fight a bot" : ""}
              </button>
            </div>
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
