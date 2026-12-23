/**
 * Three small things to do each day, the same three for everybody, new at 00:00 UTC. None needs XLM, and a day nobody
 * comes costs them nothing. They only change how somebody's wrestler looks, so the server takes the app's word for the
 * ones it can't see itself. Never show somebody else's as an achievement.
 */
export const GOALS = ["practice", "cheer", "down", "watch", "say"] as const;
export type GoalId = (typeof GOALS)[number];

export interface Goals {
  /** Days since 1970, UTC. */
  day: number;
  goals: { id: GoalId; done: boolean }[];
  /** How many they ever finished. It never goes down. */
  total: number;
  level: GoalLevel;
}

/** How somebody's wrestler looks: plain, and three steps up. */
export type GoalLevel = 0 | 1 | 2 | 3;
export const GOAL_LEVELS = [3, 10, 25] as const;
export const goalLevel = (total: number) => GOAL_LEVELS.filter((n) => total >= n).length as GoalLevel;

export const goalDay = (ms: number) => Math.floor(ms / 86_400_000);

/** Every pair of the four that need neither XLM nor a squad. Neighbours, the last and the first too, have at most one in common. */
const PAIRS: [GoalId, GoalId][] = [
  ["practice", "cheer"],
  ["down", "watch"],
  ["practice", "watch"],
  ["cheer", "down"],
  ["practice", "down"],
  ["cheer", "watch"],
];
/** A day's three. The one that needs a squad is always the last. */
export const goalsOf = (day: number): [GoalId, GoalId, GoalId] => [...PAIRS[((day % PAIRS.length) + PAIRS.length) % PAIRS.length], "say"];
