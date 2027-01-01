import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

/** What the page has read so far: the number of this week, and the last answer about a week. */
const read = vi.hoisted(() => ({ now: undefined as bigint | undefined, week: undefined as unknown, error: null as string | null }));
vi.mock("../src/lib/hooks", async (original) => {
  const asked = [() => read.now, () => read.week, () => null];
  let n = 0;
  // Ranks asks for the week's number, then for that week, then for all time.
  return { ...(await original<object>()), useNow: () => 1_798_800_000, usePoll: () => ({ data: asked[n++ % 3](), error: n % 3 === 2 ? read.error : null, loading: false, reload: () => undefined }) };
});
vi.mock("../src/lib/wake", () => ({ onReturn: () => () => {} }));
vi.mock("../src/lib/wallet", () => ({ useWallet: () => ({ address: null, activity: [], busy: null }) }));
// Rendered to a string, a page has no store to follow: it takes what the store holds.
vi.mock("react", async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_follow: unknown, get: () => unknown) => get() }));
vi.mock("../src/components/shell", () => ({ Bar: () => null }));
// The little of a browser that the page's modules ask for as they load.
vi.stubGlobal("document", { documentElement: { style: { setProperty: () => undefined } } });
vi.stubGlobal("window", { addEventListener: () => undefined, matchMedia: () => ({ matches: false, addEventListener: () => undefined }) });
const { default: Leaderboard } = await import("../src/pages/Leaderboard");

const week = (season: bigint, pot: bigint) => ({
  s: { season, start_ts: 1_798_700_000n, end_ts: 1_798_900_000n, closes_at: 1_798_900_000n, pot: pot * 10_000_000n, sponsors: [], closed_at: 0n, paid: [], rolled: 0n },
  rows: [{ player: "CDTLAC3ZKM4HAYXHVKUR6NQ36ACL5UBQCY3O33VBIQFHZ754JOKP3A7H", points: 4321, wins: 9, losses: 0, draws: 0, crowns: 0 }],
});
const page = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Leaderboard)));
beforeEach(() => Object.assign(read, { now: 7n, week: undefined, error: null }));

it("shows a week's pot and its best three", () => {
  read.week = week(7n, 110n);
  expect(page()).toMatch(/Best three win.*110 XLM.*55\.00 XLM/);
});

it("never shows one week's numbers under the name of another", () => {
  read.week = week(6n, 110n);
  const html = page();
  expect(html).toMatch(/Best three win.*class="skel"/);
  expect(html).not.toMatch(/\d XLM|4321|CDTL/);
});

it("says why a week can't be read, without another week's numbers", () => {
  Object.assign(read, { week: week(6n, 110n), error: "No answer from testnet." });
  const html = page();
  expect(html).toContain("No answer from testnet.");
  expect(html).not.toMatch(/\d XLM|4321/);
});
