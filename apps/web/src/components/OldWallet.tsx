import { actions } from "../lib/action";
/** XLM that stayed in the room wallet of an earlier Rooms contract, and the one way out: back to its player. */
import { stroopsToXlm } from "@dohyo/sdk";
import { agon } from "../lib/arena";
import { usePoll } from "../lib/hooks";
import { useWallet } from "../lib/wallet";

export function OldWallet() {
  const w = useWallet();
  const left = usePoll(() => (w.address ? agon.rooms.leftBehind(w.address) : Promise.resolve(0n)), [w.address, w.activity.length], 0);
  if (!left.data || !w.address) return null;
  const { address } = w;
  const back = async () => void (await w.send(await agon.rooms.takeBack(address, left.data!), `Took ${stroopsToXlm(left.data!)} XLM back from the old room wallet`));
  return (
    <div className="old-wallet">
      <span className="grow">
        <b className="num">{stroopsToXlm(left.data)} XLM</b>
        <span>in the old room wallet</span>
      </span>
      <button className="btn sm" disabled={!!w.busy} onClick={() => void actions.run(() => back()).catch(w.report)}>
        {w.busy ? <span className="spinner" /> : null} Back to my account
      </button>
    </div>
  );
}
