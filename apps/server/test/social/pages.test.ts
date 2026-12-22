/** Reading a contract's list four pages at a time finds what reading it page by page would. */
import { expect, it } from "vitest";
import { pages } from "../../src/social/facts.ts";

/** Like the contracts: up to 25, newest first, below `before`; 0 is from the newest. */
const list = (first: number, last: number) => {
  const asked: number[] = [];
  const page = async (before: bigint) => {
    asked.push(Number(before));
    const from = before === 0n || before > BigInt(last) ? last : Number(before) - 1;
    return Array.from({ length: Math.max(0, Math.min(25, from - first + 1)) }, (_, i) => ({ id: from - i }));
  };
  return { asked, page };
};

it("brings every number once, whatever the length", async () => {
  for (const [first, last] of [[1, 0], [1, 1], [1, 24], [1, 25], [1, 26], [1, 51], [1, 131], [1, 126], [1000, 1003], [1000, 1130]]) {
    const l = list(first, last);
    expect((await pages(l.page)).map((x) => x.id), `${first} to ${last}`).toEqual(Array.from({ length: last - first + 1 }, (_, i) => last - i));
    // 0 means "from the newest", so it may only be asked first.
    expect(l.asked.slice(1)).not.toContain(0);
  }
});

it("stops at the first page with nothing new on it", async () => {
  const l = list(1, 1_000);
  const got = await pages(l.page, (x) => x.id <= 990);
  expect(got.slice(0, 35).map((x) => x.id)).toEqual(Array.from({ length: 35 }, (_, i) => 1_000 - i));
  expect(l.asked).toHaveLength(5);
});
