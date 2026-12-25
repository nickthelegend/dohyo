/** Fights that the season doesn't count, for tests: it takes no stake below one XLM, and the app offers none. */
import { Agon, STROOPS, nextBoundary, sendWithKeypair, type Side } from "../packages/sdk/dist/index.js";
import { ownAccount } from "../scripts/accounts.ts";
import { say } from "./players.ts";

/** A fight for half an XLM each that nobody is in any more. /play/clash?rematch=<it> opens the next one for as much. */
export async function halfXlm(): Promise<bigint> {
  const kp = await ownAccount("pnpm test:browser");
  const { clash } = new Agon(kp.publicKey());
  const up = (symbol: string): Side => ({ market: { feed: 0, symbol }, up: true });
  const { result: id } = await sendWithKeypair<bigint>(clash.h, await clash.open({ creator: kp.publicKey(), a: up("BTC"), b: up("ETH"), stake: STROOPS / 2n, startTs: nextBoundary(360), rounds: 1 }), kp);
  await sendWithKeypair(clash.h, await clash.cancel(id), kp);
  say("all", `#${id} for half an XLM each was opened and called off`);
  return id;
}
