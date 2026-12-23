/**
 * A whole game of Closest: three people of one squad open a table in their channel, sit down, draw a line in each of the
 * five rounds and see who won. The prices are Coinbase's, read by the page for the chart and by the server for the
 * points. Nobody may see another one's line before all are locked.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/closest.ts <out-dir> --keep=<file>      the players and the squad of e2e/talk.ts
 */
import { chromium } from "@playwright/test";
import { DESK, WEB, fail, kept, open, out, player, say, type Player } from "./players.ts";
import { shut } from "./shut.ts";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
if (!kept.squad) throw new Error("no squad yet: run e2e/talk.ts with the same --keep first");
const browser = await chromium.launch({ channel: "chrome", headless: true });
const shot = async (p: Player, what: string) => {
  const over = Number(await p.page.evaluate("document.documentElement.scrollWidth - innerWidth"));
  if (over > 0) throw new Error(`[${p.name}] ${what} is ${over} px too wide`);
  await p.page.screenshot({ path: `${out}/closest-${what}.png` });
};
const XLM = "/\\bXLM\\b/.test([...document.querySelectorAll('.screen.party *')].filter((x) => !x.closest('.pt-coin') && !x.children.length).map((x) => x.textContent).join(' '))";
const all: Player[] = [];
try {
  const kai = await player(await browser.newContext({ viewport: DESK }), "Kai");
  const noa = await player(await browser.newContext(PHONE), "Noa");
  const ren = await player(await browser.newContext(PHONE), "Ren");
  all.push(kai, noa, ren);
  for (const p of all) {
    await p.page.goto(`${WEB}/squads/${kept.squad}/general`);
    await open(p);
  }
  await kai.page.getByRole("button", { name: "Add something" }).click();
  await kai.page.getByRole("menuitem", { name: "Closest" }).click();
  await kai.page.waitForURL(/\/party\/\d+/, { timeout: 20_000 }).catch((e) => fail(kai, "opening the table", e));
  const path = new URL(kai.page.url()).pathname;
  say("Kai", `opened ${path}`);
  for (const p of [noa, ren]) {
    const card = p.page.locator(".card.party").last();
    await card.getByRole("link", { name: "Join" }).click({ timeout: 20_000 }).catch((e) => fail(p, "no card to join from", e));
    await p.page.getByRole("button", { name: "Join", exact: true }).click({ timeout: 20_000 }).catch((e) => fail(p, "joining", e));
  }
  await noa.page.getByRole("button", { name: "I'm ready" }).click();
  await kai.page.getByRole("button", { name: "Start with 2" }).waitFor({ timeout: 10_000 }).catch((e) => fail(kai, "two are ready", e));
  await kai.page.waitForTimeout(600);
  await shot(kai, "lobby-1440");
  await shot(ren, "lobby-390");
  await ren.page.getByRole("button", { name: "I'm ready" }).click();
  await kai.page.locator(".pt-count").waitFor({ timeout: 8_000 }).catch((e) => fail(kai, "the countdown", e));

  const draw = async (p: Player, share: number) => {
    const b = await p.page.locator(".g-board .board").boundingBox();
    if (!b) return fail(p, "no board", new Error("no board"));
    await p.page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5);
    await p.page.mouse.down();
    await p.page.mouse.move(b.x + b.width * 0.65, b.y + b.height * share, { steps: 6 });
    await p.page.mouse.up();
  };
  for (let n = 1; n <= 5; n++) {
    await Promise.all(all.map((p) => p.page.waitForFunction(`document.querySelector('.g-best')?.innerText.replace(/\\s+/g, ' ').includes('Round ${n} of')`, undefined, { timeout: 40_000 }).catch((e) => fail(p, `round ${n}`, e))));
    await Promise.all([kai, noa, ren].map((p) => p.page.locator(".board-line").waitFor({ timeout: 9_000 }).catch((e) => fail(p, `round ${n} has no chart`, e))));
    await Promise.all([draw(kai, 0.42), draw(noa, 0.52), draw(ren, 0.62)]);
    // Everybody knows who has drawn, nobody knows where.
    await ren.page.waitForFunction("document.querySelectorAll('.pt-seats .av-ring.you').length === 3", undefined, { timeout: 9_000 }).catch((e) => fail(ren, `three drawn lines in round ${n}`, e));
    const seen = await Promise.all(all.map((p) => p.page.locator(".pt-line").count()));
    if (seen.some((x) => x !== 1)) throw new Error(`round ${n}: before the lock everybody should see their own line only, not ${seen.join(", ")}`);
    if (n === 1) await Promise.all([shot(noa, "draw-390"), shot(kai, "draw-1440")]);
    await ren.page.waitForFunction("document.querySelectorAll('.pt-line').length === 3", undefined, { timeout: 16_000 }).catch((e) => fail(ren, `the lines after the lock in round ${n}`, e));
    if (n === 1) {
      await noa.page.waitForTimeout(6_000);
      await Promise.all([shot(noa, "run-390"), shot(kai, "run-1440")]);
    }
    await noa.page.locator(".g-goal", { hasText: /closest|count/ }).waitFor({ timeout: 25_000 }).catch((e) => fail(noa, `the result of round ${n}`, e));
    say("round", `${n}: ${await kai.page.locator(".pt-coin").innerText().then((t) => t.replace(/\s+/g, " "))} · ${await kai.page.locator(".g-goal").innerText()}`);
    if (n === 1) await Promise.all([shot(noa, "result-390"), shot(kai, "result-1440")]);
    if (await noa.page.evaluate(XLM)) throw new Error("the game speaks of XLM");
  }
  await Promise.all(all.map((p) => p.page.getByRole("button", { name: "Play again" }).waitFor({ timeout: 25_000 }).catch((e) => fail(p, "the end", e))));
  await kai.page.waitForTimeout(900);
  await Promise.all([shot(noa, "over-390"), shot(kai, "over-1440")]);
  say("end", (await kai.page.locator(".hall").innerText()).replace(/\s+/g, " "));
  await ren.page.getByRole("link", { name: "Back to the channel" }).click();
  await ren.page.locator(".card.party").last().getByText("Final").waitFor({ timeout: 20_000 }).catch((e) => fail(ren, "the card with the result", e));
  await ren.page.waitForTimeout(500);
  await shot(ren, "card-390");
  console.log("ALL OK");
} catch (e) {
  console.error((e as Error).message);
  // What each of them saw when it went wrong.
  for (const p of all) {
    await p.page.screenshot({ path: `${out}/failed-${p.name}.jpg`, type: "jpeg", quality: 80 }).catch(() => undefined);
    say(p.name, (await p.page.locator(".main").innerText({ timeout: 2_000 }).catch(() => "")).replace(/\s+/g, " ").slice(0, 300));
  }
  process.exitCode = 1;
} finally {
  await shut(browser);
}
