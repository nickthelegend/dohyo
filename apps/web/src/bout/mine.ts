/** What this browser remembers of its practice bouts: who you fight as, and how you have won. No points, no money. */
import { useSyncExternalStore } from "react";
import { techniqueBy, type TechniqueId } from "@dohyo/sdk";
import { PLAYABLE } from "../fighters";

export interface Mine {
  fighter?: string;
  ways: TechniqueId[];
  bouts: number;
  won: number;
}
const KEY = "dohyo:bout";
const read = (): Mine => {
  const none: Mine = { ways: [], bouts: 0, won: 0 };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Mine>;
    return {
      fighter: PLAYABLE.some(([d]) => d === v.fighter) ? v.fighter : undefined,
      ways: Array.isArray(v.ways) ? v.ways.filter((w) => techniqueBy(w)) : [],
      bouts: Number(v.bouts) || 0,
      won: Number(v.won) || 0,
    };
  } catch {
    return none;
  }
};
let mine = read();
const subs = new Set<() => void>();
export const useMine = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => mine);
function keep(next: Mine) {
  mine = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(mine));
  } catch {
    // Storage is full or blocked: it lasts as long as the page.
  }
  subs.forEach((f) => f());
}
export const fightAs = (fighter: string) => keep({ ...mine, fighter });
/** Notes one bout to its end. Says whether that way of winning is new. */
export function noteBout(won: boolean, way: TechniqueId | null): boolean {
  const fresh = won && !!way && !mine.ways.includes(way);
  keep({ ...mine, bouts: mine.bouts + 1, won: mine.won + (won ? 1 : 0), ways: fresh ? [...mine.ways, way] : mine.ways });
  return fresh;
}
