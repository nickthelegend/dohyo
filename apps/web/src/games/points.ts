/** Practice points. They live in this browser, are worth nothing, and never touch a contract. */
import { useSyncExternalStore } from "react";

export interface Score {
  best: number;
  plays: number;
}
const KEY = "agon:practice";
const read = (): Record<string, Score> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Score>;
  } catch {
    return {};
  }
};
let all = read();
const subs = new Set<() => void>();
export const useScores = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => all);
/** Notes one finished round. Says whether it is a new best. */
export function record(game: string, points: number): boolean {
  const was = all[game] ?? { best: 0, plays: 0 };
  const best = points > was.best;
  all = { ...all, [game]: { best: Math.max(was.best, points), plays: was.plays + 1 } };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage is full or blocked: the score lasts as long as the page.
  }
  subs.forEach((f) => f());
  return best;
}
