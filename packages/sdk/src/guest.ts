/** Quick is the one mode that accepts a temporary player in the app. The browser signs the exact Quick call.
 * The relay is the transaction source. Neither the key nor a signed transaction envelope goes to it. */
import type { Keypair } from "@stellar/stellar-sdk";
import { Agon } from "./agon.js";
import { resultOf, returnOf, server } from "./chain.js";
import { TESTNET } from "./network.js";
import { relay, signAuthWithKeypair } from "./relay.js";
import { fund } from "./top-up.js";

export async function openGuest(url: string, key: Keypair, coin: string, stake: bigint) {
  const a = key.publicKey();
  const quick = new Agon().quick;
  // A retry after a lost HTTP response must find the first bout, even if it has already paid.
  if (await quick.opened(a)) return { a, n: 1 };
  const existing = await server.getAccount(a).catch(() => null);
  const funded = existing ? undefined : (await fund(server, TESTNET.friendbot, a)).hash;
  const tx = await quick.open(a, coin, stake);
  if (resultOf<number>(tx) !== 1) throw new Error("This key already has a bout.");
  const sent = await relay(url, await signAuthWithKeypair(tx, key));
  const opened = sent.data.hash;
  const n = await returnOf<number>(opened).catch(() => 1);
  return { a, n, opened, funded };
}

export async function takeBackGuest(url: string, key: Keypair) {
  const tx = await new Agon().quick.takeBack(key.publicKey());
  return (await relay(url, await signAuthWithKeypair(tx, key))).data.hash;
}
