/** The practice games: points only. `live` ones run on one coin's trades, picked on the page. */
export interface Game {
  slug: string;
  name: string;
  /** What you do, on the board until you do it. */
  goal: string;
  live: boolean;
}
export const GAMES: Game[] = [
  { slug: "tap-grid", name: "Tap Grid", goal: "Tap where the price will go", live: true },
  { slug: "draw-the-line", name: "Draw the Line", goal: "Draw the next 20 seconds", live: true },
  { slug: "rocket", name: "Rocket", goal: "Land before the fire", live: true },
  { slug: "hot-streak", name: "Hot Streak", goal: "Up or down in 8 seconds?", live: true },
  { slug: "safe-zone", name: "Safe Zone", goal: "Drag the zone. Tighter pays more", live: true },
  { slug: "path-pick", name: "Path Pick", goal: "Set all four legs", live: true },
  { slug: "candle-call", name: "Candle Call", goal: "Long body or long wick?", live: true },
  { slug: "coin-race", name: "Coin Race", goal: "Who wins the next 30 seconds?", live: false },
  { slug: "rewind", name: "Rewind", goal: "What came next?", live: false },
  { slug: "mines", name: "Mines", goal: "Avoid today's four worst coins", live: false },
  { slug: "more-or-less", name: "More or Less", goal: "Which did better today?", live: false },
];
/** Coins that trade often enough to move within seconds. */
export const FAST = ["BTC", "ETH", "SOL"];
/** Coins on the exchange that we have a mark for. */
export const POOL = "BTC ETH SOL XRP XLM ADA AVAX LINK UNI BNB DOGE LTC ZEC NEAR ONDO SUI TAO WLD AERO ENA INJ AAVE ARB OP TIA RENDER LDO PENDLE SEI".split(" ");
