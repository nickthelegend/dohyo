/** The Live bout is the one mode that accepts a temporary player in the app. The browser signs the exact call.
 * The relay is the transaction source. Neither the key nor a signed transaction envelope goes to it. */
import type { Keypair } from "@stellar/stellar-sdk";
import { Agon, statusOf } from "./agon.js";
import { resultOf, returnOf, server } from "./chain.js";
import { TESTNET } from "./network.js";
import { relay, signAuthWithKeypair } from "./relay.js";
import { fund } from "./top-up.js";

export async function openGuest(url: string, key: Keypair, coin: string, stake: bigint) {
  const a = key.publicKey();
  const { live } = new Agon();
  // A retry after a lost HTTP response must find the bout that is still running. A finished one makes room for the next.
  const last = await live.opened(a);
  if (last && ["Open", "Matched"].includes(statusOf((await live.get(a, last)).status))) return { a, n: last };
  const existing = await server.getAccount(a).catch(() => null);
  const funded = existing ? undefined : (await fund(server, TESTNET.friendbot, a)).hash;
  const tx = await live.open(a, coin, stake);
  const next = resultOf<number>(tx);
  const sent = await relay(url, await signAuthWithKeypair(tx, key));
  const opened = sent.data.hash;
  const n = await returnOf<number>(opened).catch(() => next);
  return { a, n, opened, funded };
}

/** `quick`: the stake is in a bout of the first quick contract, which a page that was open for long may still have. */
export async function takeBackGuest(url: string, key: Keypair, quick = false) {
  const agon = new Agon();
  const tx = await (quick ? agon.quick : agon.live).takeBack(key.publicKey());
  return (await relay(url, await signAuthWithKeypair(tx, key))).data.hash;
}
