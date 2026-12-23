/**
 * A result that is late. A keeper settles within a minute of the last bell; when none is running, the fight simply waits
 * on the chain with the stakes in the contract, and anybody can still settle it from the prices of its own bells. So this
 * goes by the clock and the contract's status, never by whether a keeper says it is on.
 */
const LATE = 120;
/** For about a day the oracle still has a bell's price. After that the contract gives the stakes back instead. */
const KEPT = 86_400;

/** `due` is the bell (or the deal) that should have been acted on, in seconds. */
export const isLate = (due: number, now: number) => now >= due + LATE;

/** What to say about it in one line. `yours`: the reader has a stake in it. No time is promised, because nobody knows one. */
export function lateWords(due: number, now: number, yours: boolean, what: "result" | "deal" = "result"): [string, string] {
  const safe = yours ? "Your stake is safe" : "The stakes are safe";
  const paid = what === "result" && now < due + KEPT;
  return [`The ${what} is late.`, paid ? `${safe}, and ${yours ? "it's" : "they're"} paid from the bell's prices.` : `${safe}.`];
}
