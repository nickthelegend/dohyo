/**
 * The states behind a first screen, on a phone, whole (390x844) and with the browser's bars (390x664): a picture of each to look at, and
 * the words that lie on other words. A test that only opens pages never sees these.
 *
 *   pnpm run server & pnpm dev        ("fights" and "closed" put long names and a closed week into the page, which only the development page allows)
 *   npx tsx e2e/inner.ts <out-dir> --keep=<file of e2e/talk.ts> [--answers=<file of ask-coach.ts>] [--only=fights,closed,channels,coach,sheets,errors]
 *
 * The other parts also run on a built page, the public one too: DOHYO_WEB=<page> DOHYO_SERVER=<server> npx tsx e2e/inner.ts <out-dir> --keep=<file> --only=sheets
 *
 * Nothing here is on the chain: no fight, no stake. The names, the error and the closed week exist only in this browser. The coach's
 * answer is a real one from the file, so no question is paid for.
 */
import { chromium, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import "../packages/sdk/src/old-names.ts";
import { Agon } from "../packages/sdk/src/index.ts";
import { bad, look, sheet as sheetOf } from "./look.ts";
import { DESK, WEB, fail, kept, open, out, player, say, type, type Player } from "./players.ts";
import { shut } from "./shut.ts";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const LONG = ["The Iron Lotus Society of Osaka!", "Paper Cranes of the Eastern Bay!"];
const answers = process.argv.find((a) => a.startsWith("--answers="))?.slice(10);
/** --only=coach,sheets: some of it again, without the rest. */
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
if (!only || only.includes("fights") || only.includes("closed")) await import("./dev-page.ts");
let stopped = 0;
/** One part of the run. If it stops halfway the others still have their turn, and the run is red at the end. */
async function part(name: string, does: () => Promise<unknown>) {
  if (only && !only.includes(name)) return;
  await does().catch((e) => (stopped++, say(name, `STOPPED: ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`)));
}
const go = async (page: Page, path: string, ready: string) => {
  await page.goto(WEB + path);
  await page.locator(ready).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(3_500);
};
const named = (page: Page, who: string, name: string) => page.evaluate(`import("/src/lib/names.ts").then((x) => x.noteName(${JSON.stringify(who)}, ${JSON.stringify(name)}))`);

async function fights(page: Page) {
  const agon = new Agon();
  // Two people with the longest names there are, over; a squad war, over; and the newest fight, whatever it is doing.
  const newest = (await agon.clash.list(0n, 6)).find((c) => c.joiner)!;
  for (const [name, id] of [["fight-over", 171n], ["war-over", 109n], ["draw-over", 107n], ["fight-newest", BigInt(newest.id)]] as const) {
    const c = (await agon.clash.get(id))!;
    await go(page, `/clash/${id}`, ".ring");
    if (name === "fight-over" || name === "fight-newest") for (const [i, who] of [c.creator, c.joiner!].entries()) await named(page, who, LONG[i]);
    await look(page, name, { whole: true, fight: true });
  }
  await page.getByRole("button", { name: /details|more/i }).last().click();
  await sheetOf(page, "fight-details");
}

/** Every sheet that opens without signing anything: where it is, and the button that opens it. */
async function sheets(page: Page, squad: string) {
  const royale = (await new Agon().royale.list(0n, 1))[0];
  const all: [name: string, path: string, ready: string, open: string | RegExp][] = [
    ["home-chain", "/home", ".desk .dir", "On chain"],
    ["set-fight", "/play/clash", ".terms", /^vs /],
    ["create-room", "/play/rooms", ".shell", "Create a room"],
    ["set-table", "/play/royale", ".shell", "More"],
    ["ranks-points", "/leaderboard", ".board-weeks", "Points and ranks"],
    ["ranks-pot", "/leaderboard", ".board-weeks", "Add to the pot"],
    ["me-rank", "/me", ".rank-btn", /see all ranks/],
    ["me-edit", "/me", ".rank-btn", "Edit profile"],
    ["me-wallet", "/me", ".rank-btn", "Room wallet"],
    ["me-key", "/me", ".rank-btn", "Session key"],
    ["me-transactions", "/me", ".rank-btn", "Transactions"],
    ["room-chat", "/rooms/1", ".pools", "Chat"],
    ["room-board", "/rooms/1", ".pools", "Board"],
    ["room-coach", "/rooms/1", ".pools", "AI coach"],
    ["room-rules", "/rooms/1", ".pools", "Rules"],
    ["royale-details", `/royale/${royale.id}`, ".oval", "Details"],
    ["fight-chat", "/clash/109", ".ring", "Chat"],
    ["fight-share", "/clash/109", ".ring", "Share"],
    ["day-off", "/settings", ".shell", /^1 day|^A day/],
    ["squad-more", `/squads/${squad}`, ".srv-more", /^(More|Squad settings)$/],
    ["squad-chain", `/squads/${squad}/vault`, ".squad-money", "On chain"],
  ];
  for (const [name, path, ready, open] of all) {
    const missed = (why: string) => (stopped++, say(name, `NOT looked at: ${why}`));
    try {
      await go(page, path, ready);
      const button = page.locator(".main").getByRole("button", typeof open === "string" ? { name: open, exact: true } : { name: open }).first();
      // Some buttons come with an answer from the server.
      if (!(await button.waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
        missed(`no button "${open}" on ${path}`);
        continue;
      }
      await button.click();
      await sheetOf(page, name);
    } catch (e) {
      missed((e as Error).message.split("\n").slice(0, 2).join(" "));
    }
  }
}

async function errors(page: Page) {
  // The relay is away: what the page says when somebody presses the button under Up and Down.
  await go(page, "/home", ".desk .dir");
  await look(page, "home");
  await page.route("**/relay**", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  // On the low screen, where a line that floats has the least room. Up, Down and the button are what somebody looks at, so nothing may stand on them.
  await page.setViewportSize({ width: 390, height: 664 });
  const free = async (what: string) => {
    const under = (await page.evaluate(`[...document.querySelectorAll(".desk .dir button, .desk-go .seg button, .desk-go .btn")].filter((b) => {
      const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !b.contains(at);
    }).map((b) => b.textContent.trim())`)) as string[];
    if (under.length) throw new Error(`${what} stands on ${under.join(", ")}`);
  };
  await page.locator(".desk-go .btn.lg").click();
  // First it says what the call costs; the error is the one that can be dismissed.
  await page.locator(".toast .fee-line").waitFor({ timeout: 60_000 });
  await page.screenshot({ path: `${out}/home-fee-664.png` });
  await free("the fee");
  await page.locator(".toast").getByRole("button", { name: "Dismiss" }).waitFor({ timeout: 120_000 });
  const said = await page.locator(".toast [role=alert]").innerText();
  if (!said.includes("No connection to Dohyo's server or to Stellar.")) throw new Error(`the error reads "${said}"`);
  await free("the error");
  await page.setViewportSize({ width: 390, height: 844 });
  await look(page, "home-error");
  await page.unroute("**/relay**");
  // Coinbase's candles can't be had, though its trades still come in: Reflector's points take their place, and no grey box stays.
  await page.route(/coinbase\.com/, (r) => r.abort());
  for (const [name, path, ready] of [["home-no-candles", "/home", ".desk .dir"], ["room-no-candles", "/rooms/1", ".pools"]] as const) {
    await go(page, path, ready);
    await page.locator('[data-chart][data-source="reflector"] svg').first().waitFor({ timeout: 30_000 });
    await look(page, name);
  }
  await page.unroute(/coinbase\.com/);
  await go(page, "/rooms/1", ".pools");
  await look(page, "room", { whole: true });
}

/** Last week as it will look once it is paid: this week's own board and pot, read from the chain, with the payout the contract makes of them. */
async function closed(page: Page) {
  await page.route(/packages\/sdk\/src\/agon\.ts/, async (r) => {
    const got = await r.fetch();
    const js = await got.text();
    const swapped = js.replace(/async season\(\) \{\s*return BigInt\(await this\.h\.read\("season"\)\);/g, 'async season() { return BigInt(await this.h.read("season")) + 1n;').replace(/summary\(season\) \{\s*return this\.of\(season\)\.read\("summary", \{ season \}\);/, 'async summary(season) { const s = await this.of(season).read("summary", { season }); if (!s.pot) return s; const top = (await this.board(season)).slice(0, 3); return { ...s, closed_at: s.end_ts + 7200n, paid: top.map((x, i) => ({ who: x.player, amount: (s.pot * [50n, 30n, 20n][i]) / 100n })) };');
    if (swapped === js || !swapped.includes("+ 1n;") || !swapped.includes("closed_at: s.end_ts")) throw new Error("agon.ts reads otherwise now: change this test's closed week with it");
    await r.fulfill({ response: got, body: swapped });
  });
  await go(page, "/leaderboard", ".board-weeks");
  await look(page, "season-new");
  await page.getByRole("button", { name: "Last week" }).click();
  await page.getByText(/^\d+ \w+ to \d+ \w+, paid$/).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(2_500);
  await look(page, "season-paid", { whole: true });
  await page.unroute(/packages\/sdk\/src\/agon\.ts/);
}

async function coach(p: Player) {
  if (!answers || !existsSync(answers)) return say("coach", "no --answers, so not looked at");
  const real = (JSON.parse(readFileSync(answers, "utf8")) as { ok: boolean; answer?: string; where: string; question: string }[]).find((a) => a.ok && a.where === '{"clash":107}')!;
  await p.page.route("**/health", async (r) => {
    const got = await r.fetch();
    await r.fulfill({ response: got, json: { ...(await got.json()), coach: true, coachOff: null } });
  });
  await p.page.route("**/coach", (r) => (r.request().method() === "POST" ? r.fulfill({ json: real }) : r.continue()));
  // Asked on the low screen: there the answer comes in under the fold, and the page has to bring it up by itself.
  await p.page.setViewportSize({ width: 390, height: 664 });
  await go(p.page, "/clash/107", ".ring");
  await p.page.getByRole("button", { name: /details|more/i }).last().click();
  await p.page.getByText("Ask the AI coach").click();
  await p.page.getByPlaceholder(/^Ask about this/).last().fill(real.question);
  await p.page.getByRole("button", { name: "Ask the coach" }).click();
  await p.page.getByText(real.answer!.slice(0, 24)).waitFor({ timeout: 20_000 }).catch((e) => fail(p, "the coach's answer", e));
  await p.page.waitForTimeout(800);
  const last = await p.page.locator(".coach-list > :last-child").last().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { shown: r.bottom <= innerHeight + 1 && e.contains(document.elementFromPoint(r.x + 30, r.bottom - 12)), bottom: Math.round(r.bottom) };
  });
  if (!last.shown) throw new Error(`the answer ends at ${last.bottom} px, under a screen of 664`);
  await look(p.page, "coach-answer", { heights: [664, 844] });
  await p.page.unroute("**/coach");
  await p.page.unroute("**/health");
}

const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const guest = await (await b.newContext(PHONE)).newPage();
  await guest.goto(WEB);
  await guest.evaluate(`localStorage.setItem("dohyo:tour", "seen")`);
  await part("fights", () => fights(guest));
  await part("closed", () => closed(guest));
  const id = kept.squad;
  if (!id) throw new Error("--keep needs the file of e2e/talk.ts, for its squad");
  const [kai, ivy] = [await player(await b.newContext({ viewport: DESK }), "Kai"), await player(await b.newContext(PHONE), "Ivy")];
  await kai.page.goto(`${WEB}/squads/${id}/general`);
  await open(kai);
  await ivy.page.goto(`${WEB}/squads/${id}/general`);
  await open(ivy);
  await part("channels", () => channels(kai, ivy, id));
  await part("coach", () => coach(ivy));
  await part("sheets", () => sheets(ivy.page, id));
  await part("errors", () => errors(ivy.page));
} finally {
  await shut(b);
}
say("all", bad() || stopped ? `${bad()} states to look at, ${stopped} parts stopped` : "nothing lies on anything, nothing too wide");
process.exit(bad() || stopped ? 1 : 0);

/** A channel with slow mode, an ordinary one, the stickers, #wars, and the captain's settings. */
async function channels(kai: Player, ivy: Player, id: string) {
  const slow = `slow-${Date.now().toString(36).slice(-4)}`;
  await kai.page.getByRole("button", { name: "Squad settings" }).click();
  const sheet = kai.page.locator(".sheet");
  await sheet.getByLabel("New channel").fill(slow);
  await sheet.getByRole("button", { name: "Add" }).click();
  await sheet.getByRole("button", { name: new RegExp(slow) }).click();
  await sheet.getByRole("group", { name: `Wait between messages in ${slow}` }).getByRole("button", { name: "1m", exact: true }).click();
  await sheet.locator(".set-chan", { hasText: slow }).getByText("Slow 1m").waitFor({ timeout: 15_000 }).catch((e) => fail(kai, "slow mode", e));
  try {
    await ivy.page.goto(`${WEB}/squads/${id}/${slow}`);
    await ivy.page.locator(".writer textarea").waitFor({ timeout: 40_000 });
    await type(ivy, "a sentence that is long enough to take two lines on a phone");
    await ivy.page.locator(".writer textarea").fill("and the next one, which has to wait until the minute is over");
    await look(ivy.page, "slow-mode");
    await look(ivy.page, "slow-mode-typing", { keyboard: true });
    await ivy.page.goto(`${WEB}/squads/${id}/general`);
    await ivy.page.locator(".writer textarea").waitFor({ timeout: 40_000 });
    await look(ivy.page, "channel");
    await ivy.page.getByRole("button", { name: "Stickers and emoji" }).click();
    await ivy.page.waitForTimeout(800);
    await look(ivy.page, "picker");
    await ivy.page.getByLabel(/Find a sticker/).fill("s");
    await look(ivy.page, "picker-search", { keyboard: true });
    await ivy.page.goto(`${WEB}/squads/${id}/wars`);
    await ivy.page.locator(".chat").waitFor({ timeout: 40_000 });
    await look(ivy.page, "wars");
  } finally {
    // On a phone first and the sheet after it: a page that changes from a desk's to a phone's closes its sheets, and shows a channel without the squad's head.
    await kai.page.setViewportSize(PHONE.viewport);
    await kai.page.goto(`${WEB}/squads/${id}`);
    await kai.page.getByRole("button", { name: "Squad settings" }).click();
    await sheet.getByRole("button", { name: new RegExp(slow) }).click();
    await sheetOf(kai.page, "squad-settings");
    await sheet.getByRole("button", { name: "Remove" }).click();
    await sheet.getByRole("button", { name: /Yes, remove it/ }).click();
    await kai.page.waitForTimeout(2_000);
  }
}
