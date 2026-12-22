/** What the + in a chat can add: a challenge anybody here can take, or a fight of yours that is already on chain. */
import { useState } from "react";
import { stroopsToXlm, type CardRef } from "@agon/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { allClashes, phaseOf } from "../lib/arena";
import { sideOf, useOpenClash } from "../lib/fight";
import { store } from "../lib/social";
import { ErrorBox, nameOf, useNames } from "../components/common";
import { CoinToken, Empty, Seg, SkeletonRows } from "../components/ui";
import { Sheet } from "../components/sheet";
import { CallPick } from "../components/Desk";
import type { Plus } from "./Composer";

export function usePlus(channel: string) {
  const [open, setOpen] = useState<"challenge" | "share" | null>(null);
  const w = useWallet();
  const plus: Plus[] = [
    { label: "Challenge", art: "/art/tile-clash.webp", run: () => setOpen("challenge") },
    { label: "My fights", art: "/art/tab-play.webp", run: () => setOpen("share") },
  ];
  const send = (card: CardRef) => {
    setOpen(null);
    void store.say(channel, { card }).catch(w.report);
  };
  const sheets = (
    <>
      <Sheet open={open === "challenge"} onClose={() => setOpen(null)} title="Throw a challenge">
        <Challenge onDone={send} />
      </Sheet>
      <Sheet open={open === "share"} onClose={() => setOpen(null)} title="My fights">
        {open === "share" && <Mine onPick={send} />}
      </Sheet>
    </>
  );
  return { plus, sheets };
}

function Challenge({ onDone }: { onDone: (c: CardRef) => void }) {
  const w = useWallet();
  const open = useOpenClash(true);
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState(2);
  const go = async () => onDone({ kind: "clash", id: String(await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake, rounds: 1, hold: true })) });
  return (
    <>
      <CallPick symbol={sym} onSymbol={setSym} up={up} onUp={setUp} label="Your coin" />
      <Seg label="Stake" value={stake} onChange={setStake} unit="XLM each" items={[1, 2, 5, 10].map((n) => ({ key: n, label: n }))} />
      <button className="btn lg block" disabled={!!w.busy} onClick={() => void go().catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Challenge everyone here
      </button>
    </>
  );
}

function Mine({ onPick }: { onPick: (c: CardRef) => void }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = usePoll(async () => (await allClashes()).filter((c) => c.creator === w.address || c.joiner === w.address).slice(0, 20), [w.address]);
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <SkeletonRows n={3} />;
  if (!list.data.length) return <Empty art="/art/glaux-search.webp">No fights yet</Empty>;
  return (
    <div className="mine-list">
      {list.data.map((c) => {
        const foe = c.creator === w.address ? c.joiner : c.creator;
        const ph = phaseOf(c, now);
        return (
          <button key={String(c.id)} onClick={() => onPick({ kind: "clash", id: String(c.id) })}>
            <CoinToken sym={c.a.market.symbol} size={40} />
            <span className="grow">
              <b className="lines-1">{foe ? nameOf(names, foe) : "Open corner"}</b>
              <span>{ph === "won" ? (c.winner === w.address ? "You won" : "You lost") : ph === "live" ? "Live" : ph === "open" || ph === "waiting" ? "Soon" : "Over"}</span>
            </span>
            <span className="num">{stroopsToXlm(c.stake * 2n, 0)} XLM pot</span>
          </button>
        );
      })}
    </div>
  );
}
