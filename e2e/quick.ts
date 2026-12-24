/**
 * Two quick bouts between two passkey wallets on testnet, each in its own browser, one on a phone and one on a desk:
 * from the pick to the payment. In the second one the opener closes the page in the middle and comes back. Every number
 * the pages show is held against the contract. Needs a page (DOHYO_WEB) and a server (DOHYO_SERVER); that server may be
 * one that finishes nothing, because the pages do it then.
 *   tsx e2e/quick.ts <folder for pictures> [--second=webkit] [--keep=<file>]
 *
 * With --bot it is one bout against a house bot instead, on a phone and on a desk. --bot=guest is for a server without
 * bots while a bot of its own waits for this player on testnet: only then the test tells the page that one is ready.
 */
import { chromium, webkit, type Browser, type Page } from "@playwright/test";
import { Agon, hasQuick, numberAt, server, statusOf, xlmBalance, type QuickBout } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "../scripts/lib.ts";
import { clearCorner, goButton, together } from "./quick-parts.ts";
import { DESK, WEB, out, player, say } from "./players.ts";
import { freeName } from "./names.ts";
import { softPasskey } from "./soft-passkey.ts";

const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const bot = process.argv.find((a) => a.startsWith("--bot"));
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const second = process.argv.includes("--second=webkit") ? "WebKit" : "Chrome";
if (!hasQuick()) throw new Error("There is no quick bout on testnet yet.");
const agon = new Agon();

interface Wallet {
  page: Page;
  size: "phone" | "desk";
  name: string;
  address: string;
}
let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  say(ok ? "ok" : "BAD", what);
};
/** Every screen on the way: one picture, nothing sideways, and none of the words that would promise more than luck. */
async function snap(w: Wallet, name: string) {
  await w.page.screenshot({ path: `${out}/${name}-${w.size}.png` });
  const [wide, text] = (await w.page.evaluate("[document.documentElement.scrollWidth - innerWidth, document.querySelector('main').innerText]")) as [number, string];
  const says = /season|rank|streak|points|tournament/i.exec(text)?.[0];
  if (wide > 0 || says) check(false, `${name}-${w.size}: ${wide > 0 ? `${wide}px too wide` : `says "${says}"`}`);
}
const stage = (w: Wallet, ...is: string[]) => w.page.locator(is.map((x) => `.stage.quick.is-${x}`).join(", ")).first();
const coin = (w: Wallet, c: string) => w.page.getByRole("group", { name: /coin$/i }).getByRole("button", { name: c, exact: true });

async function bout(a: Wallet, b: Wallet, coins: [string, string], k: number, leaves: boolean): Promise<QuickBout> {
  const before = await Promise.all([a, b].map((w) => xlmBalance(w.address)));
  await a.page.goto(`${WEB}/play/quick`);
  await coin(a, coins[0]).click();
  await a.page.getByRole("button", { name: "1 XLM each", exact: true }).click();
  await a.page.waitForFunction("Number(document.querySelector('[data-chart]')?.dataset.points) > 20", undefined, { timeout: 30_000 });
  await a.page.waitForTimeout(1_200);
  const seen = await together(a.page);
  check(seen.ok, `${a.size}: everything to pick with is on one screen: ${seen.says}`);
  await snap(a, `${k}1-pick`);
  // Kept for a friend: the quiet button where our bots are ready, and the big one where there are none.
  await a.page.getByRole("button", { name: /Challenge a friend/ }).click();
  await a.page.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+/, { timeout: 90_000 });
  const path = new URL(a.page.url()).pathname;
  const n = Number(path.split("/")[3]);
  await stage(a, "open").waitFor({ timeout: 30_000 });
  await a.page.locator("[data-ring=rest]").waitFor({ timeout: 30_000 });
  await a.page.waitForTimeout(2_500);
  await snap(a, `${k}2-waits`);
  check(await a.page.getByRole("button", { name: "Take it back" }).isVisible(), "the opener can take the stake back while nobody has come");

  await b.page.goto(WEB + path);
  await stage(b, "open").waitFor({ timeout: 40_000 });
  check(await coin(b, coins[0]).isDisabled(), `the rival can't take ${coins[0]} as well`);
  await coin(b, coins[1]).click();
  await b.page.waitForFunction(`document.querySelector('[data-chart="${coins[1]}"]')?.dataset.points > 20`, undefined, { timeout: 30_000 });
  await b.page.waitForTimeout(1_200);
  await snap(b, `${k}3-joins`);
  await b.page.getByRole("button", { name: /Fight for 1 XLM/ }).click();
  await Promise.all([a, b].map((w) => stage(w, "drawing").waitFor({ timeout: 90_000 })));
  const joined = await agon.quick.get(a.address, n);
  check(statusOf(joined.status) === "Matched", `bout ${n} of ${a.name} is matched on chain, its number is due ${numberAt(joined) - Number(joined.joined_at)} s after the join`);
  await b.page.waitForFunction("Number(document.querySelector('.drum')?.dataset.drum) > 100", undefined, { timeout: 15_000 }).catch(() => check(false, "the last day's lines didn't come"));
  await b.page.waitForTimeout(700);
  for (const w of [a, b]) {
    const text = (await w.page.evaluate("document.querySelector('main').innerText")) as string;
    check(text.includes("About half a minute") && !/\b\d+ ?(s|sec|seconds)\b/.test(text), `${w.size}: it says "About half a minute" and counts no seconds`);
    await snap(w, `${k}4-draws`);
  }
  if (leaves) await a.page.goto("about:blank");
  const here = leaves ? [b] : [a, b];
  await Promise.all(here.map((w) => w.page.locator(".reel[data-reel=whole]").waitFor({ timeout: 90_000 })));
  await b.page.waitForTimeout(400);
  const drawn = await agon.quick.get(a.address, n);
  for (const w of here) await snap(w, `${k}5-drawn`);
  // Nobody reads who won before the ring has shown it.
  const early = (await b.page.evaluate("document.querySelector('main').innerText")) as string;
  check(!/ wins\b|You win|You lose|paid out/.test(early.replace(/(Upper|Lower) line wins!?/g, "")), "the draw doesn't give the winner away");
  const reel = (await b.page.locator(".reel").getAttribute("aria-label")) ?? "";
  const day = (await b.page.evaluate(`new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(${Number(drawn.start_ts) * 1000})`)) as string;
  check(reel.includes(day) && reel.includes(drawn.rise ? "Rise" : "Fall"), `the reel says what the contract drew: ${reel}`);
  await Promise.all(here.map((w) => stage(w, "live").waitFor({ timeout: 15_000 })));
  await b.page.waitForTimeout(5_000);
  for (const w of here) await snap(w, `${k}6-minutes`);
  await Promise.all(here.map((w) => stage(w, "won", "even").waitFor({ timeout: 20_000 })));
  await b.page.waitForTimeout(3_600);
  for (const w of here) await snap(w, `${k}7-paid`);

  const st = statusOf(drawn.status);
  say("all", `${st}: ${coins[0]} ${Number(drawn.a_score) / 1e7}% against ${coins[1]} ${Number(drawn.b_score) / 1e7}%, ${drawn.rise ? "rise" : "fall"}, paid ${Number(drawn.over_at) - Number(drawn.joined_at)} s after the join`);
  if (leaves) {
    await a.page.goto(WEB + path);
    await a.page.locator(".reel").waitFor({ timeout: 40_000 });
    check(true, "whoever closed the page in the middle sees the draw when they come back");
    await stage(a, "won", "even").waitFor({ timeout: 40_000 });
    await a.page.waitForTimeout(3_600);
    await snap(a, `${k}8-back`);
    await a.page.reload();
    await stage(a, "won", "even").waitFor({ timeout: 40_000 });
    check(true, "and only once: after that the page opens with the result");
  }
  for (const w of [a, b]) {
    // After a reload your account comes back a moment after the page does.
    await w.page.locator(".st-clock", { hasText: /^(You |Dead)/ }).waitFor({ timeout: 15_000 }).catch(() => undefined);
    const head = await w.page.locator(".st-clock").innerText();
    check(head === (st === "Even" ? "Dead heat" : drawn.winner === w.address ? "You win" : "You lose"), `${w.size}: ${head}`);
    if (st === "Won") {
      const why = await w.page.locator(".stage .st-way").innerText();
      const [won, out] = await Promise.all([".race-end.took", ".race-end.lost"].map((x) => w.page.locator(x).boundingBox()));
      check(why.includes(drawn.rise ? "Upper line won" : "Lower line won") && !!won && !!out && (drawn.rise ? won.y < out.y : won.y > out.y), `${w.size}: "${why}", and the line marked as the winner's is the ${drawn.rise ? "upper" : "lower"} one`);
    }
    const link = (await w.page.locator("a.st-paid").getAttribute("href", { timeout: 20_000 }).catch(() => null)) ?? "";
    const tx = await server.getTransaction(link.split("/").at(-1) ?? "").catch(() => null);
    check(tx?.status === "SUCCESS", `${w.size}: the payment's link leads to a transaction that went through, ${link.split("/").at(-1)?.slice(0, 8)}…`);
  }
  const after = await Promise.all([a, b].map((w) => xlmBalance(w.address)));
  const won = [a, b].map((_, i) => Number(after[i] - before[i]) / 1e7);
  const due = st === "Even" ? [0, 0] : drawn.winner === a.address ? [1, -1] : [-1, 1];
  check(won.join() === due.join(), `the money moved: ${a.name} ${won[0]} XLM, ${b.name} ${won[1]} XLM`);
  return drawn;
}

/** One bout against a house bot, which nobody asks for: it comes by itself. */
async function botBout(w: Wallet, coinOf: string, k: string) {
  const before = await xlmBalance(w.address);
  await w.page.goto(`${WEB}/play/quick`);
  await coin(w, coinOf).click();
  await w.page.getByRole("button", { name: "1 XLM each", exact: true }).click();
  const go = goButton(w.page);
  await go.filter({ hasText: /^\s*Fight/ }).waitFor({ timeout: 40_000 });
  check(await w.page.getByRole("button", { name: "Challenge a friend" }).isVisible(), `${w.size}: one button fights at once, the quieter one is for a friend`);
  await w.page.waitForFunction(`document.querySelector('[data-chart="${coinOf}"]')?.dataset.points > 20`, undefined, { timeout: 30_000 });
  await w.page.waitForTimeout(1_200);
  const seen = await together(w.page);
  check(seen.ok, `${w.size}: everything to pick with is on one screen: ${seen.says}`);
  await snap(w, `${k}1-pick`);
  await go.click();
  await w.page.waitForURL(/\/quick\/C[A-Z2-7]{55}\/\d+$/, { timeout: 90_000 });
  const n = Number(new URL(w.page.url()).pathname.split("/")[3]);
  await stage(w, "open", "drawing").waitFor({ timeout: 40_000 });
  await snap(w, `${k}2-waits`);
  await stage(w, "drawing").waitFor({ timeout: 90_000 });
  await w.page.waitForTimeout(1_500);
  await w.page.locator(".stage .chip-tag.house").first().waitFor({ timeout: 6_000 }).catch(() => undefined);
  const tagged = async (when: string) => check(/\bBot\b/.test(await w.page.locator(".stage").innerText()), `${w.size}: the rival is marked "Bot" ${when}`);
  await tagged("while the light runs");
  await snap(w, `${k}3-draws`);
  await w.page.locator(".reel[data-reel=whole]").waitFor({ timeout: 90_000 });
  await tagged("at the draw");
  await stage(w, "live").waitFor({ timeout: 15_000 });
  await w.page.waitForTimeout(4_000);
  await tagged("while the minutes run");
  await snap(w, `${k}4-minutes`);
  await stage(w, "won", "even").waitFor({ timeout: 120_000 });
  await w.page.waitForTimeout(3_600);
  await tagged("at the end");
  await snap(w, `${k}5-paid`);
  const b = await agon.quick.get(w.address, n);
  const st = statusOf(b.status);
  const got = Number((await xlmBalance(w.address)) - before) / 1e7;
  check(got === (st === "Even" ? 0 : b.winner === w.address ? 1 : -1), `${w.size}: ${st}, ${got} XLM, paid ${Number(b.over_at) - Number(b.joined_at)} s after the bot joined`);
}

/** A new account through the app's own sheet, with a passkey kept by the test: WebKit has no authenticator of its own for tests. */
async function newcomer(browser: Browser, name: string): Promise<Omit<Wallet, "size">> {
  const page = await (await browser.newContext({ viewport: DESK })).newPage();
  page.on("pageerror", (e) => say(name, `pageerror ${e.message}`));
  await softPasskey(page);
  const called = await freeName(WEB, name);
  await page.goto(`${WEB}/me`);
  await page.getByRole("button", { name: "Pick your name" }).click();
  await page.getByLabel("Fighter name").first().fill(called);
  await page.getByRole("button", { name: /Create my passkey account/ }).first().click();
  await page.waitForFunction("Object.values(localStorage).some((v) => /Funded /.test(v))", undefined, { timeout: 180_000 });
  const address = (await page.evaluate("Object.keys(localStorage).find((k) => k.startsWith('agon:activity:C')).slice(14)")) as string;
  say(called, `account ${address}`);
  return { page, name: called, address };
}

const browsers: Browser[] = [];
let failed: unknown;
const all: Wallet[] = [];
try {
  const chrome = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
  browsers.push(chrome);
  const quiet = "try{localStorage.setItem('dohyo:tour','1')}catch{}";
  const phone = await chrome.newContext(PHONE);
  await phone.addInitScript(quiet);
  const mio = await player(phone, "Mio");
  all.push({ ...mio, size: "phone" });
  if (second === "WebKit") {
    const safari = await webkit.launch();
    browsers.push(safari);
    all.push({ ...(await newcomer(safari, "Toma")), size: "desk" });
    await all[1].page.addInitScript(quiet);
  } else {
    const desk = await chrome.newContext({ viewport: DESK });
    await desk.addInitScript(quiet);
    all.push({ ...(await player(desk, "Toma")), size: "desk" });
  }
  // Marked before anybody sees them.
  for (const w of all) noteScriptAccount(w.address, "pnpm demo");
  for (const w of all) await clearCorner(w.page, w.address);
  if (bot) {
    if (bot === "--bot=guest")
      for (const w of all)
        await w.page.route(/\/house$/, async (r) => {
          const got = await r.fetch();
          await r.fulfill({ response: got, json: { ...(await got.json()), ready: true } });
        });
    for (const [i, w] of all.entries()) if (!only || only === w.size) await botBout(w, i ? "ETH" : "SOL", `bot-${i + 1}`);
  } else {
    await bout(all[0], all[1], ["SOL", "BTC"], 1, false);
    await bout(all[1], all[0], ["XLM", "ETH"], 2, true);
  }
} catch (e) {
  failed = e;
  console.error((e as Error).message.slice(0, 1500));
  for (const w of all) await w.page.screenshot({ path: `${out}/failed-${w.size}.png` }).catch(() => undefined);
} finally {
  await Promise.all(browsers.map((b) => b.close().catch(() => undefined)));
}
console.log(failed || bad ? `FAILED (${bad} bad)` : bot ? "all of it holds, against a bot" : `all of it holds, Chrome and ${second}`);
process.exit(failed || bad ? 1 : 0);
