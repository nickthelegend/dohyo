/**
 * `@coach` in a squad channel: the app's coach (Claude Haiku with read-only tools) answers under the question, and
 * every lookup it made is kept with the answer. Each question costs money, so three daily limits are counted in the
 * same transaction that keeps the question: no key, no limit left or a crash means no call.
 */
import { cleanText } from "@agon/sdk";
import { coach, coachAvailable, type CoachStep } from "../coach.ts";
import { parseChannel, row, scopeOf, type MessageRow } from "./chat.ts";
import type { Context } from "./context.ts";

/** Questions a day (UTC), counted when asked, whether or not an answer comes. */
export const COACH_LIMITS = { person: 10, squad: 30, all: 200 } as const;
const MOST_SAID = 2_000;

export interface Question {
  id: number;
  text: string;
  context: Record<string, unknown>;
}
type Answer = { ok: boolean; answer?: string; model?: string; steps?: CoachStep[]; error?: string };

const asksCoach = /^@coach(?![\p{L}\p{N}_-])[\s,:]*/iu;

/** Uses up one question. Says why not if a limit is reached. */
export function take(x: Context, who: string, squad: string, now = Date.now()): string | null {
  const day = new Date(now).toISOString().slice(0, 10);
  x.db.run("DELETE FROM coach_use WHERE day < ?", day);
  const used = (key: string) => x.db.get<{ n: number }>("SELECT n FROM coach_use WHERE day = ? AND who = ?", day, key)?.n ?? 0;
  const counted = [[who, COACH_LIMITS.person, "You've asked"], [`squad:${squad}`, COACH_LIMITS.squad, "This squad has asked"], ["all", COACH_LIMITS.all, "All players together have asked"]] as const;
  for (const [key, most, whose] of counted) if (used(key) >= most) return `${whose} the coach ${most} questions today. It answers again after midnight UTC.`;
  for (const [key] of counted) x.db.run("INSERT INTO coach_use (day, who, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1", day, key);
  return null;
}

/**
 * Reads a message that was just kept, inside its transaction. Returns the question to put to Claude once that is done,
 * or answers at once when there is nothing to ask with.
 */
export function heard(x: Context, m: MessageRow, viewer: string): Question | null {
  const c = parseChannel(m.channel);
  if (c.kind !== "squad" || !asksCoach.test(m.text)) return null;
  const say = (error: string) => (reply(x, m.id, { ok: false, error }), null);
  const text = m.text.replace(asksCoach, "").trim();
  if (!text) return say("Write your question after @coach.");
  if (!coachAvailable()) return say("Setup required: ANTHROPIC_API_KEY is not set on the server.");
  const no = take(x, viewer, c.squad);
  if (no) return say(no);
  // Only what the contracts say: ids to look up, never what somebody claims about them.
  const s = x.facts.squads.get(c.squad)!;
  const card = m.card ?? (m.reply_to ? row(x, m.reply_to)?.card : null);
  const live = x.facts.live().filter((f) => [f.creator, f.joiner].some((a) => a === viewer || a === s.vault));
  return { id: m.id, text, context: { now: new Date().toISOString(), squad: { id: s.id, name: s.name, vault: s.vault }, asking: viewer, live_clashes: live.map((f) => Number(f.id)), about: card ? JSON.parse(card) : null } };
}

/** Puts an answer under its question, unless that is gone. */
export function reply(x: Context, question: number, a: Answer) {
  const q = row(x, question);
  if (!q || q.deleted) return;
  const text = a.ok ? cleanText(a.answer ?? "", MOST_SAID) : "";
  const ok = a.ok && !!text;
  const kept = { ok, model: a.model, steps: a.steps ?? [], ...(ok ? {} : { error: a.error ?? "The coach had no answer. Ask again in other words." }) };
  const id = x.db.insert("INSERT INTO messages (channel, by, at, text, reply_to, coach) VALUES (?, 'coach', ?, ?, ?, ?)", q.channel, Date.now(), text, question, JSON.stringify(kept));
  x.bus.publish(scopeOf(q.channel), { type: "message", id });
}

/** Asks Claude. Meanwhile the channel sees the coach typing. */
export async function answer(x: Context, q: Question): Promise<Answer> {
  const channel = row(x, q.id)!.channel;
  const typing = () => x.bus.flash(scopeOf(channel), { type: "typing", channel, who: "", name: "Coach" });
  typing();
  const beat = setInterval(typing, 3_000);
  try {
    return await coach(q.text, q.context);
  } finally {
    clearInterval(beat);
  }
}

/** Questions the last run took and never answered, because the server stopped in between. */
export function leftOpen(x: Context, now = Date.now()) {
  const open = x.db.all<MessageRow>(
    "SELECT * FROM messages m WHERE by = 'player' AND deleted IS NULL AND channel LIKE 'squad:%' AND text LIKE '@coach%' AND at > ? AND NOT EXISTS (SELECT 1 FROM messages r WHERE r.reply_to = m.id AND r.by = 'coach')",
    now - 3_600_000,
  );
  for (const m of open) if (asksCoach.test(m.text)) reply(x, m.id, { ok: false, error: "The server restarted before the coach could answer. Ask again." });
}
