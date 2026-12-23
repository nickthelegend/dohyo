import { describe, expect, it } from "vitest";
import { GOALS, goalDay, goalLevel, goalsOf, type GoalId, type Goals } from "@dohyo/sdk";
import { NO_DAY, after, untilNext } from "../src/lib/goal-day";
import { SALT, handful, saltOf } from "../src/bout/salt";

const DAY = 20_810;
const said = (day: number, done: GoalId[], total: number): Goals => ({ day, goals: goalsOf(day).map((id) => ({ id, done: done.includes(id) })), total, level: goalLevel(total) });
const doneIn = (g: Goals | null) => g!.goals.filter((x) => x.done).map((x) => x.id);

describe("today's goals on the page", () => {
  it("celebrates only what is reached while the page looks on", () => {
    // Done this morning, in another browser: it is simply done.
    const open = after(NO_DAY, said(DAY, ["practice"], 4));
    expect(open.fresh).toEqual([]);
    const cheered = after(open, said(DAY, ["practice", "watch"], 5));
    expect(cheered.fresh).toEqual(["watch"]);
    expect(after(cheered, said(DAY, ["practice", "watch", "say"], 6)).fresh).toEqual(["watch", "say"]);
    // The same answer again is no second reason.
    expect(after(cheered, said(DAY, ["practice", "watch"], 5)).fresh).toEqual(["watch"]);
  });
  it("takes nothing back when an older answer arrives late", () => {
    const now = after(after(NO_DAY, said(DAY, [], 3)), said(DAY, ["watch"], 4));
    const late = after(now, said(DAY, [], 3));
    expect(doneIn(late.goals)).toEqual(["watch"]);
    expect([late.goals!.total, late.goals!.level, late.fresh]).toEqual([4, 1, ["watch"]]);
    expect(after(after(NO_DAY, said(DAY + 1, [], 4)), said(DAY, ["watch"], 4)).goals!.day).toBe(DAY + 1);
  });
  it("starts a new day with three free places, keeps the total and says nothing about what was missed", () => {
    const evening = after(after(NO_DAY, said(DAY, [], 9)), said(DAY, ["say"], 10));
    const morning = after(evening, said(DAY + 1, [], 10));
    expect([doneIn(morning.goals), morning.fresh, morning.goals!.total, morning.goals!.level]).toEqual([[], [], 10, 2]);
  });
  it("knows how long the day still is, in UTC", () => {
    const noon = Date.UTC(2026, 11, 23, 12);
    expect(untilNext(noon)).toBe(12 * 3_600_000);
    expect(untilNext(Date.UTC(2026, 11, 24) - 1)).toBe(1);
    expect(goalDay(noon + untilNext(noon))).toBe(goalDay(noon) + 1);
  });
});

describe("the salt they earn", () => {
  it("is a new one at every step, and never a corner's, a winner's or a price's colour", () => {
    const all = Object.values(SALT).map(String);
    expect(new Set(all).size).toBe(4);
    const taken = ["#19e6f5", "#e4dcc6", "#d4af37", "#e6c65c", "#ffd75a", "#30d158", "#ff453a"];
    for (const c of Object.values(SALT).flat()) expect(taken).not.toContain(c);
  });
  it("mixes the last one, and throws twice as much of it", () => {
    expect(new Set(Array.from({ length: 9 }, (_, i) => saltOf(3, i)))).toEqual(new Set(SALT[3]));
    expect([0, 1, 2, 3].map((l) => handful(l as 0, 46))).toEqual([46, 46, 46, 92]);
  });
  it("has all of the SDK's goals to earn it with", () => {
    const seen = new Set(Array.from({ length: 6 }, (_, i) => goalsOf(DAY + i)).flat());
    expect([...seen].sort()).toEqual([...GOALS].sort());
  });
});
