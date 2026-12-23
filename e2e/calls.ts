/**
 * A call and its answers: one opens a real fight with an empty corner and tells everybody, another likes it, answers,
 * looks at "Same call" and takes the corner from the feed. Then the sticker and emoji keyboard: search, a favourite, one
 * emoji shown big. The fight and both accounts are on Stellar testnet.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/calls.ts <out-dir> [--keep=<file>] [--uncounted]
 *
 * --keep takes the players and the squad of e2e/talk.ts, if there are any. --uncounted fights for half an XLM, which the season never counts.
 */
import { chromium } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { halfXlm } from "./half-xlm.ts";
import { DESK, WEB, fail, kept, out, player, say, type Player } from "./players.ts";
import { shut } from "./shut.ts";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const shot = async (p: Player, what: string) => {
  await p.page.waitForTimeout(700);
  const over = Number(await p.page.evaluate("document.documentElement.scrollWidth - innerWidth"));
  if (over > 0) throw new Error(`[${p.name}] ${what} is ${over} px too wide`);
  await p.page.screenshot({ path: `${out}/calls-${what}.jpg`, type: "jpeg", quality: 86 });
};
const tap = (p: Player, name: string | RegExp, exact = false) =>
  p.page.getByRole("button", { name, exact }).first().click({ timeout: 40_000 }).catch((e) => fail(p, `no "${name}" to tap`, e));

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const kai = await player(await browser.newContext({ viewport: DESK }), "Kai");
  const noa = await player(await browser.newContext(PHONE), "Noa");
  for (const p of [kai, noa]) noteScriptAccount(p.address, "pnpm demo");

  const small = process.argv.includes("--uncounted") && (await halfXlm());
  // A corner closes four minutes before its bell, so the fight has to start on one with time left for the other.
  const left = 300 - ((Date.now() / 1000 + 270) % 300);
  if (left < 130) await kai.page.waitForTimeout((left + 2) * 1000);
  await kai.page.goto(`${WEB}/play/clash${small ? `?rematch=${small}` : ""}`);
  await kai.page.locator(".terms").click();
  await tap(kai, "A friend", true);
  await tap(kai, "Done");
  await tap(kai, /Challenge anyone/);
  await kai.page.waitForURL(/\/clash\/\d+/, { timeout: 120_000 }).catch((e) => fail(kai, "opening the fight", e));
  const fight = /clash\/(\d+)/.exec(kai.page.url())![1];
  say(kai.name, `opened fight #${fight} with an empty corner`);

  await kai.page.goto(`${WEB}/calls`);
  await kai.page.getByRole("button", { name: /New call|Make the first one/ }).click({ timeout: 40_000 }).catch((e) => fail(kai, "no way to call", e));
  const words = `Who takes the other side of #${fight}?`;
  await kai.page.getByLabel("What do you say?").fill(words);
  await tap(kai, "Post", true);
  await kai.page.waitForURL(/\/calls\/\d+/, { timeout: 60_000 }).catch((e) => fail(kai, "posting", e));
  say(kai.name, `called it at ${new URL(kai.page.url()).pathname}`);

  await noa.page.goto(`${WEB}/calls`);
  const post = noa.page.locator(".post", { hasText: words });
  await post.waitFor({ timeout: 40_000 }).catch((e) => fail(noa, "the call isn't in the feed", e));
  await post.getByRole("button", { name: /Like/ }).click();
  // The heart fills at once. That the like arrived, Kai has to see.
  await kai.page.getByRole("button", { name: "Like, 1" }).waitFor({ timeout: 60_000 }).catch((e) => fail(noa, "liking it", e));
  await shot(noa, "feed-390");
  const same = await post.getByRole("link", { name: "Same call" }).getAttribute("href");
  await noa.page.goto(WEB + same);
  const [coin, way] = [/coin=(\w+)/.exec(same!)![1], /call=(\w+)/.exec(same!)![1]];
  await noa.page.locator(`button.${way === "up" ? "u" : "d"}[aria-pressed=true]`).first().waitFor({ timeout: 40_000 }).catch((e) => fail(noa, `"Same call" didn't choose ${way}`, e));
  if (!(await noa.page.locator(".main").innerText()).includes(coin)) await fail(noa, `"Same call" isn't about ${coin}`, new Error("another coin"));
  say(noa.name, `"Same call" opens the desk with ${coin} ${way}`);

  await noa.page.goto(kai.page.url());
  await noa.page.getByLabel("Your answer").fill("Me.");
  await tap(noa, "Send", true);
  await kai.page.locator(".post", { hasText: "Me." }).waitFor({ timeout: 40_000 }).catch((e) => fail(kai, "the answer never came", e));
  say(noa.name, "liked it and answered, and Kai sees the answer");
  await tap(noa, /Fight it for/);
  await noa.page.waitForURL(new RegExp(`/clash/${fight}$`), { timeout: 120_000 }).catch((e) => fail(noa, "taking the corner", e));
  await kai.page.locator(".call-state", { hasText: "to the bell" }).waitFor({ timeout: 40_000 }).catch((e) => fail(kai, "the call doesn't say that somebody took it", e));
  say(noa.name, `took the other corner of #${fight} from the call, and the call says so`);
  await shot(kai, "taken-1440");

  if (kept.squad) {
    const p = kai.page;
    await p.goto(`${WEB}/squads/${kept.squad}/general`);
    // Posting the call has opened Kai's chat already.
    await p.locator(".writer textarea").waitFor({ timeout: 40_000 }).catch((e) => fail(kai, "the chat isn't open", e));
    await tap(kai, "Stickers and emoji");
    const star = p.getByRole("button", { name: /is a favourite$/ }).first();
    const name = (await star.getAttribute("aria-label"))!.replace(" is a favourite", "");
    if ((await star.getAttribute("aria-pressed")) !== "true") await star.click();
    await p.locator('section[aria-label="Favourites"]').getByRole("button", { name: `Send ${name}` }).waitFor({ timeout: 5_000 }).catch((e) => fail(kai, "a favourite isn't on top", e));
    await p.getByLabel("Find a sticker").fill(name);
    await p.locator('section[aria-label="Found"]').getByRole("button", { name: `Send ${name}` }).waitFor({ timeout: 5_000 }).catch((e) => fail(kai, "finding a sticker", e));
    await shot(kai, "stickers-1440");
    await tap(kai, "Emoji", true);
    await p.getByLabel("Find an emoji").fill("fire");
    await p.locator(".picker-emoji button").first().click({ timeout: 20_000 }).catch((e) => fail(kai, "finding an emoji", e));
    const text = p.locator(".writer textarea");
    const emoji = (await text.inputValue()).trim();
    const big = await p.locator(".msg .jumbo", { hasText: emoji }).count();
    await text.press("Enter");
    await p.waitForFunction(([e, n]) => [...document.querySelectorAll(".msg:not(.sending) .jumbo")].filter((x) => x.textContent?.includes(e as string)).length > Number(n), [emoji, big], { timeout: 20_000 }).catch((e) => fail(kai, "one emoji isn't big", e));
    say(kai.name, `found ${name} and made it a favourite; ${emoji} alone is shown big`);
  }
  console.log("CALLS OK");
} finally {
  await shut(browser);
}
