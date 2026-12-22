/**
 * Optional coach: Claude Haiku answers questions about a fight or a room
 * using read-only tools over live Reflector and contract data. Every tool
 * call and its result is returned so the app can show it. The coach has no
 * key and no wallet: it can't bet, join or sign anything.
 */
import Anthropic from "@anthropic-ai/sdk";
import { Agon, MARKETS, PRODUCT, formatUsd, priceToNumber, statusOf, scorePct, stroopsToXlm, market } from "@agon/sdk";

const MODEL = "claude-haiku-5-5";
const agon = new Agon();

export function coachAvailable(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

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
    description: "Reads one Clash from the testnet contract: corners and their players, stake, start, rounds, status and (after settlement) the start and end prices the contract stored and the scores.",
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
    const h = await agon.oracle.history({ feed: m.feed, symbol: sym }, Number(input.points ?? 12));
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

export async function coach(question: string, context: Record<string, unknown>) {
  if (!coachAvailable()) return { ok: false, error: "Setup required: ANTHROPIC_API_KEY is not set on the server." };
  if (!question) return { ok: false, error: "Ask a question." };
  const client = new Anthropic();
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
      const res = await client.messages.create({ model: MODEL, max_tokens: 2048, system, tools, messages });
      if (res.stop_reason === "refusal") return { ok: false, error: "The coach declined this question.", steps };
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || uses.length === 0) {
        const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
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
    if (e instanceof Anthropic.APIError) return { ok: false, error: `Coach API error ${e.status}`, steps };
    return { ok: false, error: (e as Error).message, steps };
  }
}
