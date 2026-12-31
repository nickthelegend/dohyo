/**
 * A house bot says it is one wherever it stands. The register on the Season contract answers after the page is there, so
 * every place has to notice: this opens a squad with bots in it, straight from its address as somebody without an account,
 * and compares the list of who holds a key with the three beside the vault. It also looks for a bot's name from before.
 * Then it reads every fight and the register itself, and looks that no bot stands on the all-time board, and at the profile
 * and the last fight of one that hasn't fought for long. Read only.
 *
 *   npx tsx e2e/bots.ts [<out-dir>]
 */
import "../packages/sdk/src/old-names.ts";
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon } from "../packages/sdk/src/index.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
let bad = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", (e) => (bad++, console.log("pageerror", e.message)));
  await page.goto(`${WEB}/play/squads`);
  const withBots = page.locator(".pennant", { has: page.locator(".chip-tag", { hasText: /bots/i }) });
  // Six squads hang there at first, and people's come before the ones with bots.
  await page.locator(".pennant").first().waitFor({ timeout: 60_000 });
  const all = page.getByRole("button", { name: "All squads", exact: true });
  if (await all.isVisible()) await all.click();
  await withBots.first().waitFor({ timeout: 60_000 });
  const squads = await withBots.evaluateAll((all) => all.slice(0, 3).map((a) => a.getAttribute("href")!));
  for (const href of squads) {
    await page.goto(`${WEB}${href}/vault`);
    await page.locator(".key .chip-tag.house").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(4000);
    // A visitor's squad page has the list behind a button.
    if (!(await page.locator(".lobby li:visible").count())) {
      await page.getByRole("button", { name: "Members", exact: true }).click();
      await page.locator(".lobby li:visible").first().waitFor({ timeout: 10_000 });
      await page.waitForTimeout(700);
    }
    const { bots, bare } = await page.evaluate<{ bots: string[]; bare: string[] }>(`(() => {
      const name = (e) => e.querySelector("b").firstChild.textContent.trim();
      const bots = [...document.querySelectorAll(".key")].filter((k) => k.querySelector(".chip-tag.house")).map(name);
      const rows = [...document.querySelectorAll(".lobby li")];
      return { bots, bare: bots.filter((n) => !rows.some((r) => name(r) === n && r.querySelector(".chip-tag.house"))) };
    })()`);
    // The contract keeps the names from when they joined; the app says today's.
    const old = (await page.locator("body").innerText()).match(/Talos|Milon|Atalanta/g) ?? [];
    const legacy = await page.getByText("Two of our bots: old squad.", { exact: true }).count();
    const actions = await page.locator(".squad .btn").filter({ hasText: /^(Fund vault|Pick a fight|Fight this squad|Withdraw all test XLM)$/ }).count();
    const ok = bots.length > 0 && bare.length === 0 && old.length === 0 && (bots.length < 2 || (legacy === 1 && actions === 0));
    if (!ok) bad++;
    console.log(ok ? "ok " : "BAD", href, `bots: ${bots.join(", ") || "none"}`, bare.length ? `without a tag in the list: ${bare.join(", ")}` : "", old.length ? `old names: ${[...new Set(old)].join(", ")}` : "");
    if (out) await page.screenshot({ path: `${out}/bots-${href.split("/").pop()}.png` });
  }

  const agon = new Agon();
  const fights = await agon.clash.all(3_000);
  const inFights = (some: typeof fights) => [...new Set(some.flatMap((c) => [c.creator, c.joiner]).filter((a): a is string => !!a?.startsWith("G")))];
  const bots = new Set<string>();
  const ask = async (who: string[]) => {
    for (let i = 0; i < who.length; i += 40) (await agon.season.houseNames(who.slice(i, i + 40))).forEach((name, n) => name && bots.add(who[i + n]));
  };
  await ask(inFights(fights));
  const season = await agon.rooms.season();
  for (const room of (await agon.rooms.rooms()).slice(0, 5)) {
    const standings = await agon.rooms.leaderboard(room.id, season, 0, 50);
    await ask(standings.map((r) => r.player).filter((a) => a.startsWith("G")));
    const expected = standings.filter((r) => bots.has(r.player));
    if (!expected.length) continue;
    await page.goto(`${WEB}/rooms/${room.id}`);
    await page.getByRole("button", { name: "Board", exact: true }).click();
    for (const { player } of expected) {
      await page.locator(`.standings a[href="/u/${player}"] .chip-tag.house`).waitFor({ timeout: 60_000 });
    }
    console.log("Room", room.id, "registered bots tagged:", expected.length);
  }
  await page.goto(`${WEB}/leaderboard`);
  await page.getByRole("button", { name: "All time" }).click();
  await page.locator("a.hall-pod").first().waitFor({ timeout: 60_000 });
  const more = page.getByRole("button", { name: "All", exact: true });
  if (await more.isVisible()) await more.click();
  await page.waitForTimeout(4000);
  const rows = await page.evaluate<[string, boolean][]>(`[...document.querySelectorAll("a.hall-pod, .banzuke li a")].map((a) => [a.getAttribute("href").split("/").pop(), !!a.querySelector(".chip-tag.house")])`);
  await ask(rows.map(([a]) => a).filter((a) => a.startsWith("G"))); // somebody may only have been in a royale
  const onBoard = rows.filter(([a]) => bots.has(a));
  const wrong = rows.filter(([a, tag]) => tag && !bots.has(a)).map(([a]) => a);
  if (!rows.length || onBoard.length || wrong.length) bad++;
  console.log(!rows.length || onBoard.length || wrong.length ? "BAD" : "ok ", `/leaderboard, all time: ${rows.length} accounts`, onBoard.length ? `bots among them: ${onBoard.map(([a]) => a).join(", ")}` : "and no bot", wrong.length ? `tagged, but not a bot: ${wrong.join(", ")}` : "");
  if (out) await page.screenshot({ path: `${out}/bots-board.png`, fullPage: true });

  const recent = new Set(inFights(fights.slice(0, 25)));
  const old = fights.slice(25).find((c) => [c.creator, c.joiner].some((a) => a && bots.has(a) && !recent.has(a)));
  if (!old) console.log("no bot that only stands in older fights");
  else
    for (const path of [`/u/${[old.creator, old.joiner].find((a) => a && bots.has(a) && !recent.has(a))}`, `/clash/${old.id}`]) {
      await page.goto(WEB + path);
      const tag = await page.locator(".chip-tag:visible", { hasText: /^Bots?\b/ }).first().waitFor({ timeout: 20_000 }).then(() => true, () => false);
      if (!tag) bad++;
      console.log(tag ? "ok " : "BAD", path);
      if (out) await page.screenshot({ path: `${out}/bots${path.replace(/\//g, "-").slice(0, 14)}.png` });
    }
} finally {
  await shut(browser);
}
console.log(bad ? `${bad} BAD` : "ALL OK");
process.exit(bad ? 1 : 0);
