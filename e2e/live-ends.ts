/**
 * The other ends of a Live bout, on a phone and on a desk. With a real passkey wallet on testnet: the stake taken back
 * after the page was closed, an approval refused, and too little XLM. And what testnet can't be made to give at will, on
 * a real bout with single fields changed in this browser (e2e/pretend.ts): a dead heat, a late price, a stream that
 * breaks off, no prices at all, and the two ways both stakes go back. And a bout of the first quick contract.
 *   tsx e2e/live-ends.ts <folder for pictures> [--only=phone|desk] [--part=pick|wallet|changed|past] [--keep=<file>]
 */
import { chromium, type BrowserContext, type Page, type Route } from "@playwright/test";
import { Agon, hasLive, statusOf, xlmBalance } from "../packages/sdk/dist/index.js";
import { noteScriptAccount } from "../scripts/lib.ts";
import { PHONE, clearCorner, goButton, stage, together } from "./live-parts.ts";
import { DESK, WEB, out, player, say } from "./players.ts";
import { field, pretend, type Pretence } from "./pretend.ts";

/** Fought and paid on testnet on January 1: XLM against DOT, for 2 XLM each. */
const REAL = { opener: "GAD2BTTIJZTMYSFYFUDOAGAVHAVYRCMYZBV5YOOLRS4NH4RNZTJTV6YT", n: 1 };
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
const part = process.argv.find((a) => a.startsWith("--part="))?.slice(7);
if (!hasLive()) throw new Error("There is no Live bout on testnet yet.");
const agon = new Agon();
const real = await agon.live.get(REAL.opener, REAL.n);

let bad = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) bad++;
  say(ok ? "ok" : "BAD", what);
};
const main = async (p: Page) => (await p.evaluate("document.querySelector('main').innerText")) as string;
async function shot(p: Page, size: string, name: string) {
  await p.screenshot({ path: `${out}/${name}-${size}.png` });
  const wide = (await p.evaluate("document.documentElement.scrollWidth - innerWidth")) as number;
  if (wide > 0) check(false, `${name}-${size} is ${wide}px too wide`);
}
/** One page at a time, on the real bout, with what is changed about it. */
async function seen(ctx: BrowserContext, size: string, name: string, p: Pretence, f: (page: Page) => Promise<void>) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => check(false, `${name}-${size}: ${e.message}`));
  await pretend(page, p);
  await page.goto(`${WEB}/live/${REAL.opener}/${REAL.n}`);
  await f(page).catch(async (e) => {
    check(false, `${name}-${size}: ${(e as Error).message.slice(0, 300)}`);
    await page.screenshot({ path: `${out}/failed-${name}-${size}.png` });
  });
  await page.close();
}
async function changed(ctx: BrowserContext, size: string) {
  await seen(ctx, size, "dead-heat", { bout: () => ({ status: field.status("Even"), winner: field.none(), b_score: field.i128(real.a_score) }) }, async (p) => {
    await stage(p, "even").waitFor({ timeout: 40_000 });
    await p.waitForTimeout(3_000);
    const t = await main(p);
    check(/Dead heat/.test(t) && /Both stakes went back/.test(t) && !/ wins\b/.test(t), `${size}: a dead heat has no winner, and both stakes went back`);
    await shot(p, size, "dead-heat");
  });
  for (const [status, why] of [
    ["NoPrice", "Two exchanges had no price"],
    ["TooLate", "The prices never came"],
  ] as const)
    await seen(ctx, size, status, { bout: () => ({ winner: field.none(), status: field.status(status) }) }, async (p) => {
      await p.getByRole("heading", { name: "Both stakes returned" }).waitFor({ timeout: 40_000 });
      await p.waitForTimeout(2_500);
      check((await main(p)).includes(why), `${size}: ${status} says "${why}"`);
      await shot(p, size, `back-${status}`);
    });

  // The 60 seconds are over, and nobody has the signed prices of its two ends: the page says so, and until when it asks.
  const ago = (s: number) => field.u64(Math.floor((Date.now() / 1000 - s) / 2) * 2);
  const over = { winner: field.none(), status: field.status("Matched"), over_at: field.u64(0), joined_at: ago(92), start_ts: ago(80), end_ts: ago(20) };
  const noTicks = (r: Route) => r.fulfill({ json: { ticks: [] }, headers: { "Access-Control-Allow-Origin": "*" } });
  await ctx.route(/\/live\/ticks\?/, noTicks);
  await seen(ctx, size, "late-price", { bout: () => over }, async (p) => {
    await p.getByText("A price is late").waitFor({ timeout: 40_000 });
    await p.waitForTimeout(1_500);
    const t = await main(p);
    check(/Asked again by itself/.test(t) && /No price by \d\d:\d\d\? Both stakes go back/.test(t), `${size}: a late price is asked again, and it says until when`);
    check(!/error|failed|wrong|sorry/i.test(t) && !(await p.locator(".toast, .err").count()), `${size}: waiting for a price isn't shown as a mistake`);
    await shot(p, size, "late-price");
  });
  // In the middle of the race the stream breaks off.
  await ctx.route(/\/live\/ticks\/stream/, (r) => r.abort());
  const running = { ...over, joined_at: ago(30), start_ts: ago(18), end_ts: ago(-42) };
  await seen(ctx, size, "no-stream", { bout: () => running }, async (p) => {
    await p.getByText("Prices are late").waitFor({ timeout: 40_000 });
    check((await stage(p, "live").count()) > 0, `${size}: without the stream the race says that its prices are late, and goes on`);
    await shot(p, size, "no-stream");
  });
  await ctx.unroute(/\/live\/ticks\/stream/);
  await ctx.unroute(/\/live\/ticks\?/, noTicks);
  const none = await ctx.newPage();
  await none.goto(`${WEB}/live/${REAL.opener}/999`);
  await none.getByText("There is no such bout.").waitFor({ timeout: 40_000 });
  await shot(none, size, "no-such-bout");
  // No exchange has a price: nobody could win, so nothing is offered.
  await none.route(/(?<!\/play)\/live$/, async (r) => {
    const got = await r.fetch();
    await r.fulfill({ response: got, json: { ...(await got.json()), ready: false, coins: [] } });
  });
  await none.goto(`${WEB}/play/live`);
  await none.getByText("Live prices are down. Trying again.").waitFor({ timeout: 40_000 });
  check(!(await goButton(none).count()), `${size}: without live prices there is no button to fight`);
  await none.waitForTimeout(1_200);
  await shot(none, size, "prices-down");
  await none.close();
}

/** A bout of the first quick contract still opens, with its payment, and speaks of no draw. */
async function past(ctx: BrowserContext, size: string) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => check(false, `past-${size}: ${e.message}`));
  await p.goto(`${WEB}/quick/GDWIWMI6BXVVOVBL6673OTNH34GR5ZHGFSUYDKQQND5VUK4A3OBBGQBE/1`);
  await stage(p, "won").waitFor({ timeout: 40_000 });
  await p.waitForTimeout(3_500);
  const t = await main(p);
  check(/ wins/.test(t) && !/luck|random|draw|drand/i.test(t) && (await p.getByRole("link", { name: "Fight live" }).isVisible()), `${size}: an old quick bout shows who won, and the way to a Live one`);
  await shot(p, size, "past-bout");
  await p.goto(`${WEB}/play/quick`);
  await p.waitForURL(/\/play\/live$/, { timeout: 20_000 });
  check(true, `${size}: /play/quick leads to /play/live`);
  await p.close();
}

/** The pick screen as everybody gets it where our bots are ready: on this phone, and on a low one. */
async function pick(ctx: BrowserContext, size: string) {
  const p = await ctx.newPage();
  await p.route(/\/house$/, async (r) => {
    const got = await r.fetch();
    await r.fulfill({ response: got, json: { ...(await got.json()), ready: true } });
  });
  for (const [w, h] of size === "phone" ? [[390, 844], [375, 667]] : [[1440, 900]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.goto(`${WEB}/play/live`);
    await goButton(p).filter({ hasText: /^\s*Fight/ }).waitFor({ timeout: 40_000 });
    await p.waitForFunction("Number(document.querySelector('[data-chart]')?.dataset.points) > 20", undefined, { timeout: 30_000 });
    await p.waitForTimeout(1_000);
    const seen = await together(p);
    check(seen.ok, `${w}x${h}: everything to pick with is on one screen: ${seen.says}`);
    await shot(p, `${w}x${h}`, "pick");
  }
  await p.close();
}

/** With a wallet that really pays. */
async function wallet(ctx: BrowserContext, size: string) {
  const w = await player(ctx, "Mio");
  noteScriptAccount(w.address, "pnpm demo");
  const p = w.page;
  const go = goButton(p);
  await clearCorner(p, w.address);
  // A person who declines gets exactly this error from the browser.
  await p.goto(`${WEB}/play/live`);
  await p.getByRole("button", { name: "SOL", exact: true }).click();
  await p.getByRole("button", { name: "2 XLM each", exact: true }).click();
  await p.evaluate("(window.kept = navigator.credentials.get, navigator.credentials.get = () => Promise.reject(new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError')))");
  const before = await xlmBalance(w.address);
  await go.click();
  // The network's fee is shown there first.
  await p.locator(".toast", { hasText: "cancelled" }).waitFor({ timeout: 60_000 });
  await p.waitForTimeout(500);
  check(/cancelled/.test(await p.locator(".toast").innerText()), `${size}: a refused approval says so: "${(await p.locator(".toast").innerText()).replace(/\s+/g, " ")}"`);
  check((await go.isEnabled()) && p.url().endsWith("/play/live") && (await xlmBalance(w.address)) === before, `${size}: nothing was paid, and the same button is there again`);
  await shot(p, size, "refused");
  await p.evaluate("(navigator.credentials.get = window.kept, 0)");
  // For a friend, so that no bot comes.
  await p.getByRole("button", { name: /Challenge a friend/ }).click();
  await p.waitForURL(/\/live\/C/, { timeout: 90_000 });
  const n = Number(new URL(p.url()).pathname.split("/")[3]);
  const held = await xlmBalance(w.address);
  check(before - held === 20_000_000n, `${size}: the second try pays the stake of 2 XLM`);

  // Closed and opened again: the pick screen has the way back.
  await p.goto("about:blank");
  await p.goto(`${WEB}/play/live`);
  await p.getByRole("link", { name: "Back to your bout" }).waitFor({ timeout: 40_000 });
  await p.waitForTimeout(1_500);
  await shot(p, size, "yours-is-open");
  await p.getByRole("link", { name: "Back to your bout" }).click();
  await p.getByRole("button", { name: "Take it back" }).click({ timeout: 40_000 });
  await p.getByRole("heading", { name: "Stake returned" }).waitFor({ timeout: 60_000 });
  await p.waitForTimeout(1_500);
  const b = await agon.live.get(w.address, n);
  check(statusOf(b.status) === "TakenBack" && (await xlmBalance(w.address)) === before, `${size}: no rival came, and the whole stake is back`);
  // The way back in and the way to another coin stand in one row.
  const [again, change] = await Promise.all([p.getByRole("button", { name: "Again" }), p.getByRole("link", { name: "Change" })].map((x) => x.boundingBox()));
  check(!!again && !!change && Math.abs(again.y + again.height / 2 - change.y - change.height / 2) < 4, `${size}: "Again" and "Change" side by side`);
  await shot(p, size, "taken-back");

  let poor = true;
  await pretend(p, { balance: () => (poor ? 4_000_000n : null) });
  await p.goto(`${WEB}/play/live`);
  const more = p.getByRole("button", { name: /Get test XLM/ });
  await more.waitFor({ timeout: 40_000 });
  await p.waitForTimeout(1_200);
  check(/You have 0\.40/.test(await more.innerText()) && !(await go.count()), `${size}: too little XLM: the button gets some, and says what is there`);
  check(/^0\.40\s*XLM$/.test((await p.locator("a.pill").innerText()).trim()), `${size}: and the balance above doesn't round it to nothing`);
  await shot(p, size, "too-little");
  poor = false;
  await more.click();
  await go.waitFor({ timeout: 90_000 });
  check((await xlmBalance(w.address)) > before, `${size}: and then the stake is there`);
}

const chrome = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
try {
  for (const [size, how] of [
    ["phone", PHONE],
    ["desk", { viewport: DESK }],
  ] as const) {
    if (only && only !== size) continue;
    const ctx = await chrome.newContext(how);
    await ctx.addInitScript("try{localStorage.setItem('dohyo:tour','1')}catch{}");
    for (const [name, run] of Object.entries({ pick, changed, past, wallet })) if (!part || part === name) await run(ctx, size);
    await ctx.close();
  }
} catch (e) {
  bad++;
  console.error((e as Error).message.slice(0, 1500));
  for (const c of chrome.contexts()) for (const [i, p] of c.pages().entries()) await p.screenshot({ path: `${out}/failed-${i}.png` }).catch(() => undefined);
} finally {
  await chrome.close();
}
console.log(bad ? `FAILED (${bad} bad)` : "all of it holds");
process.exit(bad ? 1 : 0);
