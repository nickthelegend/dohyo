/** The party game in real time, with Coinbase's prices as they are now. The squad is the recorded one: no chain here. */
import { expect, it } from "vitest";
import { PARTY, PARTY_COINS, squadChannel, type Party } from "@dohyo/sdk";
import { coinbase, units } from "../../src/social/coinbase.ts";
import { bandOf } from "../../src/social/party.ts";
import { ADA, BO, SQUAD, World } from "../social/harness.ts";

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, Math.max(0, ms)));

it("Coinbase has a last trade and fifteen minutes for every coin of the game", async () => {
  const prices = coinbase();
  const at = Date.now() - 30_000;
  // One slow answer is no news about a coin. The server asks again then too, and so does this, once and out loud.
  const twice = <T>(s: string, ask: () => Promise<T>) =>
    ask().catch((e) => (console.log(`${s}: ${(e as Error).message}. Asking once more.`), ask()));
  for (const s of PARTY_COINS) {
    const [price, minutes] = [await twice(s, () => prices.at(s, at)), await twice(s, () => prices.minutes(s, at))];
    expect(price, s).not.toBeNull();
    expect(minutes, s).toHaveLength(15);
    console.log(`${s} ${price} ± ${Number(bandOf(units(price!), minutes)) / 1e10}`);
    await wait(400);
  }
}, 60_000);

it("two people play all five rounds", async () => {
  const w = await new World().start();
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  const live = w.listen(bo.client);
  w.listen(ada.client);
  await live.until("hello");
  const { id } = await ada.client.act("party.open", { channel: squadChannel(SQUAD) });
  await bo.client.partyDo(id, { join: true });
  await bo.client.partyDo(id, { ready: true });
  const seen = async (ok: (p: Party) => boolean) => (await live.until("party", (e) => ok(e.party), 60_000)).party;
  for (let n = 1; n <= PARTY.rounds; n++) {
    const r = (await seen((p) => p.rounds.length === n)).rounds[n - 1];
    await ada.client.partyDo(id, { price: r.from });
    await bo.client.partyDo(id, { price: r.from });
    const done = (await seen((p) => p.rounds.length === n && ["done", "void"].includes(p.rounds[n - 1].state))).rounds[n - 1];
    expect(done.state, done.why).toBe("done");
    expect(done.lines.map((l) => l.points)).toEqual([3, 3]); // the same line, so the same points
    // Asked again a while later, Coinbase names the same trade.
    expect(await coinbase().at(r.symbol, r.endsAt)).toBe(done.price);
    console.log(`round ${n}: ${r.symbol} from ${r.from} to ${done.price}, chart ± ${r.band}`);
  }
  expect(await seen((p) => p.state === "over")).toMatchObject({ players: [{ points: 15 }, { points: 15 }] });
  await w.stop();
}, 300_000);
