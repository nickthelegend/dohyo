/**
 * `@coach` in a squad channel: the app's coach (Claude Haiku with read-only tools) answers under the question, and
 * every lookup it made is kept with the answer. Each question costs money. How many somebody may ask is counted
 * in the transaction that keeps the question, and what a call can cost is set aside here before it is made.
 */
import { cleanText, techniqueBy } from "@dohyo/sdk";
import { coach, coachOff, dailyLimit, type CoachAnswer, type Known, type Purse } from "../coach.ts";
import { parseChannel, row, scopeOf, type MessageRow } from "./chat.ts";
import { count, nameOf, only, type Context } from "./context.ts";
import { refuse } from "./errors.ts";

/** Questions somebody has an hour, and a day (UTC), counted when asked, whether or not an answer comes. */
export const COACH_LIMITS = { hour: 10, person: 40, squad: 80, all: 1_000, network: { hour: 30, day: 120 } } as const;
const MOST_SAID = 2_000;

export interface Question {
  id: number;
  text: string;
  context: Record<string, unknown>;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** An hour is counted beside the days, as "2026-12-23T04", and goes with its day. */
const hourOf = (at: number) => new Date(at).toISOString().slice(0, 13);
const usedOn = (x: Context, day: string, key: string) => x.db.get<{ n: number }>("SELECT n FROM coach_use WHERE day = ? AND who = ?", day, key)?.n ?? 0;

/** The day's spending, in nano-dollars, in the database: a restart, a crash or two questions at once change nothing. */
const SPENT = "spent";
export const spent = (x: Context, now = Date.now()) => usedOn(x, dayOf(now), SPENT);
export function purse(x: Context): Purse {
  let day = "";
  return {
    hold: (most) =>
      x.db.tx(() => {
        day = dayOf(Date.now());
        if (usedOn(x, day, SPENT) + most > dailyLimit()) return false;
        x.db.run("INSERT INTO coach_use (day, who, n) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET n = n + excluded.n", day, SPENT, most);
        return true;
      }),
    settle: (most, cost) => void x.db.run("UPDATE coach_use SET n = n + ? WHERE day = ? AND who = ?", cost - most, day, SPENT),
  };
}

const asksCoach = /^@coach(?![\p{L}\p{N}_-])[\s,:]*/iu;

/** Uses up one question. Says why not, and until when, if a limit is reached. `net` stands for the asker's network: a new account costs nothing. */
export function take(x: Context, who: string, squad: string | null, now = Date.now(), net: string | null = null): { why: string; until: number } | null {
  const day = dayOf(now);
  const [midnight, bell] = [DAY, HOUR].map((n) => now - (now % n) + n);
  x.db.run("DELETE FROM coach_use WHERE day < ?", day);
  const counted: { on: string; key: string; most: number; whose: string }[] = [
    { on: day, key: who, most: COACH_LIMITS.person, whose: "You've asked" },
    ...(squad ? [{ on: day, key: `squad:${squad}`, most: COACH_LIMITS.squad, whose: "This squad has asked" }] : []),
    { on: day, key: "all", most: COACH_LIMITS.all, whose: "All players together have asked" },
    { on: hourOf(now), key: who, most: COACH_LIMITS.hour, whose: "You've asked" },
    ...(net ? [{ on: day, key: net, most: COACH_LIMITS.network.day, whose: "Your network has asked" }, { on: hourOf(now), key: net, most: COACH_LIMITS.network.hour, whose: "Your network has asked" }] : []),
  ];
  for (const { on, key, most, whose } of counted)
    if (usedOn(x, on, key) >= most)
      return on === day
        ? { why: `${whose} the coach ${most} questions today. It answers again after midnight UTC.`, until: midnight }
        : { why: `${whose} the coach ${most} questions this hour. It answers you again at ${new Date(bell).toISOString().slice(11, 16)} UTC.`, until: bell };
  for (const { on, key } of counted) x.db.run("INSERT INTO coach_use (day, who, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", on, key);
  return null;
}

/**
 * Reads a message that was just kept, inside its transaction. Returns the question to put to Claude once that is done,
 * or answers at once when there is nothing to ask with.
 */
export function heard(x: Context, m: MessageRow, viewer: string, net: string | null): Question | null {
  const c = parseChannel(m.channel);
  if (c.kind !== "squad" || !asksCoach.test(m.text)) return null;
  const say = (error: string) => (reply(x, m.id, { ok: false, error }), null);
  const text = m.text.replace(asksCoach, "").trim();
  if (!text) return say("Write your question after @coach.");
  const off = coachOff();
  if (off) return say(off);
  const no = take(x, viewer, c.squad, Date.now(), net);
  if (no) return say(no.why);
  // Only what the contracts say: ids to look up, never what somebody claims about them.
  const s = x.facts.squads.get(c.squad)!;
  const card = m.card ?? (m.reply_to ? row(x, m.reply_to)?.card : null);
  const live = x.facts.live().filter((f) => [f.creator, f.joiner].some((a) => a === viewer || a === s.vault));
  return { id: m.id, text, context: { now: new Date().toISOString(), squad: { id: s.id, name: s.name, vault: s.vault }, asking: { name: nameOf(x, viewer) || null, address: viewer }, live_clashes: live.map((f) => Number(f.id)), about: card ? JSON.parse(card) : null } };
}

/** Puts an answer under its question, unless that is gone. */
export function reply(x: Context, question: number, a: CoachAnswer) {
  const q = row(x, question);
  if (!q || q.deleted) return;
  const text = a.ok ? cleanText(a.answer ?? "", MOST_SAID) : "";
  const ok = a.ok && !!text;
  const kept = { ok, model: a.model, steps: a.steps ?? [], ...(ok ? {} : { error: a.error ?? "The coach had no answer. Ask again in other words." }) };
  const id = x.db.insert("INSERT INTO messages (channel, by, at, text, reply_to, coach) VALUES (?, 'coach', ?, ?, ?, ?)", q.channel, Date.now(), text, question, JSON.stringify(kept));
  x.bus.publish(scopeOf(q.channel), { type: "message", id });
}

const known = (x: Context): Known => ({
  name: (a) => nameOf(x, a),
  won: (id) => {
    const t = x.bouts.technique(id);
    return t ? techniqueBy(t)?.en : undefined;
  },
});

/** Asks Claude. Meanwhile the channel sees the coach typing. */
export async function answer(x: Context, q: Question): Promise<CoachAnswer> {
  const channel = row(x, q.id)!.channel;
  const typing = () => x.bus.flash(scopeOf(channel), { type: "typing", channel, who: "", name: "Coach" });
  typing();
  const beat = setInterval(typing, 3_000);
  try {
    return await coach(q.text, q.context, purse(x), known(x));
  } finally {
    clearInterval(beat);
  }
}

/** A question from a fight's or a room's own page. Same limits, same purse, and only for somebody signed in. */
export async function askDirect(x: Context, who: string, b: Record<string, unknown>, net: string | null): Promise<CoachAnswer> {
  only(b, ["question", "context"]);
  const question = typeof b.question === "string" ? cleanText(b.question, 600) : "";
  if (!question) refuse("BAD_INPUT", "Ask a question.");
  // Which fight or room the page shows. What is in it, the coach looks up itself.
  const from = b.context ?? {};
  if (typeof from !== "object" || Array.isArray(from)) refuse("BAD_INPUT", "The question's context isn't readable.");
  const page = from as Record<string, unknown>;
  only(page, ["clash", "room", "market"]); // the coin is on the room itself, so it is read there
  const context: Record<string, unknown> = { now: new Date().toISOString(), asking: { name: nameOf(x, who) || null, address: who } };
  if (page.clash !== undefined) context.clash = count(page.clash, "The fight");
  if (page.room !== undefined) context.room = count(page.room, "The room");
  const off = coachOff();
  if (off) refuse("SETUP_REQUIRED", off);
  const no = x.db.tx(() => take(x, who, null, Date.now(), net));
  if (no) refuse("SLOW_DOWN", no.why, { retryAfter: Math.ceil((no.until - Date.now()) / 1000) });
  return coach(question, context, purse(x), known(x));
}

/** Questions the last run took and never answered, because the server stopped in between. */
export function leftOpen(x: Context, now = Date.now()) {
  const open = x.db.all<MessageRow>(
    "SELECT * FROM messages m WHERE by = 'player' AND deleted IS NULL AND channel LIKE 'squad:%' AND text LIKE '@coach%' AND at > ? AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.reply_to = m.id AND r.by = 'coach')",
    now - 3_600_000,
  );
  for (const m of open) if (asksCoach.test(m.text)) reply(x, m.id, { ok: false, error: "The server restarted before the coach could answer. Ask again." });
}
