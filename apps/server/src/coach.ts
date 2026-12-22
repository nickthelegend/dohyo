/**
 * Optional coach: Claude Haiku answers questions about a fight or a room
 * using read-only tools over live Reflector and contract data. Every tool
 * call and its result is returned so the app can show it. The coach has no
 * key and no wallet: it can't bet, join or sign anything.
 *
 * It costs money, so an API key alone doesn't switch it on. COACH_DAILY_USD
 * says how many dollars it may spend a day, and nothing is asked before the
 * most that call can cost has been set aside from that.
 */
import Anthropic from "@anthropic-ai/sdk";
import { Agon, MARKETS, PRODUCT, formatUsd, priceToNumber, statusOf, scorePct, stroopsToXlm, market } from "@agon/sdk";

const MODEL = "claude-haiku-5-5";
const agon = new Agon();

/** Money is counted in nano-dollars: $1 is 1,000,000,000, and a token costs a whole number of them. */
export const USD = 1_000_000_000;
/** What the coach may spend a day (UTC). 0 unless COACH_DAILY_USD is an amount above 0. */
export function dailyLimit(): number {
  const usd = Number(process.env.COACH_DAILY_USD || 0);
  return Number.isFinite(usd) && usd > 0 ? Math.floor(usd * USD) : 0;
}
/** Why the coach is off, or null when it is on. */
export function coachOff(): string | null {
  if (!process.env.ANTHROPIC_API_KEY) return "Setup required: ANTHROPIC_API_KEY is not set on the server.";
  if (!dailyLimit()) return "Setup required: COACH_DAILY_USD, what the coach may spend a day, is not set on the server.";
  return null;
}

/** Where the day's spending is kept. */
export interface Purse {
  /** Sets the most a call can cost aside. False when today's limit doesn't leave that much: then it isn't made. */
  hold(most: number): boolean;
  /** Puts what the call really cost in the place of what was set aside. */
  settle(most: number, cost: number): void;
}

const MAX_OUT = 2048;
/**
 * Claude Haiku 5.5 on the Claude API, in nano-dollars a token, read on Dec 22, 2026 from
 * platform.claude.com/docs/en/about-claude/pricing. A prompt over 100,000 tokens costs five times as much, and a
 * workspace that runs only in the US pays 1.1 times.
 */
const PRICE = { input: 100, output: 500, cacheRead: 10, cacheWrite5m: 125, cacheWrite1h: 200, longFrom: 100_000, long: 5, usTenths: 11 };
export function costOf(u: Pick<Anthropic.Usage, "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens" | "cache_creation" | "inference_geo">): number {
  const read = u.cache_read_input_tokens ?? 0;
  const wrote = u.cache_creation_input_tokens ?? 0;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const base = u.input_tokens * PRICE.input + read * PRICE.cacheRead + (wrote - hour) * PRICE.cacheWrite5m + hour * PRICE.cacheWrite1h + u.output_tokens * PRICE.output;
  return Math.ceil(base * (u.input_tokens + read + wrote > PRICE.longFrom ? PRICE.long : 1) * (u.inference_geo === "us" ? PRICE.usTenths : 10) / 10);
}
/** The most a request can cost. A token is at least one byte; 2,000 more cover what the API adds for tools. */
function mostOf(request: object, turn: number): number {
  const input = Buffer.byteLength(JSON.stringify(request)) + 2_000 + turn * MAX_OUT;
  return costOf({ input_tokens: input, output_tokens: MAX_OUT, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation: null, inference_geo: "us" });
}
/** Answers that say the request was turned away. After anything else it may have run, so it counts at its most. */
const TURNED_AWAY = [400, 401, 402, 403, 404, 413, 429];

const tools: Anthropic.Tool[] = [
  {
    name: "price_history",
    description: "Recent Reflector testnet prices (5-minute boundaries, newest first) for one symbol, e.g. BTC, XLM, XAU, EUR.",
    input_schema: {
      type: "object",
      properties: { symbol: { type: "string" }, points: { type: "integer", minimum: 2, maximum: 20 } },
      required: ["symbol"],
      additionalProperties: false,
    },
  },
  {
    name: "get_clash",
    description: "Reads one fight from the Clash contract on testnet: corners and their players, stake, start, rounds, status and (after settlement) the start and end prices the contract stored and the scores.",
    input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "get_room_round",
    description: "Reads a trading-room round: Up and Down pools, bettors and outcome. Leave lock_ts out for the round that is open now; otherwise pass a unix-seconds boundary the round locks at.",
    input_schema: {
      type: "object",
      properties: { room: { type: "integer" }, lock_ts: { type: "integer", description: "unix seconds, a multiple of the room period" } },
      required: ["room"],
      additionalProperties: false,
    },
  },
];

async function run(name: string, input: Record<string, unknown>): Promise<string> {
  if (name === "price_history") {
    const sym = String(input.symbol).toUpperCase();
    if (!MARKETS.some((m) => m.symbol === sym)) return `Unknown symbol ${sym}. Known: ${MARKETS.map((m) => m.symbol).join(", ")}`;
    const m = market(sym);
    const h = await agon.oracle.history({ feed: m.feed, symbol: sym }, Math.min(20, Math.max(2, Number(input.points) || 12)));
    return JSON.stringify(h.map((p) => ({ ts: Number(p.timestamp), iso: new Date(Number(p.timestamp) * 1000).toISOString(), usd: priceToNumber(p.price) })));
  }
  if (name === "get_clash") {
    const c = await agon.clash.get(BigInt(Number(input.id)));
    return JSON.stringify({
      id: Number(c.id),
      a: `${c.a.market.symbol} ${c.a.up ? "up" : "down"}`,
      a_player: c.creator,
      b: `${c.b.market.symbol} ${c.b.up ? "up" : "down"}`,
      b_player: c.joiner ?? null,
      stake_xlm: stroopsToXlm(c.stake),
      start: new Date(Number(c.start_ts) * 1000).toISOString(),
      minutes: c.rounds * 5,
      status: statusOf(c.status),
      a_prices_usd: c.a_start > 0n ? { start: priceToNumber(c.a_start), end: priceToNumber(c.a_end) } : null,
      b_prices_usd: c.b_start > 0n ? { start: priceToNumber(c.b_start), end: priceToNumber(c.b_end) } : null,
      a_score: c.a_score ? scorePct(c.a_score) : null,
      b_score: c.b_score ? scorePct(c.b_score) : null,
      scores_note: "A corner's score is its asset's % move signed by its call: an up call scores the move, a down call scores minus the move. Higher score wins.",
      winner: c.winner ?? null,
    });
  }
  if (name === "get_room_round") {
    const room = await agon.rooms.room(Number(input.room));
    const period = Number(room.period);
    const now = Math.floor(Date.now() / 1000);
    let lock = Number(input.lock_ts ?? 0);
    if (!lock || lock % period !== 0 || lock < now - 30 * 86400) lock = Math.ceil((now + 1) / period) * period;
    const r = await agon.rooms.round(Number(input.room), lock);
    return JSON.stringify({
      room: room.name,
      market: room.market.symbol,
      lock_ts: lock,
      lock_iso: new Date(lock * 1000).toISOString(),
      up_pool_xlm: stroopsToXlm(r.up_pool),
      down_pool_xlm: stroopsToXlm(r.down_pool),
      bettors: r.bettors.length,
      status: statusOf(r.status),
      start: r.start_price ? formatUsd(r.start_price, 1) : null,
      end: r.end_price ? formatUsd(r.end_price, 1) : null,
    });
  }
  return `unknown tool ${name}`;
}

export interface CoachStep {
  tool: string;
  input: unknown;
  output: string;
}

export interface CoachAnswer {
  ok: boolean;
  model?: string;
  answer?: string;
  steps?: CoachStep[];
  error?: string;
}

export async function coach(question: string, context: Record<string, unknown>, purse: Purse): Promise<CoachAnswer> {
  const off = coachOff();
  if (off) return { ok: false, error: off };
  if (!question) return { ok: false, error: "Ask a question." };
  const client = new Anthropic({ maxRetries: 0, timeout: 60_000 }); // a retry would be a call nobody counted
  const steps: CoachStep[] = [];
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: `Context from the app: ${JSON.stringify(context)}\n\nQuestion: ${question}` },
  ];
  const system =
    `You are the ${PRODUCT} coach on Stellar testnet. ${PRODUCT} fights are settled by Reflector oracle prices at 5-minute boundaries. ` +
    "Use the tools for any number you quote. Explain odds, pools and recent price moves plainly in 2-5 short sentences. " +
    "You can't place bets or move funds, and you never tell the player which side to take; you explain what the data shows. " +
    "Past moves don't predict the next 5 minutes, so say so when it matters.";
  try {
    for (let turn = 0; turn < 6; turn++) {
      const request = { model: MODEL, max_tokens: MAX_OUT, system, tools, messages };
      const most = mostOf(request, turn);
      if (!purse.hold(most)) return { ok: false, error: "The coach has used up what it may spend today. It answers again after midnight UTC.", steps };
      let cost = most;
      let res: Anthropic.Message;
      try {
        res = await client.messages.create(request);
        cost = costOf(res.usage);
      } catch (e) {
        if (e instanceof Anthropic.APIError && TURNED_AWAY.includes(e.status ?? 0)) cost = 0;
        throw e;
      } finally {
        purse.settle(most, cost);
      }
      if (res.stop_reason === "refusal") return { ok: false, error: "The coach declined this question.", steps };
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || uses.length === 0) {
        const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
        if (!text) return { ok: false, model: MODEL, error: "The coach had no answer. Ask again in other words.", steps };
        return { ok: true, model: MODEL, answer: text, steps };
      }
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const u of uses) {
        let output: string;
        let isError = false;
        try {
          output = await run(u.name, u.input as Record<string, unknown>);
        } catch (e) {
          output = `error: ${(e as Error).message}`;
          isError = true;
        }
        steps.push({ tool: u.name, input: u.input, output: output.length > 1200 ? output.slice(0, 1200) + "…" : output });
        results.push({ type: "tool_result", tool_use_id: u.id, content: output, is_error: isError });
      }
      messages.push({ role: "user", content: results });
    }
    return { ok: false, error: "The coach used too many steps.", steps };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: "The coach's API key was rejected.", steps };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, error: "The coach is rate limited; try again shortly.", steps };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, error: "The coach can't be reached right now.", steps };
    if (e instanceof Anthropic.APIError) return { ok: false, error: `Coach API error ${e.status}`, steps };
    return { ok: false, error: (e as Error).message, steps };
  }
}
