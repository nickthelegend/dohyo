/** Recent on-chain activity: every Dohyo contract's events from Soroban RPC. */
import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { server } from "./chain.js";
import { DEPLOYMENT, allSets, type Game } from "./sets.js";
import { stroopsToXlm } from "./network.js";

export interface ArenaEvent {
  /** "clash" | "room" | "royale" | "season" | "squad" */
  kind: string;
  /** e.g. "open", "join", "settle", "bet", "ko", "win" */
  action: string;
  /** One short human line, built only from the event's own fields. */
  text: string;
  txHash: string;
  ledger: number;
  at: string;
  /** Link target inside the app, when the event names a fight or room. */
  path?: string;
}

/** Ledger of the first Dohyo contract deploy (deployments/testnet.json, clash.deployLedger). */
export const FIRST_DEPLOY_LEDGER = 6_298_740;

const sym = (v: xdr.ScVal) => {
  try {
    return String(scValToNative(v));
  } catch {
    return "?";
  }
};

function describe(kind: string, action: string, d: Record<string, unknown>): { text: string; path?: string } {
  const id = d.id !== undefined ? String(d.id) : undefined;
  const room = d.room !== undefined ? String(d.room) : undefined;
  const xlm = (k: string) => (typeof d[k] === "bigint" ? `${stroopsToXlm(d[k] as bigint)} XLM` : "");
  if (kind === "clash") {
    const path = id ? `/clash/${id}` : undefined;
    if (action === "open") return { text: `Fight #${id} opened, ${xlm("stake")} a corner`, path };
    if (action === "join") return { text: `Fight #${id} matched`, path };
    if (action === "settle") return { text: d.winner ? `Fight #${id} knockout` : d.stale ? `Fight #${id} void, refunded` : `Fight #${id} draw, refunded`, path };
    if (action === "cancel") return { text: `Fight #${id} cancelled`, path };
  }
  if (kind === "room") {
    const path = room ? `/rooms/${room}` : undefined;
    if (action === "bet") return { text: `Room #${room}: ${xlm("amount")} on ${d.up ? "Up" : "Down"}`, path };
    if (action === "settle") return { text: `Room #${room} round settled, pool ${xlm("pool")}`, path };
    if (action === "create") return { text: `Room #${room} opened`, path };
    if (action === "wallet") return { text: `Room wallet ${typeof d.delta === "bigint" && (d.delta as bigint) < 0n ? "withdrawal" : "deposit"}` };
  }
  if (kind === "royale") {
    const path = id ? `/royale/${id}` : undefined;
    if (action === "create") return { text: `Royale #${id} opened, entry ${xlm("stake")}`, path };
    if (action === "join") return { text: `Royale #${id}: fighter entered`, path };
    if (action === "start") return { text: `Royale #${id} dealt by drand`, path };
    if (action === "ko") return { text: `Royale #${id}: knockout`, path };
    if (action === "win") return { text: `Royale #${id}: last one standing`, path };
    if (action === "end") return { text: `Royale #${id} ended`, path };
  }
  if (kind === "season") {
    const path = "/leaderboard";
    if (action === "sponsor") return { text: `Season pot: ${xlm("amount")} added, now ${xlm("pot")}`, path };
    if (action === "score") return { text: `Season: +${d.added} points, ${d.points} in all`, path };
    if (action === "record") return { text: `${d.royale ? "Royale" : "Fight"} #${id} recorded for the season${d.counted ? "" : ", no points"}`, path };
    if (action === "close") return { text: `Season closed: ${xlm("paid")} paid, ${xlm("rolled")} rolled over`, path };
    if (action === "house") return { text: `${d.name} registered as a house bot`, path };
  }
  if (kind === "squad") {
    const path = id ? `/squads/${id}` : undefined;
    if (action === "create") return { text: `Squad ${d.name} started`, path };
    if (action === "join") return { text: `Squad #${id}: seat ${d.seats} of 3 taken`, path };
    if (action === "vault") return { text: `Squad #${id}: vault opened, 2 of 3 to move it`, path };
    if (action === "leave") return { text: `Squad #${id}: a member left`, path };
  }
  return { text: `${kind} ${action}` };
}

/** Filters for the events of these games on every contract they were ever on. A filter takes five contracts. */
export function eventFilters(games: Game[], squads = false): rpc.Api.EventFilter[] {
  const ids = [...new Set([...allSets().flatMap((s) => games.map((g) => s[g])), ...(squads ? [DEPLOYMENT.squads] : [])])];
  return Array.from({ length: Math.ceil(ids.length / 5) }, (_, i) => ({ type: "contract", contractIds: ids.slice(5 * i, 5 * i + 5) }));
}

/** The ledger a getEvents cursor points at (the top 32 bits of its event id). */
export const cursorLedger = (cursor: string) => Number(BigInt(cursor.split("-")[0]) >> 32n);

/**
 * The newest contract events across the Dohyo contracts, newest first.
 * Looks back `ledgers` ledgers (about 5 s each; RPC keeps roughly 7 days).
 */
export async function recentEvents(limit = 20, ledgers = 17_280): Promise<ArenaEvent[]> {
  const [latest, health] = await Promise.all([server.getLatestLedger(), server.getHealth()]);
  // A start ledger before the RPC's retention window returns nothing, so clamp it.
  // RPC also scans a bounded ledger range per call, so never start before the contracts existed.
  const from = (back: number) => Math.max(health.oldestLedger + 1, FIRST_DEPLOY_LEDGER, latest.sequence - back);
  const filters = eventFilters(["clash", "rooms", "royale", "season"], true);
  // getEvents pages forward and scans a bounded stretch of ledgers per call, so a quiet stretch comes back
  // empty with more to read behind it. Walk until the cursor reaches the newest ledger, and keep the tail.
  const walk = async (startLedger: number) => {
    let page = await server.getEvents({ startLedger, filters, limit: 200 });
    let events = page.events as rpc.Api.EventResponse[];
    for (let i = 0; i < 60 && cursorLedger(page.cursor) < latest.sequence - 1; i++) {
      page = await server.getEvents({ cursor: page.cursor, filters, limit: 200 });
      events = events.concat(page.events as rpc.Api.EventResponse[]).slice(-Math.max(400, 2 * limit));
    }
    return events;
  };
  // A whole day takes some four seconds to read. On most days the last two hours already hold enough.
  let events = ledgers > 1_440 ? await walk(from(1_440)) : [];
  if (events.length < 2 * limit) events = await walk(from(ledgers));
  const out: ArenaEvent[] = [];
  for (const e of events) {
    const [k, a] = e.topic;
    if (!k || !a) continue;
    const kind = sym(k);
    const action = sym(a);
    let data: Record<string, unknown> = {};
    // #[topic] fields (the fight or room id) ride in the third topic.
    const third = e.topic[2] ? (() => { try { return scValToNative(e.topic[2]); } catch { return undefined; } })() : undefined;
    try {
      const v = scValToNative(e.value);
      if (v && typeof v === "object") data = v as Record<string, unknown>;
    } catch {
      /* keep the topic-only line */
    }
    if (third !== undefined) data = kind === "room" ? { room: third, ...data } : kind === "season" ? { season: third, ...data } : { id: third, ...data };
    const { text, path } = describe(kind, action, data);
    out.push({ kind, action, text, txHash: e.txHash, ledger: e.ledger, at: e.ledgerClosedAt, path });
  }
  return out.reverse().slice(0, limit);
}
