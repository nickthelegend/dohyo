/** One box for players, squads, coins and fights that are on now. */
import { StrKey } from "@stellar/stellar-sdk";
import { FIGHT_MARKETS, type SearchResult } from "@dohyo/sdk";
import { clashCard } from "./cards.ts";
import { blocks, nameOf, person, type Context } from "./context.ts";
import { nameKey } from "./db.ts";
import { refuse } from "./errors.ts";
import { listing } from "./squads.ts";

const MOST = 10;

export function search(x: Context, raw: string | null, viewer: string | null): SearchResult {
  const typed = (raw ?? "").trim();
  if (typed.length > 80) refuse("BAD_INPUT", "That is too long to search for.");
  const q = nameKey(typed.replace(/^[@#]/, ""));
  if (!q) return { players: [], squads: [], coins: [], fights: [] };

  // Whoever has a name here, on a squad's list, or as a house bot. An address finds itself, or by its first letters.
  const found = new Set<string>();
  const upper = q.toUpperCase();
  if (StrKey.isValidContract(upper) || StrKey.isValidEd25519PublicKey(upper)) found.add(upper);
  for (const [a, n] of x.house()) if (nameKey(n).includes(q)) found.add(a);
  for (const r of x.db.all<{ address: string }>("SELECT address FROM people WHERE name_key != '' AND instr(name_key, ?) > 0 ORDER BY instr(name_key, ?), length(name_key) LIMIT 50", q, q)) found.add(r.address);
  for (const s of x.facts.squads.values()) for (const m of s.members) if (m.address !== s.secondKey && (nameKey(nameOf(x, m.address)).includes(q) || (q.length >= 4 && m.address.startsWith(upper)))) found.add(m.address);
  const rank = (a: string) => nameKey(nameOf(x, a)).indexOf(q);
  const players = [...found]
    .filter((a) => !viewer || !blocks(x, a, viewer))
    .sort((a, b) => rank(a) - rank(b) || nameOf(x, a).length - nameOf(x, b).length)
    .slice(0, MOST);

  const coins = FIGHT_MARKETS.filter((m) => m.symbol.toLowerCase().startsWith(q) || m.name.toLowerCase().includes(q)).slice(0, MOST);
  const symbols = new Set(coins.map((m) => m.symbol));
  const number = /^\d{1,12}$/.test(q) ? x.facts.clashes.get(q) : undefined;
  const on = [...x.facts.running.values()]
    .filter((c) => c !== number && (symbols.has(c.a.symbol) || (!c.bOpen && symbols.has(c.b.symbol)) || [c.creator, c.joiner].some((a) => a && nameKey(nameOf(x, a)).includes(q))))
    .sort((a, b) => a.startTs - b.startTs);
  return {
    players: players.map((a) => person(x, a, viewer)),
    squads: [...x.facts.squads.values()].filter((s) => nameKey(s.name).includes(q)).map((s) => listing(x, s.id, viewer)).sort((a, b) => b.level - a.level).slice(0, MOST),
    coins: coins.map((m) => ({ symbol: m.symbol, feed: m.feed })),
    fights: [...(number ? [number] : []), ...on].slice(0, MOST).map((c) => clashCard(x, c)),
  };
}
