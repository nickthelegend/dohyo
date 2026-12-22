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

/** On the feed's list but without a price, so every contract refuses it. Old prices and fights still need its name. */
const NO_PRICE = ["MATIC"];
/** What the app lets a player pick: not the stables, and nothing the contracts refuse (test/testnet/picker.test.ts asks them). */
export const FIGHT_MARKETS = MARKETS.filter((m) => m.kind !== "stable" && !NO_PRICE.includes(m.symbol));
export const canFight = (symbol: string) => FIGHT_MARKETS.some((m) => m.symbol === symbol);

const ON_COINBASE = ["XLM", "BTC", "ETH", "SOL", "XRP", "ADA", "AVAX", "DOT", "LINK", "ATOM", "UNI"];
/** Where Coinbase trades this coin, for watching a fight move. Null for gold, currencies and stables: those have no minutes. */
export function coinbaseProduct(symbol: string): string | null {
  if (symbol === "MATIC") return "POL-USD";
  return ON_COINBASE.includes(symbol) ? `${symbol}-USD` : null;
}

/** Reflector prices carry 14 decimals. */
export const PRICE_DECIMALS = 14;

export function priceToNumber(p: bigint): number {
  return Number(p) / 1e14;
}

/**
 * A dollar price with thousands separators and a fixed number of decimals for its size, so it never changes width as
 * it ticks: 45,324 / 1,465.60 / 57.270 / 0.11108. `extra` adds digits, for a verdict decided in the last one.
 */
export function formatUsd(p: bigint | number, extra = 0): string {
  const v = typeof p === "bigint" ? priceToNumber(p) : p;
  const a = Math.abs(v);
  const digits = a >= 10_000 ? (extra ? 2 : 0) : a >= 100 || a === 0 ? 2 : extra + (a >= 10 ? 3 : a >= 1 ? 4 : 4 - Math.floor(Math.log10(a)));
  return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Contract score (SCORE_SCALE = 1e9 = +100%) as a percent string. */
export function scorePct(score: bigint | number, digits = 3): string {
  const v = Number(score) / 1e7;
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
}
