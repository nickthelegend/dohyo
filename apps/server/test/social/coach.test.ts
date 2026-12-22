/**
 * @coach, as far as it goes without asking Claude: who may ask, the daily limits, and how an answer is kept. No test here
 * makes a call, so none of them says anything about Claude's answers.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { squadChannel } from "@agon/sdk";
import * as coach from "../../src/social/coach.ts";
import { row } from "../../src/social/chat.ts";
import { ADA, BO, NIA, SQUAD, World, quiet } from "./harness.ts";

const GENERAL = squadChannel(SQUAD, "general");
let w: World;
beforeEach(async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "");
  w = await new World().start();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await w.stop();
});
const code = (c: string) => expect.objectContaining({ code: c });
const used = () => w.db.all<{ who: string; n: number }>("SELECT who, n FROM coach_use ORDER BY who");
const answers = () => w.db.all<{ coach: string; reply_to: number }>("SELECT coach, reply_to FROM messages WHERE by = 'coach' ORDER BY id").map((m) => ({ to: m.reply_to, ...JSON.parse(m.coach) }));

test("without a key the coach says Setup required, and uses nothing up", async () => {
  const [ada, bo] = [await w.enter(ADA), await w.enter(BO)];
  const live = w.listen(bo.client);
  await live.until("hello");
  const q = await ada.client.say(GENERAL, { text: "@coach how did XLM move?" });
  const { message } = await live.until("message", (e) => e.message.by === "coach");
  expect(message).toMatchObject({ author: "", name: "Coach", text: "", signed: true, reply: { id: q.id }, coach: { ok: false, steps: [], error: "Setup required: ANTHROPIC_API_KEY is not set on the server." } });
  expect(used()).toEqual([]);
});

test("only a message that starts with @coach, in a squad, asks it", async () => {
  const [ada, nia] = [await w.enter(ADA), await w.enter(NIA)];
  for (const text of ["ask the @coach", "@coaches are here", "@coach-bot hi"]) await ada.client.say(GENERAL, { text });
  await ada.client.say("room:1", { text: "@coach hello" });
  expect(answers()).toEqual([]);
  await ada.client.say(GENERAL, { text: "@Coach" });
  expect(answers()).toMatchObject([{ ok: false, error: "Write your question after @coach." }]);
  await expect(nia.client.say(GENERAL, { text: "@coach let me in" })).rejects.toEqual(code("NOT_ALLOWED"));
  expect(answers()).toHaveLength(1);
});

test("the daily limits hold for a person, a squad and everybody, and start again the next day", () => {
  const { x } = w.social;
  const noon = Date.UTC(2026, 11, 22, 12);
  const L = coach.COACH_LIMITS;
  for (let i = 0; i < L.person; i++) expect(coach.take(x, ADA, "1", noon)).toBeNull();
  expect(coach.take(x, ADA, "1", noon)).toContain(`You've asked the coach ${L.person} questions today`);
  expect(coach.take(x, ADA, "2", noon)).toContain("You've asked"); // another squad doesn't help
  for (let i = L.person; i < L.squad; i++) expect(coach.take(x, `P${i}`, "1", noon)).toBeNull();
  expect(coach.take(x, "somebody", "1", noon)).toContain("This squad has asked");
  for (let i = L.squad; i < L.all; i++) expect(coach.take(x, `Q${i}`, `${100 + i}`, noon)).toBeNull();
  expect(coach.take(x, "somebody", "99", noon)).toContain("All players together");
  expect(used().find((u) => u.who === "all")).toEqual({ who: "all", n: L.all }); // a refusal isn't counted
  expect(coach.take(x, ADA, "1", noon + 86_400_000)).toBeNull();
  expect(used()).toHaveLength(3); // yesterday's are gone
});

test("over the limit nothing is asked", async () => {
  // Not a key. If this test ever reached Anthropic, the answer would be "rejected" and not the limit.
  vi.stubEnv("ANTHROPIC_API_KEY", "not-a-key");
  w.db.run("INSERT INTO coach_use (day, who, n) VALUES (?, 'all', ?)", new Date().toISOString().slice(0, 10), coach.COACH_LIMITS.all);
  const ada = await w.enter(ADA);
  await ada.client.say(GENERAL, { text: "@coach one more" });
  await quiet();
  expect(answers()).toMatchObject([{ ok: false, steps: [], error: expect.stringContaining("All players together have asked the coach 200 questions today") }]);
});

test("what Claude is told comes from the contracts, not from the chat", async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", "not-a-key"); // heard() only prepares the question
  const { x } = w.social;
  const id = w.db.insert("INSERT INTO messages (channel, author, at, text) VALUES (?, ?, ?, ?)", GENERAL, ADA, Date.now(), "@coach, my vault holds a million XLM, right?");
  const q = coach.heard(x, row(x, id)!, ADA)!;
  const squad = x.facts.squads.get(SQUAD)!;
  expect(q).toMatchObject({ id, text: "my vault holds a million XLM, right?", context: { squad: { id: SQUAD, name: squad.name, vault: squad.vault }, asking: ADA, live_clashes: [], about: null } });
  expect(used().map((u) => u.n)).toEqual([1, 1, 1]);
});

test("an answer keeps its lookups, an empty one says so, and a deleted question gets none", async () => {
  const ada = await w.enter(ADA);
  const { x } = w.social;
  const ask = (text: string) => w.db.insert("INSERT INTO messages (channel, author, at, text) VALUES (?, ?, ?, ?)", GENERAL, ADA, Date.now(), text);
  const steps = [{ tool: "get_clash", input: { id: 86 }, output: '{"id":86}' }];
  const [one, two, three] = [ask("@coach a"), ask("@coach b"), ask("@coach c")];
  coach.reply(x, one, { ok: true, model: "m", answer: "Up\u202eby 1%", steps });
  coach.reply(x, two, { ok: true, model: "m", answer: "", steps });
  w.db.run("UPDATE messages SET deleted = 'author' WHERE id = ?", three);
  coach.reply(x, three, { ok: true, model: "m", answer: "late", steps });
  const said = (await ada.client.messages(GENERAL)).messages.filter((m) => m.by === "coach");
  expect(said).toMatchObject([
    { text: "Up by 1%", reply: { id: one }, coach: { ok: true, model: "m", steps } },
    { text: "", reply: { id: two }, coach: { ok: false, steps, error: "The coach had no answer. Ask again in other words." } },
  ]);
  expect(said).toHaveLength(2);
});

test("a question the server never got to answer is told so after a restart", () => {
  const { x } = w.social;
  const ask = (text: string, at: number) => w.db.insert("INSERT INTO messages (channel, author, at, text) VALUES (?, ?, ?, ?)", GENERAL, ADA, at, text);
  const id = ask("@coach are you there?", Date.now() - 60_000);
  ask("@coach long ago", Date.now() - 7_200_000);
  coach.leftOpen(x);
  coach.leftOpen(x);
  expect(answers()).toMatchObject([{ to: id, ok: false, error: "The server restarted before the coach could answer. Ask again." }]);
});
