/**
 * Live smoke test with two CLI keypairs (not passkeys): opens an XLM up vs
 * XLM down clash on the next boundary, joins it, waits for the end boundary
 * plus Reflector's publish, settles, and prints every hash.
 */
import { Agon, JOIN_LEAD, nextBoundary, sendWithKeypair, xlmToStroops, scorePct, statusOf } from "../packages/sdk/src/index.ts";
import { identity } from "./lib.ts";

const a = identity("agon-deployer");
const b = identity("agon-keeper");
const A = new Agon(a.publicKey());
const B = new Agon(b.publicKey());
const start = nextBoundary(JOIN_LEAD + 40);
console.log(`start boundary ${start} (${new Date(start * 1000).toISOString()})`);
const open = await sendWithKeypair<bigint>(A.clash.h, await A.clash.open({
  creator: a.publicKey(),
  a: { market: { feed: 0, symbol: "XLM" }, up: true },
  b: { market: { feed: 0, symbol: "XLM" }, up: false },
  stake: xlmToStroops(1),
  startTs: start,
  rounds: 1,
}), a);
const id = BigInt(open.result);
console.log(`open #${id}: ${open.hash}`);
const join = await sendWithKeypair(B.clash.h, await B.clash.join(id, b.publicKey(), { market: { feed: 0, symbol: "XLM" }, up: false }), b);
console.log(`join: ${join.hash}`);
const end = start + 300;
for (;;) {
  const now = Math.floor(Date.now() / 1000);
  if (now >= end) {
    try {
      const s = await sendWithKeypair(B.clash.h, await B.clash.settle(id), b);
      const c = await A.clash.get(id);
      console.log(`settle: ${s.hash} status ${statusOf(c.status)} winner ${c.winner} a ${scorePct(c.a_score)} b ${scorePct(c.b_score)}`);
      break;
    } catch (e) {
      console.log(`settle not ready: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  await new Promise((r) => setTimeout(r, 20_000));
}
