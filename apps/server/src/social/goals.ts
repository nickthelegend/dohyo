/** The day's three goals: who did which. What they are and what they change is in the SDK (goals.ts). */
import { GOALS, goalDay, goalLevel, goalsOf, type GoalId, type GoalLevel, type Goals, type SocialActions } from "@dohyo/sdk";
import { only, type Commit, type Context } from "./context.ts";
import { refuse } from "./errors.ts";

const total = (x: Context, who: string) => x.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM goals WHERE who = ?", who)!.n;
export const levelOf = (x: Context, who: string | null): GoalLevel => (who ? goalLevel(total(x, who)) : 0);

export function goals(x: Context, viewer: string | null): Goals {
  const day = goalDay(Date.now());
  const done = new Set(viewer ? x.db.all<{ goal: string }>("SELECT goal FROM goals WHERE who = ? AND day = ?", viewer, day).map((g) => g.goal) : []);
  const n = viewer ? total(x, viewer) : 0;
  return { day, goals: goalsOf(day).map((id) => ({ id, done: done.has(id) })), total: n, level: goalLevel(n) };
}

/** Counts once a day, and only what is on today's list. */
export function reach(x: Context, who: string, goal: GoalId) {
  const day = goalDay(Date.now());
  if (goalsOf(day).includes(goal)) x.db.run("INSERT OR IGNORE INTO goals (who, day, goal) VALUES (?, ?, ?)", who, day, goal);
}

/** What only the page can see. A message in the squad's chat is counted where it arrives (index.ts). */
export function done(x: Context, viewer: string, b: SocialActions["goal.done"]["in"]): Commit<Goals> {
  only(b, ["goal"]);
  if (!GOALS.includes(b.goal)) refuse("BAD_INPUT", "There is no such goal.");
  if ((b.goal as GoalId) === "say") refuse("BAD_INPUT", "The server counts that one itself.");
  return () => {
    reach(x, viewer, b.goal);
    return goals(x, viewer);
  };
}
