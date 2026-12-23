/** One day's goals as they change. Pure, so the tests can walk through a day. */
import type { GoalId, Goals } from "@dohyo/sdk";

export interface Day {
  goals: Goals | null;
  /** Reached on this page, and not yet looked at on the card. */
  fresh: GoalId[];
  /** The server doesn't answer, so there are no goals to show. */
  off: boolean;
}
export const NO_DAY: Day = { goals: null, fresh: [], off: false };

/** What the server said, on top of what was known. An answer that was overtaken takes nothing back. */
export function after(was: Day, said: Goals): Day {
  const old = was.goals;
  if (!old || said.day > old.day) return { goals: said, fresh: [], off: false };
  if (said.day < old.day) return was;
  const had = (id: GoalId) => old.goals.some((g) => g.id === id && g.done);
  const goals = said.goals.map((g) => ({ ...g, done: g.done || had(g.id) }));
  const fresh = [...was.fresh, ...goals.filter((g) => g.done && !had(g.id)).map((g) => g.id)];
  return { goals: { ...(said.total < old.total ? old : said), goals }, fresh, off: false };
}
/** How long until the next three, in ms. They change at 00:00 UTC. */
export const untilNext = (ms: number) => 86_400_000 - (ms % 86_400_000);
