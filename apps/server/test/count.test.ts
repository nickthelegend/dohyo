import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { Fights, MOST } from "../src/count.ts";
import type { ClashFact } from "../src/social/facts.ts";

const key = () => Keypair.random().publicKey();
const [iwao, kashi, another, ann] = [key(), key(), key(), key()];
const VAULT = "CD4FVASGGRN4VBCEBA6PJC7YSMI5XLPJC7URYJPTHPFSFOCOETOG55MD";
const bots = new Map([[iwao, "Iwao"], [kashi, "Kashi"], [another, "A bot of another server"]]);
const fight = (id: number, creator: string, joiner: string | null) => ({ id: String(id), creator, joiner }) as ClashFact;
/** A register that notes who it was asked for. */
const register = () => {
  const asked: string[][] = [];
  return { asked, names: async (who: string[]) => (asked.push(who), who.map((a) => bots.get(a) ?? null)) };
};
const ids = (list: { id: string }[]) => list.map((c) => c.id);

describe("fights with somebody in them, and the bots' own", () => {
  const all = [fight(1, ann, iwao), fight(2, kashi, iwao), fight(3, VAULT, null), fight(10, kashi, iwao), fight(9, another, kashi), fight(4, kashi, null), fight(11, iwao, VAULT)];

  it("are counted apart, another server's bots included", async () => {
    const r = register();
    expect(await new Fights(() => all, r.names).counts()).toEqual({ others: 3, bots: 4, newest: [[iwao, VAULT], [VAULT, null], [ann, iwao]] });
    expect(r.asked.flat()).not.toContain(VAULT);
  });
  it("a hundred more fights of the bots change neither the number nor the list", async () => {
    const more = [...all, ...Array.from({ length: 1_000 }, (_, i) => fight(100 + i, kashi, iwao))];
    const fights = new Fights(() => more, register().names);
    expect(await fights.counts()).toMatchObject({ others: 3, bots: 1_004 });
    expect(ids(await fights.list())).toEqual(["11", "3", "1"]);
    expect(ids(await fights.list(ann))).toEqual(["1"]);
    expect(await fights.list(iwao)).toHaveLength(MOST); // a bot's own page shows its own fights
  });
  it("nobody is asked for twice, and at most forty at once", async () => {
    const r = register();
    const people = Array.from({ length: 50 }, key);
    const list = people.map((p, i) => fight(i + 1, p, iwao));
    const fights = new Fights(() => list, r.names, 0);
    expect(await fights.counts()).toMatchObject({ others: 50, bots: 0 });
    await fights.counts();
    expect(r.asked.map((a) => a.length)).toEqual([40, 11]);
  });
  it("many who ask at the same time cost one look, and a register that doesn't answer is an error and not a zero", async () => {
    let asks = 0;
    let down = true;
    const fights = new Fights(() => all, async (who) => {
      asks++;
      if (down) throw new Error("testnet doesn't answer");
      return who.map((a) => bots.get(a) ?? null);
    });
    await expect(fights.counts()).rejects.toThrow("testnet doesn't answer");
    down = false;
    expect((await Promise.all([fights.counts(), fights.counts(), fights.list()]))[0].others).toBe(3);
    expect(asks).toBe(2);
  });
});
