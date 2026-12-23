/**
 * Pays last week's top three and closes the season, for when no server is running to do it. Anyone may make these calls;
 * the Season contract works out who gets what. Fights of that week that nobody settled or scored yet are settled and
 * scored first, because afterwards they can't be. It pays from a throwaway friendbot account, so it needs no keys, and
 * gets that account more test XLM if storage is dear that day.
 *
 *   pnpm close:season            do it
 *   pnpm close:season --look     say what it would do, and send nothing
 *   pnpm close:season --look --running   the same for the week that is still running
 *   ... --set two                the Season contract of that set, instead of the one that keeps the week
 */
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, DEPLOYED, SEASON, TESTNET, fightSet, resultOf, seasonSet, sendWithKeypair, statusOf, stroopsToXlm, type SeasonStanding } from "../packages/sdk/dist/index.js";
import { SCRIPTED, scriptedKind } from "../apps/web/src/lib/demo.ts";
import { noteScriptAccount } from "./lib.ts";

const look = process.argv.includes("--look");
const named = process.argv.includes("--set") ? process.argv[process.argv.indexOf("--set") + 1] : undefined;
if (named && !DEPLOYED.sets[named]) throw new Error(`There is no set "${named}". There is ${Object.keys(DEPLOYED.sets).join(" and ")}.`);

const all = new Agon();
const last = (await all.season.season()) - 1n;
const week = look && process.argv.includes("--running") ? last + 1n : last;
const set = named ? DEPLOYED.sets[named] : seasonSet(week);
const read = new Agon(undefined, set).season;
/** Our own scripts' accounts are marked here as they are in the app. */
const who = (a: string) => ((k) => a + (k ? ` (${SCRIPTED[k].tag})` : ""))(scriptedKind(a));
const at = (ts: bigint) => new Date(Number(ts) * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** Fights of the week that aren't on its table yet, and those that aren't even settled. */
async function missing() {
  const inWeek = (end: number) => BigInt(Math.floor(end / SEASON)) === week;
  // The bots alone can fight 2,016 times a week.
  const [clashes, royales] = [await all.clash.all(3_000), await all.royale.list(0n, 25)];
  const mine = clashes.filter((c) => c.joiner && fightSet("clash", c.id).firstClash <= set.firstClash && inWeek(Number(c.start_ts) + 300 * c.rounds));
  const rounds = royales.filter((r) => fightSet("royale", r.id).firstRoyale <= set.firstRoyale && inWeek(Number(r.start_ts) + 300 * r.round));
  const people = [...new Set(mine.flatMap((c) => [c.creator, c.joiner!]))];
  const bots = new Set<string>();
  for (let i = 0; i < people.length; i += 25) (await read.houseNames(people.slice(i, i + 25))).forEach((name, k) => name && bots.add(people[i + k]));
  const over = mine.filter((c) => ["Settled", "Refunded"].includes(statusOf(c.status)) && !(bots.has(c.creator) && bots.has(c.joiner!)));
  const done = async (royale: boolean, ids: bigint[]) => (await Promise.all(Array.from({ length: Math.ceil(ids.length / 25) }, (_, i) => read.recorded(royale, ids.slice(25 * i, 25 * i + 25))))).flat();
  const ended = rounds.filter((r) => statusOf(r.status) === "Finished");
  const [c, r] = [await done(false, over.map((x) => x.id)), await done(true, ended.map((x) => x.id))];
  return {
    unsettled: mine.filter((x) => statusOf(x.status) === "Matched").map((x) => x.id),
    running: rounds.filter((x) => statusOf(x.status) === "Live").map((x) => x.id),
    clashes: over.filter((_, i) => !c[i]).map((x) => x.id),
    royales: ended.filter((_, i) => !r[i]).map((x) => x.id),
  };
}
const list = (ids: bigint[]) => ids.map((id) => `#${id}`).join(", ") || "none";
const pays = (pot: bigint, board: SeasonStanding[]) =>
  [50n, 30n, 20n].flatMap((pct, i) => (board[i] ? [`${who(board[i].player)} ${stroopsToXlm((pot * pct) / 100n)} XLM for ${board[i].points} points`] : [])).join("\n  ") || "nobody: the pot rolls over";

const s = await read.summary(week);
const now = BigInt(Math.floor(Date.now() / 1000));
if (s.closed_at) {
  console.log(`Season ${week} was closed on ${at(s.closed_at)}. Paid:\n  ${s.paid.map((p) => `${who(p.who)} ${stroopsToXlm(p.amount)} XLM`).join("\n  ") || "nobody"}`);
} else if (look) {
  const m = await missing();
  console.log(`Season ${week} on ${set.season}\nPot: ${stroopsToXlm(s.pot)} XLM. It can be closed from ${at(s.closes_at)}.\nIf it closed as it is now:\n  ${pays(s.pot, await read.board(week))}`);
  console.log(`Not settled yet: ${list(m.unsettled)}. Royales still running: ${list(m.running)}.\nNot scored yet: fights ${list(m.clashes)}; royales ${list(m.royales)}.\nNothing was sent.`);
} else if (now < s.closes_at) console.log(`Season ${week} can be closed from ${at(s.closes_at)}. Nothing was sent.`);
else if (!s.pot && !(await read.board(week)).length) console.log(`Season ${week} had no pot and nobody on the board. This one can be closed from ${at((await read.summary(week + 1n)).closes_at)}.`);
else {
  const kp = Keypair.random();
  const me = new Agon(kp.publicKey());
  const { season: api } = new Agon(kp.publicKey(), set);
  const fb = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
  if (!fb.ok) throw new Error(`friendbot ${fb.status}`);
  noteScriptAccount(kp.publicKey(), "pnpm close:season");
  /** One that somebody else did first, or that the contract refuses, doesn't hold up the rest. */
  const each = async (what: string, ids: bigint[], send: (id: bigint) => Promise<{ hash: string }>) => {
    for (const id of ids) await send(id).then((r) => console.log(`${what} #${id}: ${r.hash}`), (e: Error) => console.log(`${what} #${id} didn't go through: ${e.message.slice(0, 160)}`));
  };
  await each("Settled fight", (await missing()).unsettled, async (id) => sendWithKeypair(me.clash.h, await me.clash.settle(id), kp));
  const m = await missing();
  await each("Scored fight", m.clashes, async (id) => sendWithKeypair(api.h, await api.recordClash(id), kp));
  await each("Scored royale", m.royales, async (id) => sendWithKeypair(api.h, await api.recordRoyale(id), kp));
  const still = await missing();
  if (still.unsettled.length || still.running.length) throw new Error(`Fights of that week are still open: ${list(still.unsettled)}; royales ${list(still.running)}. The season wasn't closed. Start the server for a few minutes, its keeper ends them, and it closes the season too.`);

  console.log(`To be paid from ${stroopsToXlm(s.pot)} XLM:\n  ${pays(s.pot, await read.board(week))}`);
  const tx = await api.close(week);
  const { paid } = resultOf<{ paid: { who: string; amount: bigint }[] }>(tx);
  const { hash } = await sendWithKeypair(api.h, tx, kp);
  console.log(`Closed season ${week}. Paid:\n  ${paid.map((p) => `${who(p.who)} ${stroopsToXlm(p.amount)} XLM`).join("\n  ") || "nobody, the pot rolls over"}\n    ${hash}`);
}
