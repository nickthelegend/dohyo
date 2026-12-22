/**
 * Pays last week's top three and closes the season, for when no server is running to do it. Anyone may make this call;
 * the Season contract works out who gets what. It pays from a throwaway friendbot account, so it needs no keys, and
 * gets that account more test XLM if storage is dear that day.
 *
 *   pnpm close:season
 */
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, TESTNET, resultOf, sendWithKeypair, stroopsToXlm } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "./lib.ts";

const read = new Agon().season;
const last = (await read.season()) - 1n;
const [s, board] = await Promise.all([read.summary(last), read.board(last)]);
const at = (ts: bigint) => new Date(Number(ts) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
if (s.closed_at) console.log(`Season ${last} was closed on ${at(s.closed_at)}.`);
else if (BigInt(Math.floor(Date.now() / 1000)) < s.closes_at) console.log(`Season ${last} can be closed from ${at(s.closes_at)}. Nothing was sent.`);
else if (!s.pot && !board.length) console.log(`Season ${last} had no pot and nobody on the board. This one can be closed from ${at((await read.summary(last + 1n)).closes_at)}.`);
else {
  const kp = Keypair.random();
  const { season: api } = new Agon(kp.publicKey());
  const fb = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
  if (!fb.ok) throw new Error(`friendbot ${fb.status}`);
  noteScriptAccount(kp.publicKey(), "pnpm close:season");
  const tx = await api.close(last);
  const { paid } = resultOf<{ paid: { who: string; amount: bigint }[] }>(tx);
  const { hash } = await sendWithKeypair(api.h, tx, kp);
  console.log(`Closed season ${last}: ${paid.map((p) => `${p.who} ${stroopsToXlm(p.amount)} XLM`).join(", ") || "nobody to pay, the pot rolls over"}\n    ${hash}`);
}
