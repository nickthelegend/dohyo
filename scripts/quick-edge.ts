/**
 * Is a quick bout a fair bet? The past day is public, so somebody who studies it could pick better than somebody who
 * doesn't. Reads a week of Reflector's own prices from testnet and works out, once an hour, how often the best pick
 * would have won if the five minutes were drawn from the 20 hours before. Needs no key and signs nothing. `pnpm quick-edge`
 */
import { reflectorWeek } from "./quick-week.ts";

const COINS = ["BTC", "ETH", "XLM", "SOL", "XRP", "ADA", "AVAX", "LINK"];
const PIECES = 240;
const SCALE = 1_000_000_000n;

const week = await reflectorWeek();
const bells = [...week.keys()];
/** How far each coin went in each piece, worked out as the contract does. A piece next to a missed bell is left out. */
const moves: number[][] = [];
for (let i = 1; i < bells.length; i++) {
  const [from, to] = [week.get(bells[i - 1]!)!, week.get(bells[i]!)!];
  if (bells[i]! - bells[i - 1]! !== 300 || COINS.some((c) => !from[c] || !to[c])) continue;
  moves.push(COINS.map((c) => Number(((to[c]! - from[c]!) * SCALE) / from[c]!)));
}

/** A coin and a direction, 1 for up and -1 for down. */
type Side = [coin: number, way: 1 | -1];
const sides = COINS.flatMap((_, i): Side[] => [[i, 1], [i, -1]]);
const name = ([c, way]: Side) => `${COINS[c]} ${way > 0 ? "up" : "down"}`;
const share = (day: number[][], a: Side, b: Side) => {
  let won = 0;
  let decided = 0;
  for (const m of day) {
    const d = m[a[0]]! * a[1] - m[b[0]]! * b[1];
    if (d !== 0) decided++;
    if (d > 0) won++;
  }
  return decided ? won / decided : 0.5;
};
const best = (l: { p: number; who: string }[]) => l.reduce((a, b) => (b.p > a.p ? b : a));
/** To win the most of `n` pieces if each is won with `p`. */
const most = (p: number, n: number) => {
  let sum = 0;
  for (let k = (n + 1) / 2; k <= n; k++) {
    let ways = 1;
    for (let i = 0; i < k; i++) ways = (ways * (n - i)) / (i + 1);
    sum += ways * p ** k * (1 - p) ** (n - k);
  }
  return sum;
};

const rules: Record<string, { p: number; who: string }[]> = {
  "One coin, up against down": [],
  "Two coins, both up": [],
  "Any two sides": [],
  "Any two sides, best of three pieces": [],
  "Any two sides, best of five pieces": [],
  "Picks hidden, against a random one": [],
};
for (let end = PIECES; end <= moves.length; end += 12) {
  const day = moves.slice(end - PIECES, end);
  const all = sides.flatMap((a) => sides.filter((b) => a !== b).map((b) => ({ a, b, p: share(day, a, b), who: `${name(a)} against ${name(b)}` })));
  const any = best(all);
  rules["One coin, up against down"]!.push(best(all.filter((x) => x.a[0] === x.b[0])));
  rules["Two coins, both up"]!.push(best(all.filter((x) => x.a[1] === 1 && x.b[1] === 1)));
  rules["Any two sides"]!.push(any);
  rules["Any two sides, best of three pieces"]!.push({ p: most(any.p, 3), who: any.who });
  rules["Any two sides, best of five pieces"]!.push({ p: most(any.p, 5), who: any.who });
  rules["Picks hidden, against a random one"]!.push(
    best(sides.map((s) => { const l = all.filter((x) => x.a === s); return { p: l.reduce((n, x) => n + x.p, 0) / l.length, who: name(s) }; })),
  );
}
const pc = (p: number) => `${(100 * p).toFixed(1)}%`;
const when = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
console.log(`${bells.length} bells of Reflector, ${when(bells[0]!)} to ${when(bells.at(-1)!)} UTC, ${moves.length} whole pieces, ${COINS.length} coins.`);
console.log(`The best pick over the ${PIECES} pieces before each of ${rules["Any two sides"]!.length} moments, one an hour:\n`);
console.log(`${"rule".padEnd(38)}median  worst`);
for (const [rule, l] of Object.entries(rules)) {
  const sorted = [...l].sort((a, b) => a.p - b.p);
  console.log(`${rule.padEnd(38)}${pc(sorted[Math.floor(l.length / 2)]!.p)}   ${pc(sorted.at(-1)!.p)}  ${sorted.at(-1)!.who}`);
}
let [first, second, even] = [0, 0, 0];
for (const m of moves) {
  for (let a = 0; a < COINS.length; a++) {
    for (let b = 0; b < COINS.length; b++) {
      if (a === b) continue;
      for (const way of [1, -1]) {
        const d = (m[a]! - m[b]!) * way;
        if (d > 0) first++;
        else if (d < 0) second++;
        else even++;
      }
    }
  }
}
console.log(`\nThe rule of the contract, coin against coin and the number draws rise or fall as well:`);
console.log(`over every pair, piece and direction the first player wins ${first}, the second ${second}, even ${even}.`);
