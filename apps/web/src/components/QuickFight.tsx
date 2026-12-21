/** The shortest way into a fight: a coin, a call, one button. Makes the passkey account on the way if needed. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { nextBoundary } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { clock } from "../lib/hooks";
import { LEAD, sideOf, useOpenClash } from "../lib/fight";
import { useTick } from "../lib/live";
import { useHouse } from "./common";
import { CoinToken, DirPick } from "./ui";

const COINS = ["XLM", "BTC", "ETH", "SOL"];

export function QuickFight({ now }: { now: number }) {
  const w = useWallet();
  const { house, error } = useHouse();
  const open = useOpenClash();
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const tick = useTick(sym);
  const talos = house?.ready ? house.bots.find((b) => b.name === "Talos") : undefined;
  const bell = nextBoundary(LEAD, now);
  const go = async () => {
    const who = w.address ?? (await w.create(""));
    await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake: 2, rounds: 1, invited: talos?.address }, who);
  };
  return (
    <section className="quick" aria-label="Start a fight">
      <div className="q-coins" role="group" aria-label="Your coin">
        {COINS.map((s) => (
          <button key={s} aria-pressed={s === sym} onClick={() => setSym(s)}>
            <CoinToken sym={s} size={30} />
            <span>{s}</span>
          </button>
        ))}
      </div>
      <DirPick up={up} onChange={setUp} sm />
      <button className="btn opp q-go" disabled={!!w.busy} onClick={() => go().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null}
        {w.busy ? w.busy : talos ? "Fight Talos now" : "Find a rival"}
      </button>
      <p className="q-note">
        {tick && (
          <>
            {sym} is at <b className="num">${tick.price.toPrecision(5)}</b>.{" "}
          </>
        )}
        2 XLM each, five minutes, next bell in <b className="num">{clock(bell - now)}</b>.{" "}
        {talos ? (w.address ? "Talos is the house bot; he answers in seconds." : "Your passkey is the account: no wallet, no seed phrase, free testnet XLM.") : error ? "The house bots are offline, so send the link to a friend." : "Anyone can take the other corner."}{" "}
        <Link className="link" to="/play/clash">
          More options
        </Link>
      </p>
    </section>
  );
}
