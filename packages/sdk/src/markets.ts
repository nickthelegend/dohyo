/**
 * The assets a fighter can back: every symbol on the two Reflector testnet
 * feeds (listed live with `assets()` on Dec 17 2026). Feed 0 is Reflector's
 * external CEX & DEX feed, feed 1 its fiat FX + gold feed; both quote in USD.
 */
export interface MarketInfo {
  feed: 0 | 1;
  symbol: string;
  name: string;
  kind: "coin" | "stable" | "fx" | "gold";
}

const coin = (symbol: string, name: string): MarketInfo => ({ feed: 0, symbol, name, kind: "coin" });
const stable = (symbol: string, name: string): MarketInfo => ({ feed: 0, symbol, name, kind: "stable" });
const fx = (symbol: string, name: string): MarketInfo => ({ feed: 1, symbol, name, kind: "fx" });

export const MARKETS: MarketInfo[] = [
  coin("BTC", "Bitcoin"),
  coin("ETH", "Ether"),
  coin("XLM", "Stellar Lumens"),
  coin("SOL", "Solana"),
  coin("XRP", "XRP"),
  coin("ADA", "Cardano"),
  coin("AVAX", "Avalanche"),
  coin("DOT", "Polkadot"),
  coin("LINK", "Chainlink"),
  coin("ATOM", "Cosmos"),
  coin("UNI", "Uniswap"),
  coin("MATIC", "Polygon"),
  { feed: 1, symbol: "XAU", name: "Gold (troy oz)", kind: "gold" },
  fx("EUR", "Euro"),
  fx("GBP", "British pound"),
  fx("CHF", "Swiss franc"),
  fx("CAD", "Canadian dollar"),
  fx("MXN", "Mexican peso"),
  fx("BRL", "Brazilian real"),
  fx("ARS", "Argentine peso"),
  fx("THB", "Thai baht"),
  stable("USDT", "Tether"),
  stable("USDC", "USD Coin"),
  stable("DAI", "Dai"),
  stable("EURC", "Euro Coin"),
];

export function market(symbol: string): MarketInfo {
  const m = MARKETS.find((x) => x.symbol === symbol);
  if (!m) throw new Error(`unknown market ${symbol}`);
  return m;
}

/** Non-stable markets, the default picker list. */
export const FIGHT_MARKETS = MARKETS.filter((m) => m.kind !== "stable");

/** Reflector prices carry 14 decimals. */
export const PRICE_DECIMALS = 14;

export function priceToNumber(p: bigint): number {
  return Number(p) / 1e14;
}

export function formatUsd(p: bigint | number): string {
  const v = typeof p === "bigint" ? priceToNumber(p) : p;
  if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (v >= 1) return v.toFixed(4);
  return v.toPrecision(5);
}

/** Contract score (SCORE_SCALE = 1e9 = +100%) as a percent string. */
export function scorePct(score: bigint | number, digits = 3): string {
  const v = Number(score) / 1e7;
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
}
