/** How a list of messages is laid out: day lines, the "New" line, and messages that belong to the one above. */
import type { Shown } from "../lib/social";

export type Row = { kind: "day"; key: string; label: string } | { kind: "new"; key: string } | { kind: "message"; key: string; m: Shown; head: boolean; last: boolean };

/** Messages this close together from one person read as one. */
const TOGETHER = 5 * 60_000;
const dayOf = (at: number) => new Date(at).toDateString();
export function dayLabel(at: number, now = Date.now()): string {
  if (dayOf(at) === dayOf(now)) return "Today";
  if (dayOf(at) === dayOf(now - 86_400_000)) return "Yesterday";
  return new Date(at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}
export const timeOf = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const together = (a: Shown | undefined, b: Shown) => !!a && a.by === b.by && a.author === b.author && b.at - a.at < TOGETHER && dayOf(a.at) === dayOf(b.at) && !b.reply && b.by === "player" && !a.deleted === !b.deleted;

export function rows(messages: Shown[], mark: number, me?: string): Row[] {
  const out: Row[] = [];
  let line = false;
  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    const next = messages[i + 1];
    if (!prev || dayOf(prev.at) !== dayOf(m.at)) out.push({ kind: "day", key: `d${m.id}`, label: dayLabel(m.at) });
    const fresh = !line && mark > 0 && m.id > mark && m.author !== me;
    if (fresh) {
      line = true;
      out.push({ kind: "new", key: "new" });
    }
    out.push({ kind: "message", key: String(m.id), m, head: fresh || !together(prev, m), last: !next || !together(m, next) });
  });
  return out;
}

/** On a link that opens a talk: whoever clicks it on a desk can write at once, without a second click into the field. */
export const WRITE = { write: true };
