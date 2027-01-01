/**
 * Which contract a fight, a room round, a royale or a season is on.
 *
 * Clash, Rooms, Royale and Season were deployed a second time, with the rule that nobody gets in later than four minutes
 * before a bell in the contracts themselves. Nothing was moved: a fight ends and pays on the contract it began on. The
 * new ones count on from a higher number, so a number alone says where a fight is and every old link stays true. A room
 * round goes by its opening bell and a season by its last second.
 *
 * `timeline` in deployments/testnet.json is the only switch. Its last line is what is in use today, and going back to
 * older contracts is one more line.
 */
import { DEPLOYED } from "./deployment.js";

export type Game = "clash" | "rooms" | "royale" | "season";
/** Four contracts that belong together. */
export interface GameSet extends Record<Game, string> {
  /** The numbers its first fight and its first royale got. */
  firstClash: number;
  firstRoyale: number;
}
export interface Deployed {
  sets: Record<string, GameSet>;
  /** Which set is in use, from which second on, oldest first. */
  timeline: { from: number; set: string }[];
  squads: string;
  /** The first quick bout's contract. No page offers it any more, and its bouts stay on it. */
  quick?: string;
  /** The Live bout's contract. Without it the server and the page don't offer one. */
  live?: string;
  deployer: string;
}

/** Seconds in a season, on every Season contract. */
export const SEASON = 604_800;

/** The set in use at a second. */
const setAt = (ts: number): GameSet => DEPLOYED.sets[([...DEPLOYED.timeline].reverse().find((t) => t.from <= ts) ?? DEPLOYED.timeline[0]).set];
/** The contracts in use today: whatever is new goes there. */
export const currentSet = (): GameSet => DEPLOYED.sets[DEPLOYED.timeline[DEPLOYED.timeline.length - 1].set];
/** The sets in use between two seconds. */
export const setsBetween = (from: number, to: number): GameSet[] => [...new Set([from, ...DEPLOYED.timeline.map((t) => t.from).filter((t) => t > from && t < to)].map(setAt))];
/** Every set that is or was in use, today's first. */
export function allSets(): GameSet[] {
  const today = currentSet();
  return [today, ...[...new Set(DEPLOYED.timeline.map((t) => DEPLOYED.sets[t.set]))].reverse().filter((s) => s !== today)];
}

const firstOf = (kind: "clash" | "royale", s: GameSet) => (kind === "clash" ? s.firstClash : s.firstRoyale);
/** Where a fight or a royale is, by its number. */
export function fightSet(kind: "clash" | "royale", id: bigint | number): GameSet {
  const first = (s: GameSet) => firstOf(kind, s);
  const sets = allSets().sort((a, b) => first(b) - first(a));
  return sets.find((s) => first(s) <= Number(id)) ?? sets[sets.length - 1];
}
/** The how-manieth of its own contract a fight or a royale is. The numbers have no gaps, but a later contract begins at 1000. */
export const nth = (kind: "clash" | "royale", id: bigint | number): number => Number(id) - firstOf(kind, fightSet(kind, id)) + 1;
/** Where a room round is, by its opening bell. */
export const roundSet = (lockTs: bigint | number): GameSet => setAt(Number(lockTs));
/** Where a season is scored and paid: on the contracts in use in its last second. */
export const seasonSet = (season: bigint | number): GameSet => setAt((Number(season) + 1) * SEASON - 1);

/** The contract of a fight or a royale. */
export const contractFor = (kind: "clash" | "royale", id: bigint | number): string => fightSet(kind, id)[kind];
/** The Rooms contract of a round. */
export const roomsFor = (lockTs: bigint | number): string => roundSet(lockTs).rooms;
/** The Season contract that keeps a season's points and pot. */
export const seasonFor = (season: bigint | number): string => seasonSet(season).season;

/** What a contract of this game is, whichever set it is from, or null for any other address. */
export function gameAt(address: string): { game: Game; set: GameSet } | null {
  for (const set of allSets()) for (const game of ["clash", "rooms", "royale", "season"] as const) if (set[game] === address) return { game, set };
  return null;
}

/**
 * Squads that `pnpm rehearse` founded. The Squads registry isn't deployed twice and never forgets a squad, so they are on
 * it for good. The app leaves them out of its lists.
 */
export const REHEARSAL_SQUADS: ReadonlySet<string> = new Set(["48", "49", "50", "51"]);

/** Today's contracts by name. */
export const DEPLOYMENT = {
  get clash() {
    return currentSet().clash;
  },
  get rooms() {
    return currentSet().rooms;
  },
  get royale() {
    return currentSet().royale;
  },
  get season() {
    return currentSet().season;
  },
  get squads() {
    return DEPLOYED.squads;
  },
  get quick() {
    return DEPLOYED.quick;
  },
  get live() {
    return DEPLOYED.live;
  },
  get deployer() {
    return DEPLOYED.deployer;
  },
};
