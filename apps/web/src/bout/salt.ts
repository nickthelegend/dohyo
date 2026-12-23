import type { GoalLevel } from "@dohyo/sdk";

/**
 * The salt somebody throws before the bell, by how many small goals they ever finished: white, pink, blue, then both at
 * once and twice as much of it. None of them is a corner's colour, a winner's gold or a price's green or red.
 */
const [WHITE, PINK, BLUE] = ["#ffffff", "#ff9ec4", "#7fa8ff"];
export const SALT: Record<GoalLevel, readonly string[]> = { 0: [WHITE], 1: [PINK], 2: [BLUE], 3: [PINK, BLUE, WHITE] };
export const saltOf = (level: GoalLevel, i: number) => SALT[level][i % SALT[level].length];
/** How many grains fly, next to the usual. */
export const handful = (level: GoalLevel, n: number) => (level === 3 ? n * 2 : n);
