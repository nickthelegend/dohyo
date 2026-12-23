/** The day's three goals: which they are, who did them, and that nothing but looks comes of it. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GOALS, goalDay, goalLevel, goalsOf, squadChannel, type GoalId } from "@dohyo/sdk";
import { ADA, BO, SQUAD, World } from "./harness.ts";

const DAY = 86_400_000;
/** A day whose goals have these in them, with the clock at noon. */
const dayWith = (...ids: GoalId[]) => {
  let day = goalDay(Date.now());
  while (!ids.every((id) => goalsOf(day).includes(id))) day++;
  return day;
};
const noon = (day: number) => vi.setSystemTime(day * DAY + DAY / 2);
let w: World;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  w = await new World().start();
});
afterEach(async () => {
  await w.stop();
  vi.useRealTimers();
});
const done = (g: { goals: { id: GoalId; done: boolean }[] }) => g.goals.filter((x) => x.done).map((x) => x.id);

test("three a day, the same for everybody, and the one that needs a squad is last", () => {
  const seen = new Set<string>();
  for (let day = 20_800; day < 20_860; day++) {
    const three = goalsOf(day);
    expect(new Set(three).size).toBe(3);
    expect(three.indexOf("say")).toBe(2);
    // Never the same as the day before, and never both of them again.
    expect(goalsOf(day + 1).filter((g) => g !== "say" && three.includes(g)).length).toBeLessThan(2);
    three.forEach((g) => seen.add(g));
  }
  expect([...seen].sort()).toEqual([...GOALS].sort());
  expect([0, 2, 3, 9, 10, 24, 25, 900].map(goalLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
});

test("a goal counts once a day, only today's count, and the next day is new", async () => {
  const day = dayWith("practice", "down");
  noon(day);
  const ada = (await w.enter(ADA)).client;
  expect(await w.visitor().goals()).toEqual({ day, goals: goalsOf(day).map((id) => ({ id, done: false })), total: 0, level: 0 });

  await ada.act("goal.done", { goal: "practice" });
  expect(await ada.act("goal.done", { goal: "practice" })).toMatchObject({ total: 1, level: 0 });
  expect(await ada.act("goal.done", { goal: "watch" })).toMatchObject({ total: 1 }); // not today's
  expect(done(await ada.goals())).toEqual(["practice"]);
  expect(done(await (await w.enter(BO)).client.goals())).toEqual([]);

  const next = dayWith("practice", "watch");
  noon(next > day ? next : next + 6);
  const again = (await w.enter(ADA)).client;
  expect(await again.goals()).toMatchObject({ total: 1, goals: [{ done: false }, { done: false }, { done: false }] });
  expect(await again.act("goal.done", { goal: "watch" })).toMatchObject({ total: 2 });
});

test("the server counts a word in the squad itself, and believes nobody who says so", async () => {
  const ada = (await w.enter(ADA)).client;
  await expect(ada.act("goal.done", { goal: "say" as "watch" })).rejects.toMatchObject({ code: "BAD_INPUT" });
  await expect(ada.act("goal.done", { goal: "win" as "watch" })).rejects.toMatchObject({ code: "BAD_INPUT" });
  await expect(w.visitor().act("goal.done", { goal: "watch" })).rejects.toThrow();
  await ada.act("message.send", { channel: "room:1", text: "hello everybody" });
  expect(done(await ada.goals())).toEqual([]);
  await ada.act("message.send", { channel: squadChannel(SQUAD), text: "hello squad" });
  await ada.act("message.send", { channel: squadChannel(SQUAD), text: "and again" });
  expect(await ada.goals()).toMatchObject({ total: 1, level: 0 });
  expect(done(await ada.goals())).toEqual(["say"]);
});

test("a fight says how far each corner's wrestler is dressed up", async () => {
  const fight = [...w.social.x.facts.clashes.values()].find((c) => c.creator && c.joiner)!;
  expect((await w.visitor().bout(fight.id)).looks).toEqual({ a: 0, b: 0 });
  for (let day = 0; day < 10; day++) w.db.run("INSERT INTO goals (who, day, goal) VALUES (?, ?, 'say')", fight.joiner, day);
  expect((await w.visitor().bout(fight.id)).looks).toEqual({ a: fight.creator === fight.joiner ? 2 : 0, b: 2 });
});
