/**
 * The squad's bot, and the notifications that come from the chain. It says only what the contracts say, each thing
 * once, with the transaction where there is one. It never posts for the house's own fights.
 */
import type { CardRef } from "@dohyo/sdk";
import { exactXlm, gameAt, squadChannel } from "@dohyo/sdk";
import { keep } from "./cards.ts";
import { scopeOf } from "./chat.ts";
import { nameOf, type Context } from "./context.ts";
import type { Change, ClashFact, SquadFact } from "./facts.ts";
import { xlm } from "./facts.ts";
import { notify } from "./notices.ts";
import { describeVote } from "./votes.ts";

const nobody = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const name = (x: Context, a: string | null) => (a ? nameOf(x, a) || nobody(a) : "Nobody");

function say(x: Context, channel: string, fact: string, text: string, card?: CardRef, hash?: string) {
  if (!x.db.get("SELECT 1 FROM channels WHERE id = ?", channel)) return;
  const id = x.db.insert("INSERT INTO messages (channel, by, at, text, card, hash, fact) VALUES (?, 'bot', ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING", channel, Date.now(), text, card ? keep(card) : null, hash ?? null, `${channel}|${fact}`);
  if (x.db.get("SELECT 1 FROM messages WHERE id = ? AND fact = ?", id, `${channel}|${fact}`)) x.bus.publish(scopeOf(channel), { type: "message", id });
}

/** Reads one change. What was there before this server first looked is history, not news. */
export function tell(x: Context, c: Change) {
  if (c.kind === "squad") squad(x, c.before, c.now, c.hash);
  else if (c.kind === "clash" && (c.before || c.hash)) clash(x, c.before, c.now, c.hash);
  else if (c.kind === "moved") moved(x, c);
}

function moved(x: Context, c: Extract<Change, { kind: "moved" }>) {
  const lines = c.moves.map((m) => {
    const amount = `${exactXlm(m.amount)} XLM`;
    if (c.clash && gameAt(m.other)?.game === "clash") return m.out ? `The vault paid ${amount} into fight #${c.clash}.` : `Fight #${c.clash} paid the vault ${amount}.`;
    return m.out ? `The vault paid ${name(x, m.other)} ${amount}.` : `${name(x, m.other)} paid the vault ${amount}.`;
  });
  say(x, squadChannel(c.squad), `moved:${c.hash}`, lines.join(" "), undefined, c.hash);
}

function squad(x: Context, before: SquadFact | null, now: SquadFact, hash?: string) {
  if (!before) return;
  const general = squadChannel(now.id);
  for (const m of now.members) {
    if (before.members.some((b) => b.address === m.address)) continue;
    const text = m.address === now.secondKey ? "The founder added a second key." : `${name(x, m.address)} took a seat. ${now.members.length} of 3 keys are held.`;
    say(x, general, `seat:${m.address}:${hash ?? now.members.length}`, text, undefined, hash);
  }
  if (!before.vault && now.vault) say(x, general, "vault", "The vault is open. Any two of its three keys move it.", undefined, hash);
}

function clash(x: Context, before: ClashFact | null, now: ClashFact, hash?: string) {
  const card: CardRef = { kind: "clash", id: now.id };
  const war = x.facts.warOf(now);
  const isNew = !before;
  const ended = before?.status !== now.status && (now.status === "Settled" || now.status === "Refunded") && !!now.joiner;
  const people = [now.creator, now.joiner].filter((a): a is string => !!a);

  if (isNew && now.status === "Open") {
    if (war) for (const s of [war.a, war.b]) say(x, squadChannel(s.id, "wars"), `clash:${now.id}:open`, `${war.a.name} challenges ${war.b.name}.`, card, hash);
    if (now.invited) {
      const rival = x.facts.squadOfVault(now.invited);
      for (const to of rival ? rival.members.map((m) => m.address) : [now.invited]) notify(x, to, "challenge", { who: now.creator, clash: now.id, squad: rival?.id, text: `${xlm(now.stake)} XLM each` }, `challenge:${now.id}`);
    }
  }
  if (!ended) return;

  const result = now.status === "Refunded" || !now.winner ? "A draw. Both stakes went back." : `${name(x, now.winner)} beat ${name(x, now.winner === now.creator ? now.joiner : now.creator)}.`;
  // A vault's fight goes to its squad: #wars against another squad, #general against anybody else.
  for (const a of people) {
    const s = x.facts.squadOfVault(a);
    if (s) say(x, squadChannel(s.id, war ? "wars" : "general"), `clash:${now.id}:end`, result, card, hash);
  }
  // A keyholder's own fight goes to #calls. House bots sit in many squads, and theirs aren't news.
  for (const a of people) if (!x.house().has(a)) for (const id of x.facts.keysOf(a)) say(x, squadChannel(id, "calls"), `clash:${now.id}:end`, result, card, hash);

  for (const a of people) {
    const s = x.facts.squadOfVault(a);
    const [me, rival] = [name(x, a), name(x, a === now.creator ? now.joiner : now.creator)];
    const draw = now.status === "Refunded" || !now.winner;
    // One whole sentence: the app shows it as it is, and ten fights in a row should read differently.
    const how = draw ? (s ? `${me} and ${rival} drew.` : `A draw with ${rival}.`) : now.winner === a ? `${s ? me : "You"} beat ${rival}.` : `${rival} beat ${s ? me : "you"}.`;
    for (const to of s ? s.members.map((m) => m.address) : [a]) notify(x, to, "fight_ended", { clash: now.id, squad: s?.id, text: how }, `ended:${now.id}:${a}`);
  }
}

/**
 * Watches the squads' signing inbox. Returns what changed since the last look, so that cards can follow. A new vote
 * tells the keyholders whose signature is missing.
 */
export class VoteWatch {
  private seen: Map<string, string> | null = null;
  look(x: Context): CardRef[] {
    const now = new Map(x.votes().slice(-200).map((v) => [v.id, `${v.status} ${v.signers.length}`]));
    const before = this.seen;
    this.seen = now;
    if (!before) return []; // votes from before this start aren't new
    const moved: CardRef[] = [];
    for (const [id, state] of now) {
      if (before.get(id) === state) continue;
      const v = x.votes().find((p) => p.id === id)!;
      moved.push({ kind: "vote", squad: v.squad, id });
      const s = x.facts.squads.get(v.squad);
      if (s && !before.has(id) && v.status === "collecting") for (const m of s.members) if (m.address !== s.secondKey && !v.signers.includes(m.address)) notify(x, m.address, "vote", { who: v.createdBy, squad: v.squad, text: describeVote((a) => nameOf(x, a), v.auth) }, `vote:${id}`);
    }
    return moved;
  }
}
