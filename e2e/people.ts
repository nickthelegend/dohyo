/**
 * Two people meet: one edits their profile, the other finds them, asks to follow a private profile, writes, gets an
 * answer, throws a challenge that only the other may take, and is blocked in the end. Every step is a tap in the real
 * pages; the accounts and the fight are on Stellar testnet, the rest on this game's own server.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/people.ts <out-dir> [--keep=<file> --part=meet | --keep=<file> --part=write: one half at a time]
 */
import { chromium } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { DESK, WEB, fail, kept, open, out, player, save, say, type, type Player } from "./players.ts";
import { shut } from "./shut.ts";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const wide = async (p: Player, what: string) => {
  const over = Number(await p.page.evaluate("document.documentElement.scrollWidth - innerWidth"));
  if (over > 0) throw new Error(`[${p.name}] ${what} is ${over} px too wide`);
};
const shot = async (p: Player, what: string) => {
  await p.page.waitForTimeout(700);
  await wide(p, what);
  await p.page.screenshot({ path: `${out}/people-${what}.png` });
};
const see = (p: Player, what: string, text: string | RegExp, ms = 30_000) =>
  p.page.getByText(text).first().waitFor({ timeout: ms }).then(() => say(p.name, what), (e) => fail(p, `${what}: "${text}" never showed`, e));
const tap = (p: Player, name: string | RegExp, role: "button" | "link" | "switch" | "menuitem" = "button", exact = false) =>
  p.page.getByRole(role, { name, exact }).first().click({ timeout: 40_000 }).catch((e) => fail(p, `no "${name}" to tap`, e));

const part = process.argv.find((a) => a.startsWith("--part="))?.slice(7);

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (part === "write" && !kept.pair) throw new Error("--part=write needs the file that --part=meet wrote: --keep=<file>");
    const n = part === "write" ? kept.pair! : Math.floor(Math.random() * 900) + 100;
    const [tom, aya] = await Promise.all([player(await browser.newContext(PHONE), `Tom ${n}`), browser.newContext({ viewport: DESK }).then((c) => player(c, `Aya ${n}`))]);
    if (part !== "write") {
      for (const p of [tom, aya]) noteScriptAccount(p.address, "pnpm demo");
      kept.pair = n;
      save();
      await tom.page.waitForTimeout(2_500);
      await meet(tom, aya, n);
    }
    if (part !== "meet") await write(tom, aya, n);
    console.log("ALL OK");
  } finally {
    await shut(browser);
  }
}

async function meet(tom: Player, aya: Player, n: number) {

  // --- Tom: a face, a few words, and nobody looks in without asking ---
  await tom.page.goto(`${WEB}/me`);
  await tap(tom, "Edit profile");
  await tap(tom, "Mimi");
  await tap(tom, "Colours 4");
  await tom.page.locator(".edit textarea").fill("Up on XLM since Monday.");
  await shot(tom, "edit");
  await tap(tom, "Save");
  await tom.page.locator(".edit").waitFor({ state: "detached", timeout: 40_000 }).catch((e) => fail(tom, "saving the profile", e));
  await see(tom, "has a few words on the profile", "Up on XLM since Monday.");
  await shot(tom, "me");
  await tom.page.goto(`${WEB}/settings`);
  await tap(tom, /Private profile/, "switch");
  await tom.page.waitForTimeout(1_500);
  if ((await tom.page.getByRole("switch", { name: /Private profile/ }).getAttribute("aria-checked")) !== "true") await fail(tom, "the private profile didn't stay on", new Error("off again"));
  await tap(tom, "People I follow");
  await shot(tom, "settings");
  await tom.page.goto(`${WEB}/home`);
  await tom.page.waitForTimeout(1_500);

  // --- Aya finds him and asks ---
  await aya.page.goto(`${WEB}/search`);
  await aya.page.getByRole("searchbox").fill(`tom ${n}`);
  await tap(aya, new RegExp(`Tom ${n}`), "link");
  await see(aya, "sees a private profile", "Follow to see their fights");
  await tap(aya, "Follow", "button", true);
  await see(aya, "asked to follow", "Requested");
  await shot(aya, "private");
  await see(tom, "hears of it on another page", "wants to follow you");
  await shot(tom, "news");
  await tom.page.locator(".news a").click();
  await tom.page.goto(`${WEB}/notices`);
  await tap(tom, "Accept");
  await see(tom, "let her follow", "follows you");
  await shot(tom, "notices");
  // Nobody has to load the page again: his yes opens it.
  await aya.page.getByRole("button", { name: "Following", exact: true }).waitFor({ timeout: 30_000 }).catch((e) => fail(aya, "his yes doesn't show on his page", e));
  await aya.page.getByText("Follow to see their fights").waitFor({ state: "detached", timeout: 10_000 }).catch((e) => fail(aya, "his fights stay hidden", e));
  say(aya.name, "sees his page now");

}

async function write(tom: Player, aya: Player, n: number) {
  // --- a letter, first as a request ---
  await aya.page.goto(`${WEB}/u/${tom.address}`);
  await tap(aya, "Message", "link", true);
  if (part === "write") await open(aya);
  await aya.page.locator(".writer textarea").waitFor({ timeout: 40_000 }).catch((e) => fail(aya, "no field to write in", e));
  await see(aya, "is told who can read this", "Our server can read these messages.");
  await type(aya, "hey, saw your XLM run");
  await tom.page.goto(`${WEB}/chats`);
  if (part === "write") await tap(tom, "Use passkey");
  await see(tom, "has a request", "Wants to write to you");
  await shot(tom, "requests");
  await tom.page.locator(".chat-row", { hasText: `Aya ${n}` }).click();
  await tap(tom, "Accept");
  await type(tom, "all luck. want to try me?");
  await see(aya, "has the answer", "all luck. want to try me?");
  await type(aya, "gladly");
  await see(aya, "sees that he read it", "Read");

  // --- a challenge only he can take ---
  await tap(aya, "Add something");
  await tap(aya, "Challenge", "menuitem");
  await aya.page.waitForTimeout(2_500);
  await shot(aya, "challenge");
  await tap(aya, `Challenge Tom ${n}`);
  await aya.page.locator(".cc").last().waitFor({ timeout: 120_000 }).catch((e) => fail(aya, "throwing the challenge", e));
  say(aya.name, "threw a challenge");
  await tom.page.locator(".cc").last().waitFor({ timeout: 40_000 }).catch((e) => fail(tom, "no challenge in the chat", e));
  await tom.page.locator(".cc").last().getByRole("button", { name: /Fight it/ }).click({ timeout: 40_000 }).catch((e) => fail(tom, "no way to take it", e));
  await aya.page.waitForFunction(`/to the bell|Starts in|bell/i.test([...document.querySelectorAll('.cc')].at(-1)?.innerText ?? '') && [...document.querySelectorAll('.cc')].at(-1).innerText.includes("Tom")`, undefined, { timeout: 120_000 }).catch((e) => fail(tom, "taking the challenge", e));
  say(tom.name, "took it");
  await shot(tom, "dm-390");
  await shot(aya, "dm-1440");
  await aya.page.goto(`${WEB}/u/${tom.address}`);
  await see(aya, "sees his fights", /^Fights$/);
  await shot(aya, "profile-1440");

  // --- enough ---
  await tap(tom, "More");
  await tap(tom, "Block", "button", true);
  await shot(tom, "block");
  await tap(tom, "Block", "button", true);
  await see(tom, "blocked her", /You blocked/);
  await aya.page.goto(`${WEB}/chats/${tom.address}`);
  const field = aya.page.locator(".writer textarea");
  await field.waitFor({ timeout: 40_000 }).catch((e) => fail(aya, "no field", e));
  await field.fill("still there?");
  await field.press("Enter");
  await see(aya, "can't write to him any more", "You can't write to them.");
  await tom.page.goto(`${WEB}/settings`);
  await tap(tom, "Unblock");
  await tom.page.getByRole("button", { name: "Unblock" }).waitFor({ state: "detached", timeout: 20_000 }).catch((e) => fail(tom, "unblocking", e));
  say(tom.name, "unblocked her");

  // --- one box for everything ---
  for (const [q, want] of [["bitc", "Bitcoin"], ["night", "Night Shift"]] as const) {
    await aya.page.goto(`${WEB}/search?q=${q}`);
    await see(aya, `finds ${want}`, want);
  }
  await shot(aya, "search");
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
