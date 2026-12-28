/** The shortest way into a fight: a coin with its chart, a call, a stake, one button. */
import { CAST, RIVAL_BOT } from "../art";
import { useState } from "react";
import { Link } from "react-router-dom";
import { RESOLUTION, nextBoundary } from "@dohyo/sdk";
import { useNow } from "../lib/hooks";
import { useWallet } from "../lib/wallet";
import { leadFor } from "../lib/corner";
import { sideOf, useOpenClash } from "../lib/fight";
import { plainName } from "../lib/offer";
import { useOffer } from "../lib/prices";
import { useHouse } from "./common";
import { useJoin } from "./join";
import { Desk } from "./Desk";
import { Warmup } from "./Warmup";
import { useMyFighter } from "../bout/cast";
import { wrestler } from "../fighters";
import { DirPick, OutOfXlm, Seg } from "./ui";

/** The house bot as it stands across from you. */
export const HOUSE = wrestler("iwao", "-white");

export function QuickFight() {
  const w = useWallet();
  const now = useNow();
  const join = useJoin();
  const { house } = useHouse();
  const open = useOpenClash();
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState(2);
  const talos = house?.ready ? house.bots.find((b) => b.name === CAST.rival) : undefined;
  const start = nextBoundary(leadFor(talos?.address), now);
  const offer = useOffer();
  const me = useMyFighter();
  const still = !offer.ok(sym, null, 1);
  const go = async () => {
    const who = await join();
    if (who) await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake, rounds: 1, invited: talos?.address }, who);
  };
  return (
    <>
    <Warmup me={wrestler(me, "")} rival={talos || !house ? HOUSE : null} name={talos || !house ? RIVAL_BOT : "Anyone"} a={{ sym, up }} b={{ sym, up: !up }} pot={stake * 2} />
    <Desk symbol={sym} onSymbol={setSym} bet={{ up, start, end: start + RESOLUTION }} bell={{ word: "Starts in", at: start }} label="Start a fight">
      <h2 className="desk-ask">{sym} in 5 minutes: up or down?</h2>
      <DirPick up={up} onChange={setUp} />
      {house?.out ? (
        <OutOfXlm why={house.out} />
      ) : (
        <div className="desk-go" data-tour="go">
          <Seg label="Stake" value={stake} onChange={setStake} unit="XLM each" items={[1, 2, 5].map((n) => ({ key: n, label: n }))} />
          <button className="btn lg" disabled={!!w.busy || still} onClick={() => go().catch(w.report)}>
            {w.busy ? <span className="spinner" /> : null}
            {w.busy ? (
              "One moment"
            ) : still ? (
              <span className="two">
                {plainName(sym)}
                <i className="pays">{offer.why}</i>
              </span>
            ) : (
              <span className="two">
                {talos ? `Fight ${RIVAL_BOT}` : "Challenge anyone"}
                <i className="pays num">Winner gets {stake * 2} XLM</i>
              </span>
            )}
          </button>
        </div>
      )}
      <Link to="/play/clash" className="desk-more">
        More options
      </Link>
    </Desk>
    </>
  );
}
