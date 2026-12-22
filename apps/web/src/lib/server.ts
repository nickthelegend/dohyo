/** The Agon server: relay, keeper status, names, room chat, squads, coach. Off-chain parts are labelled in the UI. */
import { PRODUCT } from "@agon/sdk";

/** Set VITE_AGON_SERVER when the API lives elsewhere. Otherwise a build calls the address it was served from. */
export const SERVER = (import.meta.env.VITE_AGON_SERVER || (import.meta.env.DEV ? "http://localhost:8787" : `${location.origin}/api`)).replace(/\/$/, "");

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(SERVER + path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new Error(`The ${PRODUCT} server at ${SERVER} is not reachable. Start it with pnpm run server.`);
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
  coach: boolean;
}
export interface ChatMessage {
  id: number;
  room: number;
  author: string;
  name: string;
  text: string;
  at: number;
}
export interface CoachStep {
  tool: string;
  input: unknown;
  output: string;
}
export interface CoachReply {
  ok: boolean;
  model?: string;
  answer?: string;
  error?: string;
  steps?: CoachStep[];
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
/** This browser at a clash: random, kept for the tab only. */
const viewer = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

export const api = {
  house: () => j<House>("/house"),
  /** Keeps a fresh clash or royale for a friend: the house waits until 40 s before the bell. */
  hold: (kind: "clash" | "royale", id: bigint) => j<{ ok: true }>(`/house/hold/${kind}/${id}`, { method: "POST", body: "{}" }),
  fillSquad: (id: bigint, passes: Record<string, string>) => j<{ hashes: string[] }>(`/house/squad/${id}`, { method: "POST", body: JSON.stringify({ passes }) }),
  waitingSquads: () => j<SquadWaiting[]>("/squads/waiting"),
  /** Asking as a member also tells the server that the squad is still here. */
  match: (id: string, by?: string) => j<SquadMatch>(`/squads/${id}/match${by ? `?by=${by}` : ""}`),
  setMatch: (id: string, by: string, want: Omit<SquadWaiting, "id" | "name"> | null) => j<SquadMatch>(`/squads/${id}/match`, { method: "POST", body: JSON.stringify({ by, ...(want ?? { leave: true }) }) }),
  watch: (id: bigint, cheer?: 0 | 1) => j<Crowd>(`/watch/${id}`, { method: "POST", body: JSON.stringify({ viewer, cheer }) }),
  health: () => j<Health>("/health"),
  /** Test XLM from the relay, for a new account that Friendbot couldn't fill. */
  welcome: (address: string) => j<{ data: { hash: string } }>("/relay/welcome", { method: "POST", body: JSON.stringify({ address }) }),
  names: () => j<Record<string, string>>("/names"),
  setName: (address: string, name: string) => j<{ ok: true }>("/names", { method: "POST", body: JSON.stringify({ address, name }) }),
  chat: (room: number) => j<ChatMessage[]>(`/chat/${room}`),
  say: (room: number, author: string, text: string) => j<ChatMessage>(`/chat/${room}`, { method: "POST", body: JSON.stringify({ author, text }) }),
  chatStream: (room: number) => new EventSource(`${SERVER}/chat/${room}/stream`),
  coach: (question: string, context: Record<string, unknown>) => j<CoachReply>("/coach", { method: "POST", body: JSON.stringify({ question, context }) }),
  keeper: () => j<{ keeper: string | null; log: { at: string; action: string; hash?: string; note?: string }[] }>("/keeper"),
  cardUrl: (id: bigint | number) => `${SERVER}/card/clash/${id}.svg`,
  get: <T,>(path: string) => j<T>(path),
  post: <T,>(path: string, body: unknown) => j<T>(path, { method: "POST", body: JSON.stringify(body) }),
};
