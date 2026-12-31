import { actions } from "../lib/action";
/** What the + in a chat can add: a challenge anybody here can take, or a fight of yours that is already on chain. */
import { ART } from "../art";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { stroopsToXlm, type CardRef } from "@dohyo/sdk";
import { useWallet } from "../lib/wallet";
import { useNow, usePoll } from "../lib/hooks";
import { pastFights, phaseOf } from "../lib/arena";
import { sideOf, useOpenClash } from "../lib/fight";
import { notToday } from "../lib/offer";
import { useOffer } from "../lib/prices";
import { social, store } from "../lib/social";
import { ErrorBox, KindTag, nameOf, useNames } from "../components/common";
import { CoinToken, Empty, Seg, SkeletonRows } from "../components/ui";
import { Sheet } from "../components/sheet";
import { CallPick } from "../components/Desk";
import { NewCall } from "../pages/Calls";
import type { Plus } from "./Composer";

/** `rival`: in a conversation between two, the challenge is for the other one only. */
export function usePlus(channel: string, rival?: string) {
  const [open, setOpen] = useState<"challenge" | "share" | "call" | null>(null);
  const w = useWallet();
  const nav = useNavigate();
  const plus: Plus[] = [
    { label: "Challenge", art: ART.clash, run: () => setOpen("challenge") },
    { label: "My fights", art: ART.tabPlay, run: () => setOpen("share") },
    { label: "Call", art: ART.scroll, run: () => setOpen("call") },
  ];
  // Only a squad plays together. The bot's message with the table's card tells everybody else in the channel.
  if (channel.startsWith("squad:")) plus.push({ label: "Closest", art: ART.podium, run: () => void social.act("party.open", { channel }).then((p) => (store.seat(p), nav(`/party/${p.id}`)), w.report) });
  const send = (card: CardRef) => {
    setOpen(null);
    void store.say(channel, { card }).catch(w.report);
  };
  const sheets = (
    <>
      <Sheet open={open === "challenge"} onClose={() => setOpen(null)} title="Throw a challenge">
        <Challenge onDone={send} rival={rival} />
      </Sheet>
      <Sheet open={open === "call"} onClose={() => setOpen(null)} title="New call">
        {open === "call" && <NewCall onDone={() => setOpen(null)} />}
      </Sheet>
      <Sheet open={open === "share"} onClose={() => setOpen(null)} title="My fights">
        {open === "share" && <Mine onPick={send} />}
      </Sheet>
    </>
  );
  return { plus, sheets };
}

function Challenge({ onDone, rival }: { onDone: (c: CardRef) => void; rival?: string }) {
  const w = useWallet();
  const open = useOpenClash(true);
  const names = useNames();
  const [sym, setSym] = useState("XLM");
  const [up, setUp] = useState(true);
  const [stake, setStake] = useState(2);
  const offer = useOffer();
  const still = !offer.ok(sym, null, 1);
  const go = async () => onDone({ kind: "clash", id: String(await open({ a: sideOf(sym, up), b: sideOf(sym, !up), stake, rounds: 1, hold: true, invited: rival })) });
  return (
    <>
      <CallPick symbol={sym} onSymbol={setSym} up={up} onUp={setUp} label="Your coin" />
      <Seg label="Stake" value={stake} onChange={setStake} unit="XLM each" items={[1, 2, 5, 10].map((n) => ({ key: n, label: n }))} />
      <button className="btn lg block" disabled={!!w.busy || still} onClick={() => void actions.run(() => go()).catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} {still ? notToday(offer, sym) : rival ? `Challenge ${nameOf(names, rival)}` : "Challenge everyone here"}
      </button>
    </>
  );
}

function Mine({ onPick }: { onPick: (c: CardRef) => void }) {
  const w = useWallet();
  const now = useNow();
  const names = useNames();
  const list = usePoll(async () => (w.address ? (await pastFights(w.address)).slice(0, 20) : []), [w.address]);
  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <SkeletonRows n={3} />;
  if (!list.data.length) return <Empty art={ART.search}>No fights yet</Empty>;
  return (
    <div className="mine-list">
      {list.data.map((c) => {
        const foe = c.creator === w.address ? c.joiner : c.creator;
        const ph = phaseOf(c, now);
        return (
          <button key={String(c.id)} onClick={() => onPick({ kind: "clash", id: String(c.id) })}>
            <CoinToken sym={c.a.market.symbol} size={40} />
            <span className="grow">
              <b className="lines-1">{foe ? nameOf(names, foe) : "Open corner"} <KindTag a={foe} /></b>
              <span>{ph === "won" ? (c.winner === w.address ? "You won" : "You lost") : ph === "live" ? "Live" : ph === "open" || ph === "waiting" ? "Soon" : "Over"}</span>
            </span>
            <span className="num">{stroopsToXlm(c.stake * 2n, 0)} XLM pot</span>
          </button>
        );
      })}
    </div>
  );
}
