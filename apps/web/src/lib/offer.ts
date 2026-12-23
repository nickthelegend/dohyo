/**
 * Which coins and lengths a picker may offer. Gold and most currencies end most rounds where they began, and a fight on
 * that is a tie, so the server measures the last day every hour (packages/sdk/src/still.ts) and turns away the same
 * choices. Until it has answered, only the coins are offered.
 */
import { lengthFor, market, moves, STILL_FOR, type Still } from "@dohyo/sdk";

/** Five minutes to an hour, in rounds of five. */
export const LENGTHS = [1, 2, 3, 6, 12];

export interface Offer {
  /** Whether a fight on `a` up or down, or on `a` against `b`, is offered over this many rounds. */
  ok: (a: string, b: string | null, rounds: number) => boolean;
  /** The length asked for if it is offered, else the shortest that is, else null. */
  fit: (a: string, b: string | null, want: number, from?: readonly number[]) => number | null;
  /** Why something is greyed, in three words. */
  why: string;
}
/** `now` in seconds. Screens use `useOffer` in prices.ts. */
export const offerOf = (still: Still | null | undefined, now: number): Offer => ({
  ok: (a, b, rounds) => moves(still, a, b, rounds, now),
  fit: (a, b, want, from = LENGTHS) => lengthFor(still, a, b, want, from, now),
  why: still && now - still.at <= STILL_FOR ? "Hardly moves today" : "Not measured yet",
});

/** What a button says instead, when the coin above it isn't offered. */
export const notToday = (offer: Offer, symbol: string) => `${plainName(symbol)}: ${offer.why.toLowerCase()}`;
/** "Gold", without what the market adds in brackets. */
export const plainName = (symbol: string) => market(symbol).name.replace(/ \(.*/, "");
