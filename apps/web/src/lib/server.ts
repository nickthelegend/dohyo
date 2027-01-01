/** The Dohyo server: relay, keeper status, names, room chat, squads, coach. Off-chain parts are labelled in the UI. */
import { PRODUCT, type Clash, type LiveWire, type QuickWire, type TickWire } from "@dohyo/sdk";

/** Set VITE_DOHYO_SERVER when the API lives elsewhere. Otherwise a build calls the address it was served from. */
export const SERVER = (import.meta.env.VITE_DOHYO_SERVER || import.meta.env.VITE_AGON_SERVER || (import.meta.env.DEV ? "http://localhost:8787" : `${location.origin}/api`)).replace(/\/$/, "");

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(SERVER + path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new Error(/^https?:\/\/(localhost|127\.)/.test(SERVER) ? `The ${PRODUCT} server at ${SERVER} is not reachable. Start it with pnpm run server.` : `${PRODUCT}'s server isn't answering. Try again in a minute.`);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && (body.error as string)) || `server ${res.status}`);
  return body as T;
}

export interface Health {
  ok: boolean;
  toppingUp: boolean;
  relay: string | null;
  keeper: string | null;
  /** Why the coach is off, in words to show as they are. */
  coachOff: string | null;
}
export interface HouseBot {
  name: string;
  address: string;
  balance: string | null;
}
export interface House {
  ready: boolean;
  error?: string;
  maxStake?: string;
  /** Why no new fight can be paid for right now. */
  out?: string;
  bots: HouseBot[];
  log: { at: string; bot: string; action: string; hash?: string; seconds?: number }[];
}
/** A squad that wants a rival, and the stakes to pick from. */
export interface SquadWaiting {
  id: string;
  name: string;
  symbol: string;
  up: boolean;
  stake: number;
}
export const SQUAD_STAKES = [1, 2, 5, 10];
/** How a squad's search for a rival stands. */
export interface SquadMatch {
  waiting?: Omit<SquadWaiting, "id" | "name">;
  pair?: { rival: { id: string; name: string }; yourTurn: boolean; startTs: number; clash?: string; done?: boolean; error?: string };
}
export interface Crowd {
  watching: number;
  cheers: [number, number];
}
/** A fight as our server copied it from the contracts. */
export interface FightCopy {
  id: string;
  creator: string;
  joiner: string | null;
  invited: string | null;
  a: { symbol: string; up: boolean; start: string; end: string; score: string };
  b: { symbol: string; up: boolean; start: string; end: string; score: string };
  bOpen: boolean;
  stake: string;
  startTs: number;
  rounds: number;
  status: Clash["status"]["tag"];
  winner: string | null;
  stale: boolean;
  settledAt: number;
}
/** The Live bouts as our server follows them. Without a contract on testnet there is nothing but `contract: null`. */
export interface LiveList {
  contract: string | null;
  ready?: boolean;
  /** The coins that have a live price right now. */
  coins?: string[];
  error?: string;
  open?: LiveWire[];
  running?: LiveWire[];
  over?: LiveWire[];
  /** What a bot picked and went by, from the moment it did, by `opener:n`. `move`: of its coin in the last minute, 1e9 = 100%. */
  picks?: Record<string, { bot: string; coin: string; move: string }>;
  log?: { bout: string; what: string; hash?: string; seconds?: number }[];
}
/** The first quick bouts, which are only looked up any more. */
export interface QuickList {
  contract: string | null;
  ready?: boolean;
  open?: QuickWire[];
  running?: QuickWire[];
  over?: QuickWire[];
  /** `bout` is "<opener>:<n>". */
  log?: { at: string; bout: string; what: string; hash?: string; seconds?: number }[];
}
/** This browser at a clash: random, kept for the tab only. */
const viewer = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

export const api = {
  house: () => j<House>("/house"),
  /** How many fights had somebody in them, how many were bot against bot, and who, bots left out, fought the newest of the first. */
  fightCounts: () => j<{ others: number; bots: number; newest: string[][] }>("/fights"),
  /** One account's fights, or everybody's but the bots' own. */
  fights: (who?: string) => j<FightCopy[]>(`/fights/list${who ? `?who=${who}` : ""}`),
  /** Keeps a fresh clash or royale for a friend: the house waits until HOLD_UNTIL before it closes. */
  hold: (kind: "clash" | "royale", id: bigint) => j<{ ok: true }>(`/house/hold/${kind}/${id}`, { method: "POST", body: "{}" }),
  live: () => j<LiveList>("/live"),
  /** The same for a Live bout, which our bots would otherwise take at once. */
  holdLive: (opener: string, n: number) => j<{ ok: true }>(`/house/hold/live/${opener}:${n}`, { method: "POST", body: "{}" }),
  /** The signed prices of these seconds, ten minutes of them at most. */
  ticks: (from: number, to: number) => j<{ ticks: TickWire[] }>(`/live/ticks?from=${from}&to=${to}`),
  quick: () => j<QuickList>("/quick"),
  fillSquad: (id: bigint, passes: Record<string, string>) => j<{ hashes: string[] }>(`/house/squad/${id}`, { method: "POST", body: JSON.stringify({ passes }) }),
  waitingSquads: () => j<SquadWaiting[]>("/squads/waiting"),
  watch: (id: bigint, cheer?: 0 | 1) => j<Crowd>(`/watch/${id}`, { method: "POST", body: JSON.stringify({ viewer, cheer }) }),
  health: () => j<Health>("/health"),
  /** Test XLM from the relay, for a new account that Friendbot couldn't fill. */
  welcome: (address: string) => j<{ data: { hash: string } }>("/relay/welcome", { method: "POST", body: JSON.stringify({ address }) }),
  keeper: () => j<{ keeper: string | null; log: { at: string; action: string; hash?: string; note?: string }[] }>("/keeper"),
  /** The picture a chat shows for a link to this fight. */
  pictureUrl: (id: bigint | number) => `${SERVER}/picture/clash/${id}.jpg`,
  get: <T,>(path: string) => j<T>(path),
};
