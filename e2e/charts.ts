/**
 * No Up or Down without that coin's live chart on the same screen. Opens every screen with such a picker, on a phone
 * and on a desk, and fails if the chart isn't in view without scrolling, has no data, or shows a price older than a
 * minute. It reads the real Reflector and the real exchange, and a real fight on testnet. It also holds the lists of
 * coins against the server's measurement: what would mostly tie is greyed, and everything else can be picked.
 *
 *   npx tsx e2e/charts.ts <out-dir> [--keep=<the file e2e/talk.ts wrote>]
 *     [--visitors | --members: only what a visitor sees, or only what is behind an account] [--size=phone | --size=low | --size=desk]
 *
 * With --keep it also opens the pickers behind an account: taking an open corner, a challenge in a squad's chat, the
 * vault's fight, calling a squad out, and a seat in a royale. Without it, it says that those weren't looked at.
 */
import { chromium, type Browser, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { Agon, JOIN_LEAD, closesAt, hasQuick, moves, statusOf, type Still } from "../packages/sdk/src/index.ts";
import { WEB, kept, open, out, player, say } from "./players.ts";
import { shut } from "./shut.ts";

const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  // The same phone with its browser's bars. Only when asked for.
  { name: "low", viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "desk", viewport: { width: 1440, height: 900 } },
].filter((s) => (process.argv.some((a) => a.startsWith("--size=")) ? process.argv.includes(`--size=${s.name}`) : s.name !== "low"));
const agon = new Agon();
let bad = 0;
let good = 0;

/** What the person sees right now: the open sheet if there is one, else the page. A string, so no build step touches it. */
const LOOK = `(() => {
  const host = [...document.querySelectorAll(".sheet-host[data-open]")].pop();
  const root = host ?? document;
  const c = root.querySelector("[data-chart]");
  const pick = root.querySelector("[aria-label=Direction]");
  const seen = (e) => {
    if (!e) return "missing";
    const r = e.getBoundingClientRect();
    if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return "outside the screen: " + [r.left, r.top, r.right, r.bottom].map(Math.round).join(" ");
    for (const [x, y] of [[0.5, 0.06], [0.5, 0.5], [0.5, 0.94], [0.06, 0.5]]) {
      const hit = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
      if (hit && !e.contains(hit) && !hit.contains(e)) return "covered by " + (hit.className?.baseVal ?? hit.className ?? hit.tagName);
    }
    return "";
  };
  // Words that run off the side. A clipped box hides them from every other measure; a row that scrolls may have some.
  const cut = (root) => [...root.querySelectorAll("*")].filter((e) => {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.closest("svg") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = e.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight || (r.left > -1 && r.right < innerWidth + 1)) return false;
    for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return false;
    return true;
  }).map((e) => e.textContent.trim().slice(0, 24)).slice(0, 4);
  const r = c?.getBoundingClientRect();
  return { chart: seen(c), pick: seen(pick), h: Math.round(r?.height ?? 0), symbol: c?.dataset.chart, source: c?.dataset.source, points: Number(c?.dataset.points ?? 0), age: Math.round(Date.now() / 1000 - Number(c?.dataset.at ?? 0)), drawn: !!c?.querySelector(".pc-svg"), over: document.documentElement.scrollWidth - innerWidth, cut: cut(root) };
})()`;
interface Look {
  chart: string;
  pick: string;
  h: number;
  symbol?: string;
  source?: string;
  points: number;
  age: number;
  drawn: boolean;
  over: number;
  cut: string[];
}
/** Everything that is wrong with a screen, in words. Empty when it keeps the rule. */
function wrong(x: Look, least: number, picker: boolean): string[] {
  const no: string[] = [];
  if (x.chart) no.push(`chart ${x.chart}`);
  if (picker && x.pick) no.push(`Up and Down ${x.pick}`);
  if (!x.drawn || x.points < 2) no.push(`no data (${x.points} points)`);
  if (x.h < least) no.push(`chart is ${x.h} px high, not ${least}`);
  // Gold and currencies have Reflector's price only, one every five minutes.
  const fresh = x.source === "coinbase" ? 60 : 660;
  if (x.age > fresh) no.push(`price is ${x.age} s old`);
  if (x.over > 0) no.push(`${x.over} px too wide`);
  if (x.cut.length) no.push(`words cut off at the side: ${x.cut.join(", ")}`);
  return no;
}
async function check(page: Page, size: string, what: string, { least = 160, picker = true } = {}) {
  // On the low screen the chart gives way so that Up and Down stay in view with it. Two thirds of its height are enough there.
  if (size === "low") least = Math.round(least * 0.66);
  let x = {} as Look;
  let no = ["never looked"];
  // Prices need a moment to arrive; what is wrong after that stays wrong.
  for (const stop = Date.now() + 25_000; Date.now() < stop && no.length; await page.waitForTimeout(500)) no = wrong((x = (await page.evaluate(LOOK)) as Look), least, picker);
  if (no.length) {
    bad++;
    const file = `${out}/bad-${what.replace(/\W+/g, "-")}-${size}.jpg`;
    await page.screenshot({ path: file, type: "jpeg", quality: 80 });
    say("BAD", `${what}, ${size}: ${no.join("; ")} (${file})`);
  } else {
    good++;
    await page.screenshot({ path: `${out}/${what.replace(/\W+/g, "-").toLowerCase()}-${size}.jpg`, type: "jpeg", quality: 85 });
    say("ok", `${what}, ${size}: ${x.symbol}, ${x.points} points from ${x.source}, ${x.age} s old, ${x.h} px`);
  }
}

/** The coins behind "More" against what the server measured: greyed exactly when a fight on them would mostly tie. */
async function offers(page: Page, size: string, what: string, list: string, still: Still | null, against: string | null) {
  const now = Date.now() / 1000;
  const rows = await page.getByLabel(list).evaluate((s) => [...(s as HTMLSelectElement).options].filter((o) => o.value).map((o) => ({ s: o.value, off: o.disabled, why: (o.parentElement as HTMLOptGroupElement).label ?? "" })));
  const no = rows.filter((r) => r.off === moves(still, r.s, against, 1, now) || (r.off && r.why !== (still ? "Hardly moves today" : "Not measured yet")));
  if (!rows.length || no.length) {
    bad++;
    return say("BAD", `${what}, ${size}: ${rows.length ? `wrong about ${no.map((r) => `${r.s}${r.off ? ` (${r.why || "no reason"})` : ""}`).join(", ")}` : "no coins behind More"}`);
  }
  good++;
  say("ok", `${what}, ${size}: ${rows.filter((r) => r.off).length} of ${rows.length} coins greyed, as measured`);
}

/** A picker added later has to be added here too, or this run would pass without ever seeing it. */
function census() {
  const root = new URL("../apps/web/src/", import.meta.url);
  const found = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .filter((f) => /<CallPick|<DirPick|aria-label="Direction"/.test(readFileSync(new URL(f, root), "utf8")))
    .map((f) => f.split("/").pop()!)
    .sort();
  const known = ["ClashPage.tsx", "Desk.tsx", "Play.tsx", "Plus.tsx", "QuickFight.tsx", "RoomPage.tsx", "SquadVault.tsx", "ui.tsx", "war.tsx"];
  const unknown = found.filter((f) => !known.includes(f));
  if (unknown.length) {
    bad++;
    say("BAD", `an Up and Down this run doesn't open: ${unknown.join(", ")}`);
  }
}

async function visitor(b: Browser) {
  const rooms = await agon.rooms.rooms();
  const btc = rooms.find((r) => r.market.symbol === "BTC") ?? rooms[0];
  const gold = rooms.find((r) => r.market.feed === 1);
  // A server that has just started answers null until it has read the last day. Held against that, every page opened
  // after its first measurement would look wrong.
  const api = process.env.DOHYO_SERVER ?? `${WEB}/api`;
  let still: Still | null = null;
  for (const until = Date.now() + 90_000; !still; await new Promise((r) => setTimeout(r, still ? 0 : 2_000))) {
    const said = await fetch(`${api}/still`);
    if (!said.ok) throw new Error(`${api}/still answers ${said.status}. This run needs a server that measures ties.`);
    still = (await said.json()) as Still | null;
    if (!still && Date.now() > until) throw new Error("The server has not measured the last day after 90 s, so the coin lists can't be checked.");
  }
  for (const { name, ...how } of SIZES) {
    const ctx = await b.newContext(how);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => say("page", e.message));
    await page.goto(`${WEB}/home`);
    await check(page, name, "Home", { least: 300 });
    await page.getByRole("button", { name: "Down", exact: true }).click();
    await page.getByRole("button", { name: "BTC", exact: true }).click();
    await check(page, name, "Home, BTC down", { least: 300 });
    await page.waitForTimeout(1_500);
    await offers(page, name, "Home, behind More", "Coin: more markets", still, null);
    await page.goto(`${WEB}/play/clash`);
    await check(page, name, "Fight", { least: 240 });
    await page.locator(".terms").click();
    await page.getByRole("button", { name: /Coin against coin/ }).click();
    await page.waitForTimeout(700);
    await check(page, name, "Fight, their coin");
    await offers(page, name, "Against XLM, behind More", "Their coin: more markets", still, "XLM");
    if (moves(still, "XLM", "XAU", 1, Date.now() / 1000)) {
      await page.getByLabel("Their coin: more markets").selectOption("XAU");
      await check(page, name, "Fight, gold against XLM");
    }
    // A link can still ask for gold up or down. Its chart is there, and the button says why not.
    await page.goto(`${WEB}/play/clash?coin=XAU`);
    await check(page, name, "Fight, gold", { least: 240 });
    const go = page.locator(".desk-go .btn");
    if ((await go.isDisabled()) === moves(still, "XAU", null, 1, Date.now() / 1000)) (bad++, say("BAD", `Fight, gold, ${name}: the button says "${(await go.innerText()).trim()}"`));
    await page.goto(`${WEB}/rooms/${btc.id}`);
    await check(page, name, `Room ${btc.market.symbol}`, { least: 240 });
    if (gold) {
      await page.goto(`${WEB}/rooms/${gold.id}`);
      await check(page, name, `Room ${gold.market.symbol}`, { least: 240 });
    }
    if (hasQuick()) {
      await page.goto(`${WEB}/play/quick`);
      await check(page, name, "Quick, your coin", { least: 240, picker: false });
      await page.getByRole("button", { name: "ETH", exact: true }).click();
      await check(page, name, "Quick, ETH", { least: 240, picker: false });
    }
    await page.goto(`${WEB}/play/royale`);
    await page.getByRole("button", { name: "More", exact: true }).first().click();
    await page.getByLabel("Your coin").selectOption("ETH");
    await page.waitForTimeout(700);
    await check(page, name, "Royale, your coin", { picker: false });
    await ctx.close();
  }
}

/** The pickers behind an account. Kai opens a real challenge with an empty corner, Ivy looks at it; nobody has to join. */
async function members(b: Browser) {
  if (!kept.squad || !kept.players.Kai || !kept.players.Ivy) {
    say("not looked at", "taking a corner, a challenge in the chat, the vault's fight, calling a squad out, a royale seat: they need --keep");
    return;
  }
  const kai = await player(await b.newContext({ viewport: { width: 1440, height: 900 } }), "Kai");
  // Corners close four minutes before a bell. Both sizes have to look at this one before that.
  const left = 300 - ((Date.now() / 1000 + JOIN_LEAD + 30) % 300);
  if (left < 120) await kai.page.waitForTimeout((left + 2) * 1000);
  await kai.page.goto(`${WEB}/play/clash`);
  await kai.page.locator(".terms").click();
  await kai.page.getByRole("button", { name: "A friend", exact: true }).click();
  await kai.page.getByRole("button", { name: /They choose/ }).click();
  await kai.page.getByRole("button", { name: "Done" }).click();
  await kai.page.getByRole("button", { name: /Challenge anyone/ }).click();
  await kai.page.waitForURL(/\/clash\/\d+/, { timeout: 120_000 });
  const clash = /clash\/(\d+)/.exec(kai.page.url())![1];
  say("Kai", `opened #${clash} with a free corner`);
  // One page at a time: Kai comes back below for the squad's own pickers.
  await kai.page.context().close();
  const squads = await agon.squads.list();
  const rival = squads.find((s) => String(s.id) !== kept.squad && s.vault);
  // A seat needs a table that waits for people. When there is none, Kai hosts a real one.
  let table = (await agon.royale.list(0n, 10)).find((r) => statusOf(r.status) === "Open" && r.entries.length < r.max_players && closesAt(r.start_ts) > Date.now() / 1000 + 120)?.id;
  for (const { name, ...how } of SIZES) {
    const ivy = await player(await b.newContext(how), "Ivy");
    const page = ivy.page;
    await page.goto(`${WEB}/clash/${clash}`);
    await check(page, name, "An open fight", { least: 240, picker: false });
    await page.getByRole("button", { name: /Take (the corner|it) for/ }).click({ timeout: 30_000 });
    await check(page, name, "Taking a corner");
    await page.goto(`${WEB}/squads/${kept.squad}/general`);
    await open(ivy);
    await page.getByRole("button", { name: "Add something" }).click();
    await page.getByRole("menuitem", { name: "Challenge" }).click();
    await check(page, name, "Challenge in the chat");
    await ivy.page.context().close();
    const sam = await player(await b.newContext(how), "Kai");
    await sam.page.goto(`${WEB}/squads/${kept.squad}/vault#fight`);
    await check(sam.page, name, "The vault's fight");
    if (rival) {
      await sam.page.goto(`${WEB}/squads/${rival.id}`);
      await sam.page.getByRole("button", { name: "Call out", exact: true }).first().click({ timeout: 40_000 });
      await check(sam.page, name, "Calling a squad out");
    }
    if (!table) {
      await sam.page.goto(`${WEB}/play/royale`);
      await sam.page.getByRole("button", { name: "More", exact: true }).first().click();
      await sam.page.getByRole("button", { name: "Friends first" }).click();
      await sam.page.getByRole("button", { name: "Done" }).click();
      await sam.page.getByRole("button", { name: /^Host for/ }).click();
      await sam.page.waitForURL(/\/royale\/\d+/, { timeout: 120_000 });
      table = BigInt(/royale\/(\d+)/.exec(sam.page.url())![1]);
      say("Kai", `hosts royale #${table}`);
    }
    await sam.page.context().close();
    const guest = await player(await b.newContext(how), "Ivy");
    await guest.page.goto(`${WEB}/royale/${table}`);
    await guest.page.getByRole("button", { name: /Take a seat/ }).click({ timeout: 30_000 });
    await guest.page.locator(".sheet .coin-grid button:not([disabled])").nth(1).click();
    await check(guest.page, name, "A seat in a royale", { picker: false });
    await guest.page.context().close();
  }
}

async function main() {
  census();
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (!process.argv.includes("--members")) await visitor(b);
    if (!process.argv.includes("--visitors")) await members(b);
  } finally {
    await shut(b);
  }
  console.log(`${good} looks keep the rule, ${bad} don't`);
  if (bad || !good) process.exit(1);
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
