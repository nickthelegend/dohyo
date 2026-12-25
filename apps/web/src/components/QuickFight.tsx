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
import { DirPick, OutOfXlm, Seg } from "./ui";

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
  const still = !offer.ok(sym, null, 1);
  const go = async () => {
    const who = await join();
    if (who) await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake, rounds: 1, invited: talos?.address }, who);
  };
  return (
    <Desk symbol={sym} onSymbol={setSym} bet={{ up, start, end: start + RESOLUTION }} bell={{ word: "Bell in", at: start }} label="Start a fight">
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
  );
}
