/**
 * A fight written as a line: "BTC up 2 XLM", "eth down 5 min". Coin, side, stake and time come in any order, and what
 * isn't said stays as it is on the desk. Nothing is guessed: one word it doesn't know, and it says which.
 */
import { FIGHT_MARKETS, MARKETS } from "@dohyo/sdk";
import { LENGTHS } from "./offer";

export interface Typed {
  sym?: string;
  up?: boolean;
  /** XLM each. */
  stake?: number;
  /** Five-minute rounds. */
  rounds?: number;
}

export const EXAMPLES = ["BTC up 2 XLM", "ETH down 5 min"] as const;
/** The largest stake the desk offers. */
export const MOST = 10;
export const wholeStake = (n: number) => Number.isInteger(n) && n >= 1 && n <= MOST;

const words = (s: string) => s.split(" ");
const UP = words("up higher rise rises rising long above");
const DOWN = words("down lower fall falls falling drop drops dropping short below");
const XLM = words("xlm lumen lumens");
const MINUTES = words("m min mins minute minutes");
const HOURS = words("h hr hrs hour hours");
const SECONDS = words("s sec secs second seconds");
const DOLLARS = words("usd usdc usdt dollar dollars buck bucks");
const QUIET = words("a an i the bet fight call stake think say says it is goes go going will for in on at with to and next please");
const NAMES: Record<string, string> = {
  ...Object.fromEntries(FIGHT_MARKETS.filter((m) => m.kind === "coin").map((m) => [m.name.toLowerCase(), m.symbol])),
  ...Object.fromEntries(FIGHT_MARKETS.map((m) => [m.symbol.toLowerCase(), m.symbol])),
  ...{ ethereum: "ETH", stellar: "XLM", lumen: "XLM", lumens: "XLM", ripple: "XRP", gold: "XAU", euro: "EUR", pound: "GBP", franc: "CHF", baht: "THB" },
};
const CLOSED = MARKETS.filter((m) => !FIGHT_MARKETS.includes(m)).map((m) => m.symbol.toLowerCase());
const TIMES = `Fights run ${LENGTHS.slice(0, -1).map((r) => r * 5).join(", ")} or ${LENGTHS.at(-1)! * 5} min.`;

const split = (line: string) =>
  line
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\uFE0F/g, "")
    .replace(/[▲↑⬆📈]/gu, " up ")
    .replace(/[▼↓⬇📉]/gu, " down ")
    .replace(/[$#](?=[a-z])/g, "")
    .replace(/\$\s*(\d+(?:\.\d+)?)/g, "$1 usd")
    .replace(/([a-z])-(?=[a-z])/g, "$1 ")
    .replace(/(\d)(?=[a-z])/g, "$1 ")
    .replace(/([a-z])(?=\d)/g, "$1 ")
    .split(/[\s,;:!?/()"'“”‘’]+/)
    .map((w) => w.replace(/\.+$/, ""))
    .filter(Boolean);

/** Either the parts of the fight, or in a few words what is wrong with the line. */
export function readCall(line: string): { call: Typed } | { no: string } {
  const said = split(line), call: Typed = {};
  let minutes: number | undefined;
  for (let i = 0; i < said.length; i++) {
    const w = said[i], unit = said[i + 1] ?? "";
    const amount = /^\d+(\.\d+)?$/.test(w) ? Number(w) : null;
    if (amount !== null || HOURS.slice(3).includes(w)) {
      const n = amount ?? 1, u = amount === null ? w : unit;
      if (DOLLARS.includes(u)) return { no: "Stakes are in XLM." };
      if (SECONDS.includes(u)) return { no: TIMES };
      const time = MINUTES.includes(u) ? n : HOURS.includes(u) ? n * 60 : null;
      if (amount !== null && (time !== null || XLM.includes(u))) i++;
      if (time !== null) {
        if (minutes !== undefined) return { no: "One time, please." };
        minutes = time;
      } else {
        if (call.stake !== undefined) return { no: "One stake, please." };
        call.stake = n;
      }
    } else if (UP.includes(w) || DOWN.includes(w)) {
      const up = UP.includes(w);
      if (call.up !== undefined && call.up !== up) return { no: "Up or down? Pick one." };
      call.up = up;
    } else if (Object.hasOwn(NAMES, w)) {
      if (call.sym && call.sym !== NAMES[w]) return { no: "One coin at a time." };
      call.sym = NAMES[w];
    } else if (CLOSED.includes(w)) {
      return { no: `No fights on ${w.toUpperCase()}.` };
    } else if (w === "usd" ? !call.sym : !QUIET.includes(w)) {
      return { no: `What is "${[...w].slice(0, 14).join("")}${[...w].length > 14 ? "…" : ""}"?` };
    }
  }
  if (call.stake !== undefined && !wholeStake(call.stake)) return { no: `Stake 1 to ${MOST} whole XLM.` };
  if (minutes !== undefined) {
    call.rounds = LENGTHS.find((r) => r * 5 === minutes);
    if (!call.rounds) return { no: TIMES };
  }
  return Object.keys(call).length ? { call } : { no: said.length ? "Which coin? Up or down?" : "" };
}
