/**
 * Live bouts on testnet, in two browsers at once, one the size of a phone and one of a desk: from the pick to the
 * payment, with every number the pages show held against the contract. Needs a page (DOHYO_WEB) and a server
 * (DOHYO_SERVER) that signs or copies the prices.
 *   tsx e2e/live.ts <folder for pictures> [--keep=<file>]   two passkey wallets, one through the other's link
 *   tsx e2e/live.ts <folder for pictures> --bot             each against a house bot, with the page's own test key
 */
import { chromium, type Page } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, LIVE, TESTNET, checkBout, hasLive, scoresOf, server, statusOf, xlmBalance, type LiveBout } from "../packages/sdk/dist/index.js";
import { keepAccount } from "../scripts/accounts.ts";
import { noteScriptAccount } from "../scripts/lib.ts";
import { PHONE, clearCorner, coinButton, goButton, stage, together } from "./live-parts.ts";
import { DESK, WEB, out, player, say } from "./players.ts";

const bot = process.argv.includes("--bot");
if (!hasLive()) throw new Error("There is no Live bout on testnet yet.");
const agon = new Agon();
interface Seat {
  page: Page;
  size: "phone" | "desk";
}
let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  say(ok ? "ok" : "BAD", what);
};
const main = async (p: Page) => ((await p.evaluate("document.querySelector('main').innerText")) as string).replace(/\s+/g, " ");
/** Every screen on the way: one picture, nothing sideways, and nothing that speaks of luck or a draw. */
async function snap(w: Seat, name: string) {
  await w.page.screenshot({ path: `${out}/${name}-${w.size}.png` });
  const wide = (await w.page.evaluate("document.documentElement.scrollWidth - innerWidth")) as number;
  const says = /\b(luck|random|draws?|drawn|drand)\b/i.exec(await main(w.page))?.[0];
  if (wide > 0 || says) check(false, `${name}-${w.size}: ${wide > 0 ? `${wide}px too wide` : `says "${says}"`}`);
}
const percents = (p: Page) => p.evaluate("[...document.querySelectorAll('.race-end b')].map((x) => x.textContent)") as Promise<string[]>;
const pct = (v: number) => `${Number(Math.abs(v).toFixed(3)) === 0 ? "" : v > 0 ? "+" : "−"}${Math.abs(v).toFixed(3)}%`;

/** From the moment both picks are on testnet, for everybody who looks at it. */
async function race(all: Seat[], opener: string, n: number, k: string): Promise<LiveBout> {
  await Promise.all(all.map((w) => stage(w.page, "ready", "live").waitFor({ timeout: 90_000 })));
  await all[0].page.waitForTimeout(1_500);
  for (const w of all) await snap(w, `${k}-4-ready`);
  const matched = await agon.live.get(opener, n);
  check(Number(matched.start_ts) > Number(matched.joined_at) && matched.a_coin !== matched.b_coin, `bout ${n}: ${matched.a_coin} against ${matched.b_coin}, both picks locked ${Number(matched.start_ts) - Number(matched.joined_at)} s before the first price`);
  await Promise.all(all.map((w) => stage(w.page, "live").waitFor({ timeout: 40_000 })));
  const seen = all.map(() => new Set<string>());
  for (let i = 0; i < 9; i++) {
    await all[0].page.waitForTimeout(5_000);
    for (const [j, w] of all.entries()) seen[j].add((await percents(w.page)).join(" "));
    if (i === 2 || i === 7) for (const w of all) await snap(w, `${k}-5-live-${i === 2 ? "a" : "b"}`);
  }
  for (const [j, w] of all.entries()) check(seen[j].size >= 4, `${w.size}: the two percentages moved with the prices, ${seen[j].size} different pairs in 9 looks`);
  await Promise.all(all.map((w) => stage(w.page, "paying", "won", "even").waitFor({ timeout: 40_000 })));
  for (const w of all) await snap(w, `${k}-6-time`);
  await Promise.all(all.map((w) => stage(w.page, "won", "even").waitFor({ timeout: 60_000 })));
  await all[0].page.waitForTimeout(3_600);
  for (const w of all) await snap(w, `${k}-7-paid`);
  const b = await agon.live.get(opener, n);
  const st = statusOf(b.status);
  const score = scoresOf(b.seen)!;
  check(checkBout(b).ok === true, `${st}: ${b.a_coin} ${pct(Number(score.a) / 1e7)} against ${b.b_coin} ${pct(Number(score.b) / 1e7)}, worked out again from ${b.seen.map((s) => s.name).join(", ")}; paid ${Number(b.over_at) - Number(b.end_ts)} s after the end, ${Number(b.over_at) - Number(b.opened_at)} s after the opening`);
  for (const w of all) {
    const shown = (await percents(w.page)).sort();
    check(shown.join() === [pct(Number(b.a_score) / 1e7), pct(Number(b.b_score) / 1e7)].sort().join(), `${w.size}: the lines end on the contract's scores, ${shown.join(" and ")}`);
    const link = (await w.page.locator("a.st-paid").getAttribute("href", { timeout: 30_000 }).catch(() => null)) ?? "";
    const tx = await server.getTransaction(link.split("/").at(-1) ?? "").catch(() => null);
    check(tx?.status === "SUCCESS", `${w.size}: the payment's link leads to a transaction that went through: ${link}`);
  }
  return b;
}
async function details(w: Seat, k: string) {
  await w.page.getByRole("button", { name: "Details", exact: true }).click();
  await w.page.getByRole("button", { name: "Check it yourself" }).click();
  await w.page.locator('.bout-check[data-check="true"]').waitFor({ timeout: 30_000 }).then(() => check(true, `${w.size}: "Check it yourself" reads testnet and agrees`), () => check(false, `${w.size}: the check doesn't agree`));
  await w.page.waitForTimeout(500);
  await snap(w, `${k}-8-details`);
}

/** Two players, one through the other's link. */
async function friends(a: Seat & { address: string; name: string }, b: Seat & { address: string; name: string }, coins: [string, string]) {
  const before = await Promise.all([a, b].map((w) => xlmBalance(w.address)));
  await a.page.goto(`${WEB}/play/live`);
  await coinButton(a.page, coins[0]).click();
  await a.page.getByRole("button", { name: "1 XLM each", exact: true }).click();
  await a.page.getByRole("button", { name: /Challenge a friend/ }).click();
  await a.page.waitForURL(/\/live\/C[A-Z2-7]{55}\/\d+\?friend/, { timeout: 90_000 });
  const path = new URL(a.page.url()).pathname;
  const n = Number(path.split("/")[3]);
  await stage(a.page, "open").waitFor({ timeout: 30_000 });
  await a.page.waitForTimeout(6_000);
  check((await stage(a.page, "open").count()) > 0 && (await a.page.getByRole("button", { name: "Copy link" }).isVisible()), "a bout for a friend stays open, and no bot takes it");
  await snap(a, "friend-1-waits");
  await b.page.goto(WEB + path);
  await stage(b.page, "open").waitFor({ timeout: 40_000 });
  check(await coinButton(b.page, coins[0]).isDisabled(), `the friend can't pick ${coins[0]} as well`);
  await coinButton(b.page, coins[1]).click();
  await b.page.waitForTimeout(2_500);
  await snap(b, "friend-2-joins");
  await b.page.getByRole("button", { name: /Fight for 1 XLM/ }).click();
  const done = await race([a, b], a.address, n, "friend");
  const moved = (await Promise.all([a, b].map((w) => xlmBalance(w.address)))).map((x, i) => Number(x - before[i]) / 1e7);
  const due = statusOf(done.status) === "Even" ? [0, 0] : done.winner === a.address ? [1, -1] : [-1, 1];
  check(moved.join() === due.join(), `the money moved: ${a.name} ${moved[0]} XLM, ${b.name} ${moved[1]} XLM`);
  await details(b, "friend");
  say("all", `bout ${a.address}:${n}`);
}

/** Against a bot, without an account: one tap, and what the bot picks is on the screen before its stake is. */
async function againstBot(w: Seat, coin: string) {
  const k = `bot-${coin}`;
  let guest = "";
  await w.page.route(`${TESTNET.friendbot}/**`, async (route) => {
    const secret = (await w.page.evaluate("sessionStorage.getItem('dohyo:quick:test-key')")) as string | null;
    if (secret) (guest = Keypair.fromSecret(secret).publicKey()), keepAccount(guest, { secret }, "Ours · browser Live test");
    await route.continue();
  });
  await w.page.goto(`${WEB}/play/live`);
  await coinButton(w.page, coin).click();
  await w.page.waitForFunction(`document.querySelector('[data-chart="${coin}"]')?.dataset.points > 5`, undefined, { timeout: 40_000 });
  await goButton(w.page).filter({ hasText: /^\s*Fight/ }).waitFor({ timeout: 40_000 });
  await w.page.waitForTimeout(1_200);
  const seen = await together(w.page);
  check(seen.ok, `${w.size}: everything to pick with is on one screen: ${seen.says}`);
  await snap(w, `${k}-1-pick`);
  const pressed = Date.now();
  await goButton(w.page).click();
  await w.page.waitForURL(/\/live\/G[A-Z2-7]{55}\/\d+$/, { timeout: 90_000 });
  const n = Number(new URL(w.page.url()).pathname.split("/")[3]);
  // A picture in the middle of the change from one page to the next would hold that change up in this browser.
  await stage(w.page, "open", "picked", "ready").waitFor({ timeout: 30_000 });
  const says = (await w.page.waitForFunction("[...document.querySelectorAll('.stage .st-mid')].map((x) => x.innerText).find((t) => / picks /.test(t))", undefined, { timeout: 40_000, polling: 100 }).then((h) => h.jsonValue(), () => "")) as string;
  const early = says ? statusOf((await agon.live.get(guest, n)).status) : "";
  await snap(w, `${k}-3-picks`);
  check(/^\w+ picks [A-Z]+/.test(says), `${w.size}: the screen says "${says.replace(/\n/g, " / ")}", ${((Date.now() - pressed) / 1000).toFixed(0)} s after the press (on testnet it is ${early})`);
  const b = await race([w], guest, n, k);
  check(/\bBot\b/.test(await w.page.locator(".stage").innerText()), `${w.size}: the rival is marked "Bot"`);
  say(w.size, `from the press to the payment on the screen: ${((Date.now() - pressed) / 1000).toFixed(0)} s, ${b.winner === guest ? "won" : "lost"}`);
  check(new RegExp(b.winner === guest ? "You win" : b.winner ? "You lose" : "Dead heat").test(await main(w.page)), `${w.size}: the page says how it went for you`);
  await details(w, k);
  say("all", `bout ${guest}:${n}`);
}

const chrome = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
const seats: Seat[] = [];
let failed: unknown;
try {
  const enter = async (size: Seat["size"]) => {
    const context = await chrome.newContext(size === "phone" ? PHONE : { viewport: DESK });
    await context.addInitScript("try{localStorage.setItem('dohyo:tour','1')}catch{}");
    return context;
  };
  if (bot) {
    for (const size of ["phone", "desk"] as const) {
      const page = await (await enter(size)).newPage();
      page.on("pageerror", (e) => check(false, `${size}: ${e.message}`));
      seats.push({ page, size });
    }
    const done = await Promise.allSettled(seats.map((w, i) => againstBot(w, ["XLM", "SOL"][i])));
    for (const d of done) if (d.status === "rejected") throw d.reason;
  } else {
    const all = [] as (Seat & { address: string; name: string })[];
    for (const [size, name] of [["phone", "Mio"], ["desk", "Toma"]] as const) all.push({ ...(await player(await enter(size), name)), size });
    seats.push(...all);
    for (const w of all) noteScriptAccount(w.address, "pnpm demo");
    for (const w of all) await clearCorner(w.page, w.address);
    await friends(all[0], all[1], ["ETH", "XRP"]);
  }
} catch (e) {
  failed = e;
  console.error((e as Error).message.slice(0, 1500));
  for (const w of seats) await w.page.screenshot({ path: `${out}/failed-${w.size}.png` }).catch(() => undefined);
} finally {
  await chrome.close().catch(() => undefined);
}
console.log(failed || bad ? `FAILED (${bad} bad)` : `all of it holds, ${LIVE.length} seconds each`);
process.exit(failed || bad ? 1 : 0);
