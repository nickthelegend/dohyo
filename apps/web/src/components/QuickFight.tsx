/** The shortest way into a fight, in one row: a coin, a call, a stake, one button. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useWallet } from "../lib/wallet";
import { sideOf, useOpenClash } from "../lib/fight";
import { useHouse } from "./common";
import { useJoin } from "./join";
import { CoinToken, DirPick, OutOfXlm, Seg } from "./ui";

const COINS = ["XLM", "BTC", "ETH", "SOL"];

export function QuickFight() {
  const w = useWallet();
  const join = useJoin();
  const { house } = useHouse();
  const open = useOpenClash();
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState(2);
  const talos = house?.ready ? house.bots.find((b) => b.name === "Talos") : undefined;
  const go = async () => {
    const who = await join();
    if (who) await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake, rounds: 1, invited: talos?.address }, who);
  };
  if (house?.out) return <OutOfXlm why={house.out} />;
  return (
    <section className="dock quick" aria-label="Start a fight">
      <div className="coins" role="group" aria-label="Your coin">
        {COINS.map((s) => (
          <button key={s} aria-pressed={s === sym} onClick={() => setSym(s)}>
            <CoinToken sym={s} size={36} />
            <span>{s}</span>
          </button>
        ))}
        <Link to="/play/clash" aria-label="More coins and options">
          <span className="dots" aria-hidden="true">
            •••
          </span>
          <span>More</span>
        </Link>
      </div>
      <DirPick up={up} onChange={setUp} sm />
      <Seg label="Stake" value={stake} onChange={setStake} unit="XLM" items={[1, 2, 5].map((n) => ({ key: n, label: n }))} />
      <button className="btn lg" disabled={!!w.busy} onClick={() => go().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null}
        {w.busy ? "One moment" : talos ? "Fight Talos now" : "Find a rival"}
      </button>
    </section>
  );
}
