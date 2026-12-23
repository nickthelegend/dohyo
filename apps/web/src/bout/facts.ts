/** What the ring needs to know about a real fight besides its two scores. Pure, so the tests can walk through it. */
import { PULL, leadOf, type GoalLevel, type TechniqueId } from "@dohyo/sdk";
import type { Phase as Fight } from "../lib/arena";
import type { Phase } from "./engine";

export interface BoutFacts {
  /** The gap in % that is three quarters of the way to the rope. Null while nothing was measured. */
  pull: number | null;
  /** How it was won. Null until the server has worked it out. */
  technique: TechniqueId | null;
  /** Whether the Season contract gave points for it. Null until it has said so. */
  counted: boolean | null;
  /** The colour of the salt in each corner (salt.ts). Looks, nothing else. */
  looks: { a: GoalLevel; b: GoalLevel };
}
export const NO_FACTS: BoutFacts = { pull: null, technique: null, counted: null, looks: { a: 0, b: 0 } };

/** From -1 (b far ahead) to 1; level while a score is missing. */
export const leadIn = (a: number | null, b: number | null, pull: number | null) => (a === null || b === null ? 0 : leadOf(a, b, pull ?? PULL));

/** What the two in the ring are doing. `left` is what the clock says, `known` whether both scores are there. */
export function stanceOf({ ph, left, decided, known, feed }: { ph: Fight; left: number; decided: boolean; known: boolean; feed: boolean }): Phase {
  if (decided) return "over";
  // Stamp, salt and down to the line in the last five seconds before the opening bell.
  if (ph === "waiting") return left <= 5 ? "ready" : "rest";
  // Nobody pushes by a price nobody has.
  if (ph === "live") return feed && known ? "live" : "rest";
  if (ph === "settling") return feed && known ? "hold" : "rest";
  if (ph === "draw" || ph === "void" || ph === "cancelled" || ph === "expired") return "even";
  return "rest";
}
