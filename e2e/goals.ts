/**
 * The day's three goals, reached the way a player reaches them and looked at where they show: on Home and on You, at 390
 * and 1440. One passkey account of ours, which stays on disk with --keep, so several runs of a day add up.
 *
 *   npx tsx e2e/goals.ts <out-dir> --keep=<file> [--guest] [--look=<name>] [--practice[=down]] [--say] [--salt] [--still]
 *   npx tsx e2e/goals.ts <out-dir> --fight[=<n>] [--lead=<s>]       two throwaway accounts open a fight for half an XLM, n times 5 minutes long, s seconds ahead at least
 *   npx tsx e2e/goals.ts <out-dir> --settle=<id>,<id>               settles those afterwards, for no keeper does it here
 *   npx tsx e2e/goals.ts <out-dir> --keep=<file> --watch[=<fight>]  cheers in it, or in one that is on, and stays to the bell
 *   npx tsx e2e/goals.ts <out-dir> --keep=<file> --midnight         stands on Home while the server's day ends
 *
 * SHIFT=<ms> puts the page on the same clock as a server that was started with a shifted one, for a day's end at noon.
 * Nothing is set by hand: every goal that is done here was done in the app, and the server counted it. A fight for half
 * an XLM never counts for a season.
 */
import { chromium, type BrowserContextOptions, type Page } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, STROOPS, TESTNET, nextBoundary, sendWithKeypair, type Side } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "../scripts/lib.ts";
import { DESK, WEB, fail, kept, out, player, save, say, type Player } from "./players.ts";

const PHONE = { width: 390, height: 844 };
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const has = (k: string) => process.argv.some((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const still = has("still");
let bad = 0;
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));

interface Card {
  goals: { id: string; done: boolean; grey: boolean; says: string }[];
  salt?: string;
  /** Whether the first thing on the page, the chart with Up and Down or the buttons under the name, ends above the card. */
  under: boolean;
  star: boolean;
  over: number;
  words: string;
}
const CARD = `(() => {
  const s = document.querySelector(".goals");
  if (!s) return null;
  const first = document.querySelector(".desk, .profile .dock")?.getBoundingClientRect();
  const star = [...document.querySelectorAll(".goal-star[data-on]")].find((x) => x.getClientRects().length);
  return {
    goals: [...s.querySelectorAll(".goal")].map((x) => ({ id: x.dataset.goal, done: x.classList.contains("done"), grey: getComputedStyle(x.querySelector(".goal-pic > :first-child")).filter !== "none", says: x.getAttribute("aria-label") })),
    salt: s.querySelector(".goal-salt")?.getAttribute("aria-label") ?? undefined,
    under: !!first && first.bottom <= s.getBoundingClientRect().top + 1,
    star: !!star,
    over: document.documentElement.scrollWidth - innerWidth,
    words: s.innerText.replace(/\\s+/g, " "),
  };
})()`;
const card = (p: Page) => p.evaluate(CARD) as Promise<Card | null>;
const doneOf = (c: Card | null) => c?.goals.filter((g) => g.done).map((g) => g.id).join(" ") || "none";
const shot = (p: Page, name: string) => p.screenshot({ path: `${out}/goals-${name}.jpg`, type: "jpeg", quality: 90 });

/** Home and You, on a small phone, a phone and a desk. */
async function look(page: Page, name: string, you = true) {
  for (const [size, box] of [["375", { width: 375, height: 667 }], ["390", PHONE], ["1440", DESK]] as const) {
    await page.setViewportSize(box);
    for (const at of you ? ["home", "me"] : ["home"]) {
      await page.goto(`${WEB}/${at}`);
      await page.locator(".goals .goal").first().waitFor({ timeout: 40_000 });
      if (you) await page.locator(".goal-salt").waitFor({ timeout: 40_000 });
      await page.waitForTimeout(1_500);
      if ((await card(page))!.goals.length !== 3) no(name, "there aren't three goals");
      await page.locator(".goals").evaluate((x) => x.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(3_000);
      const c = (await card(page))!;
      say(name, `${at} ${size}: "${c.words}", done: ${doneOf(c)}${c.salt ? `, ${c.salt}` : ""}`);
      if (c.over > 0) no(name, `${at} at ${size} is ${c.over} px too wide`);
      if (!c.under) no(name, `on ${at} at ${size} something stands above what comes first`);
      if (c.star) no(name, `the star is still on the tab after the card was seen on ${at}`);
      for (const g of c.goals) if (g.done === g.grey) no(name, `${g.id} is ${g.done ? "done and grey" : "open and in colour"}`);
      await shot(page, `${name}-${at}-${size}`);
    }
  }
}
/** The star on the tab, seen on the page where the goal was reached, and then the card taking its colour. */
async function landing(p: Player, goal: string, box: { width: number; height: number }, wait = 30_000) {
  await p.page.waitForFunction(`[...document.querySelectorAll(".goal-star[data-on]")].some((x) => x.getClientRects().length)`, undefined, { timeout: wait }).catch((e) => fail(p, `no star for "${goal}"`, e));
  await shot(p.page, `${goal}-0-star`);
  const kept_ = await p.page.evaluate(`(() => { const s = [...document.querySelectorAll(".goal-star[data-on]")].find((x) => x.getClientRects().length).getBoundingClientRect(); const t = [...document.querySelectorAll(".tab, .nav-item")].filter((x) => x.getAttribute("href") === "/me").map((x) => x.getBoundingClientRect()).find((r) => r.width); return s.left >= t.left - 1 && s.right <= t.right + 1 && s.top >= t.top - 1 && s.bottom <= t.bottom + 1; })()`);
  if (!kept_) no(p.name, "the star leaves its tab");
  say(p.name, `${goal}: a star on the tab`);
  // Without a reload, as a player would go there.
  await p.page.locator(box.width < 900 ? '.tabbar a[href="/me"]' : '.sidebar a[href="/me"]').click();
  await p.page.locator(".goal-salt").waitFor({ timeout: 40_000 });
  const before = await card(p.page);
  if (before?.goals.find((g) => g.id === goal)?.done) say(p.name, "(the card had it before the first look)");
  await p.page.locator(".goals").evaluate((x) => x.scrollIntoView({ block: "center" }));
  await p.page.locator(`.goal[data-goal="${goal}"].${still ? "done" : "new"}`).waitFor({ timeout: 8_000 }).catch(() => no(p.name, `nobody saw "${goal}" arrive on the card`));
  for (const [i, ms] of [120, 230, 350].entries()) {
    await p.page.waitForTimeout(ms);
    await shot(p.page, `${goal}-${i + 1}`);
  }
  await p.page.waitForTimeout(2_600);
  const after = await card(p.page);
  if (!after?.goals.find((g) => g.id === goal)?.done) no(p.name, `"${goal}" isn't on the card`);
  if (after?.star) no(p.name, "the star is still on the tab");
  say(p.name, `on the card: ${doneOf(after)}, ${after?.salt}`);
}

const b = has("fight") || has("settle") ? null : await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required"] });
const size = arg("size") === "desk" ? DESK : PHONE;
const opts: BrowserContextOptions = { viewport: size, deviceScaleFactor: 2, reducedMotion: still ? "reduce" : "no-preference", ...(size === PHONE && { isMobile: true, hasTouch: true }) };
try {
  if (has("fight")) await strangers();
  if (has("settle")) await settle(arg("settle")!.split(",").map(BigInt));
  if (has("guest")) {
    const page = await b!.newPage({ deviceScaleFactor: 2 });
    page.on("pageerror", (e) => no("guest", e.message));
    await look(page, "guest", false);
  }
  if (["look", "practice", "say", "salt", "watch", "midnight"].some(has)) await signedIn();
} finally {
  await b?.close();
}
say("all", bad ? `${bad} things are wrong` : "done, nothing wrong");
process.exit(bad ? 1 : 0);

async function signedIn() {
  const ctx = await b!.newContext(opts);
  if (process.env.SHIFT) await ctx.addInitScript(`(() => { const D = Date, by = ${Number(process.env.SHIFT)}; window.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + by); } static now() { return D.now() + by; } }; })()`);
  const rin = await player(ctx, "Rin");
  const { page } = rin;
  // The server counts for whoever has their chat open. The card asks for that itself, and only when it is tapped.
  const count = page.getByRole("button", { name: "Start counting" });
  await count.waitFor({ timeout: 40_000 }).catch((e) => fail(rin, "the card doesn't ask", e));
  const asked = rin.approvals();
  await count.click();
  await page.locator(".goal-salt").waitFor({ timeout: 60_000 }).catch((e) => fail(rin, "opening the chat from the card", e));
  say(rin.name, `counted from now on, after ${rin.approvals() - asked} approval`);
  const three = (await card(page))!.goals.map((g) => g.id);
  if (has("salt"))
    for (const [name, box] of [["390", PHONE], ["1440", DESK]] as const) {
      await page.setViewportSize(box);
      await page.goto(`${WEB}/me`);
      await page.locator(".goal-salt").click({ timeout: 40_000 });
      await page.waitForTimeout(520);
      await shot(page, `salt-${name}`);
      await page.getByRole("button", { name: /^Pink and blue salt/ }).click();
      await page.waitForTimeout(330);
      await shot(page, `salt-${name}-both`);
      say(rin.name, `the four salts at ${name}: ${(await page.locator(".salts button").evaluateAll((all) => all.map((x) => x.getAttribute("aria-label")))).join("; ")}`);
    }
  await page.setViewportSize(size);

  if (has("practice")) {
    const down = arg("practice") === "down";
    await page.goto(`${WEB}/practice/bout`);
    await page.getByRole("button", { name: down ? /Down/ : /Up/ }).last().click({ timeout: 60_000 });
    say(rin.name, `a practice fight, ${down ? "Down" : "Up"}`);
    await page.waitForTimeout(2_700);
    await shot(page, "salt-in-the-ring");
    if (down) await page.waitForFunction(`document.querySelector(".goal-star[data-on]")`, undefined, { timeout: 5_000 }).catch(() => no(rin.name, "no star for the call itself, right after the page has opened"));
    await page.getByRole("button", { name: "Again" }).waitFor({ timeout: 90_000 });
    await landing(rin, down ? "down" : "practice", size);
  }
  if (has("say")) {
    if (!kept.squad) {
      noteScriptAccount(rin.address, "pnpm test:browser");
      await page.goto(`${WEB}/play/squads`);
      await page.getByLabel("Squad name").fill("Salt Throwers");
      await page.getByRole("button", { name: "Start squad" }).click();
      await page.waitForURL(/\/squads\/\d+/, { timeout: 120_000 }).catch((e) => fail(rin, "starting the squad", e));
      kept.squad = /squads\/(\d+)/.exec(page.url())![1];
      save();
      say(rin.name, `squad #${kept.squad}`);
    }
    await page.setViewportSize(DESK);
    await page.goto(`${WEB}/squads/${kept.squad}/general`);
    const f = page.locator(".writer textarea");
    await f.waitFor({ timeout: 60_000 }).catch((e) => fail(rin, "the squad's chat", e));
    await f.pressSequentially("Salt is ready.", { delay: 12 });
    await page.getByRole("button", { name: "Send", exact: true }).click().catch(() => f.press("Enter"));
    await landing(rin, "say", DESK);
  }
  if (has("watch")) {
    // Without a number: whichever is on or about to begin, as the card itself would lead there.
    if (arg("watch")) await page.goto(`${WEB}/clash/${arg("watch")}`);
    else {
      await page.goto(`${WEB}/home`);
      await page.locator('.goal[data-goal="watch"][href^="/clash/"], .goal[data-goal="cheer"][href^="/clash/"]').first().click({ timeout: 700_000 });
    }
    say(rin.name, `at ${new URL(page.url()).pathname}`);
    await page.locator(".st-clock").waitFor({ timeout: 60_000 });
    const cheer = page.getByRole("button", { name: /^Cheer for/ }).first();
    await cheer.waitFor({ timeout: 700_000 }).catch((e) => fail(rin, "the fight never began", e));
    await cheer.click();
    say(rin.name, "cheered");
    await page.waitForTimeout(1_500);
    await shot(page, "watch-live");
    await landing(rin, three.includes("cheer") ? "cheer" : "watch", size, 420_000);
  }
  if (arg("look")) await look(page, arg("look")!);
  if (has("midnight")) {
    await page.goto(`${WEB}/home`);
    await page.locator(".goal-salt").waitFor({ timeout: 40_000 });
    await page.locator(".goals").evaluate((x) => x.scrollIntoView({ block: "center" }));
    const was = (await card(page))!;
    say(rin.name, `before midnight: ${was.goals.map((g) => g.id).join(" ")}, done: ${doneOf(was)}, ${was.salt}`);
    await shot(page, "midnight-1");
    await page.waitForFunction(`[...document.querySelectorAll(".goal")].map((x) => x.dataset.goal).join(" ") !== ${JSON.stringify(was.goals.map((g) => g.id).join(" "))}`, undefined, { timeout: 180_000 }).catch((e) => fail(rin, "the day never ended", e));
    await page.waitForTimeout(800);
    const is = (await card(page))!;
    say(rin.name, `after midnight: ${is.goals.map((g) => g.id).join(" ")}, done: ${doneOf(is)}, ${is.salt}`);
    if (is.salt !== was.salt) no(rin.name, "the total changed overnight");
    if (is.star) no(rin.name, "a star for nothing");
    await look(page, "new-day");
  }
}

/** Anybody may settle a fight that is over. The contract decides who won. */
async function settle(ids: bigint[]) {
  const kp = Keypair.random();
  const paid = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
  if (!paid.ok) throw new Error(`friendbot answers ${paid.status}, so nobody can settle`);
  const { clash } = new Agon(kp.publicKey());
  for (const id of ids) {
    const { hash } = await sendWithKeypair(clash.h, await clash.settle(id), kp);
    say("all", `fight #${id} is settled: ${hash}`);
  }
}
async function strangers() {
  const [one, two] = [Keypair.random(), Keypair.random()];
  for (const kp of [one, two]) {
    noteScriptAccount(kp.publicKey(), "pnpm test:browser");
    const paid = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
    if (!paid.ok) throw new Error(`friendbot answers ${paid.status}, so nobody can fight`);
  }
  const up = (symbol: string): Side => ({ market: { feed: 0, symbol }, up: true });
  const [ca, cb] = [one, two].map((kp) => new Agon(kp.publicKey()).clash);
  const [startTs, rounds] = [nextBoundary(Number(arg("lead") ?? 330)), Number(arg("fight") ?? 1)];
  const { result: id } = await sendWithKeypair<bigint>(ca.h, await ca.open({ creator: one.publicKey(), a: up("BTC"), b: up("ETH"), stake: STROOPS / 2n, startTs, rounds }), one);
  await sendWithKeypair(cb.h, await cb.join(id, two.publicKey(), up("ETH")), two);
  say("all", `fight #${id} for half an XLM each, from ${new Date(startTs * 1000).toISOString().slice(11, 16)} to ${new Date((startTs + rounds * 300) * 1000).toISOString().slice(11, 16)} UTC`);
}
