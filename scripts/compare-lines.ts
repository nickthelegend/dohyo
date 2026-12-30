/** Replay the 11 fights in record-fights.ts, trade for trade. Cursors are Coinbase trade ids just after each
 * closing bell (in corner order). Start with the preceding price so the old line can fill a quiet ten seconds. */
import { readFileSync } from "node:fs";
import { coinbaseProduct, tape, type Trade } from "../packages/sdk/src/index.ts";
import type { ClashFact } from "../apps/server/src/social/facts.ts";

const cursors: Record<string, number[]> = {
  1: [171528916], 3: [171531547], 9: [63504110, 73992671], 11: [865193758, 367491721],
  15: [367493151, 171615469], 50: [146544139, 173377635], 61: [1197211891, 865261100],
  62: [173379665], 71: [865267809], 76: [263075592, 73997227], 85: [1197625366],
};

async function load(coin: string, cursor: number, from: number, end: number) {
  const rows: Trade[] = [];
  while (!rows.length || rows.at(-1)!.t >= from) {
    const r = await fetch(`https://api.exchange.coinbase.com/products/${coinbaseProduct(coin)}/trades?limit=1000&after=${cursor}`);
    if (!r.ok) throw new Error(`Coinbase answered ${r.status} for ${coin}.`);
    const page = await r.json() as { trade_id: number; time: string; price: string; size: string }[];
    if (!page.length) throw new Error("Coinbase has no more trades.");
    for (const x of page) rows.push({ id: x.trade_id, t: Date.parse(x.time) / 1000, p: Number(x.price), size: Number(x.size) });
    cursor = rows.at(-1)!.id;
    await new Promise((ok) => setTimeout(ok, 180));
  }
  if (rows[0].t < end) throw new Error("Missing trades before the closing bell.");
  return rows;
}

// 0baf4de's fine line at a bell: mean price per ten seconds, then the mean of 30 such prices.
function old(rows: Trade[], bell: number) {
  let sum = 0;
  for (let t = bell - 300; t < bell; t += 10) {
    const inBeat = rows.filter((x) => x.t >= t && x.t < t + 10);
    const last = inBeat.length ? t : Math.floor(rows.find((x) => x.t < t)!.t / 10) * 10;
    const prices = inBeat.length ? inBeat : rows.filter((x) => x.t >= last && x.t < last + 10);
    sum += prices.reduce((v, x) => v + x.p, 0) / prices.length;
  }
  return sum / 30;
}

const recorded: { kind: string; id: string; value: ClashFact }[] = JSON.parse(readFileSync(new URL("../apps/server/test/social/testnet.json", import.meta.url), "utf8"));
const misses = { old: [] as string[], vwap: [] as string[], spot: [] as string[] };
for (const [id, ids] of Object.entries(cursors)) {
  const c = recorded.find((r) => r.kind === "clash" && r.id === id)!.value;
  const start = c.startTs, end = start + c.rounds * 300;
  const a = await load(c.a.symbol, ids[0], start - 300, end);
  const b = ids.length === 1 ? a : await load(c.b.symbol, ids[1], start - 300, end);
  const actual = c.winner === c.creator ? 1 : -1;
  for (const kind of ["old", "vwap", "spot"] as const) {
    const move = (rows: Trade[], up: boolean) => {
      const at = kind === "vwap" ? tape(rows) : kind === "old" ? (t: number) => old(rows, t) : (t: number) => rows.find((x) => x.t < t)!.p;
      const p = at(start), q = at(end);
      if (!p || !q) throw new Error(`No price for #${id}.`);
      return (q / p - 1) * (up ? 1 : -1);
    };
    if (Math.sign(move(a, c.a.up) - move(b, c.b.up)) !== actual) misses[kind].push(id);
  }
  console.log(`#${id} checked`);
}
console.log(Object.keys(cursors).length, "fights. Disagreements by method", misses);
