/**
 * Whether what is said about who wins ever leaves the ring: the words that jump out over it, at every 10 ms of their
 * movement, the small ones between the two names, and those on Home. On the page of a real fight that is over, with the
 * longest names the app takes: 24 characters for a person and 32 for a squad. The names are only put in here, on this
 * page; nobody is renamed.
 *
 * And whether a player without a name can still be told apart: every address on the fight's page, on Home and on the
 * other pages that list players is there as "GCHF…H3HE" or as "…H3HE", never cut a second time.
 *
 *   npx tsx e2e/shout.ts <out-dir> [--id=168] [--war=<id>] [--still]
 */
import "./dev-page.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon } from "../packages/sdk/dist/index.js";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/shout.ts <out-dir>");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const still = process.argv.includes("--still");
const SIZES = [
  { name: "375", viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "390", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "1440", viewport: { width: 1440, height: 900 } },
];
const NAMES: Record<string, string> = {
  address: "",
  short: "Io",
  person: "the_quick_brown_fox_2026",
  "widest person": "W".repeat(24),
  squad: "The Iron Lotus Society of Osaka!",
  "widest squad": "W".repeat(32),
};
let bad = 0;
const say = (who: string, what: string) => console.log(`[${who}] ${what}`);
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));

/** The words as drawn, with their outline, against the ring, at every 10 ms: the least room left on any side, in px. */
const MEASURE = `(() => {
  const ring = document.querySelector(".ring").getBoundingClientRect();
  const el = document.querySelector(".shout");
  const run = el.getAnimations()[0];
  if (!run) return { room: NaN };
  run.pause();
  const all = run.effect.getComputedTiming().endTime;
  let room = Infinity, when = 0, large = 0;
  for (let t = 0; t <= all; t += 10) {
    run.currentTime = Math.min(t, all - 0.01);
    const css = getComputedStyle(el);
    const m = new DOMMatrix(css.transform);
    const scale = Math.hypot(m.a, m.b);
    const line = (parseFloat(css.webkitTextStrokeWidth) / 2) * scale;
    const r = el.getBoundingClientRect();
    const left = Math.min(r.left - ring.left, ring.right - r.right, r.top - ring.top, ring.bottom - r.bottom) - line;
    if (left < room) [room, when] = [left, t];
    large = Math.max(large, scale);
  }
  run.currentTime = all * 0.4;
  return { room, when, large, size: parseFloat(getComputedStyle(el).fontSize), lines: [...el.children].map((x) => x.textContent.trim()) };
})()`;
/** The words between two names, by their ink: how far they run into either, and whether they are all there. */
const middle = (mid: string, a: string, b: string) => `(() => {
  const ink = (q) => { const e = document.querySelector(q); if (!e) return null; const r = document.createRange(); r.selectNodeContents(e); const x = r.getBoundingClientRect(), y = e.getBoundingClientRect(); return getComputedStyle(e).overflow === "hidden" ? { left: Math.max(x.left, y.left), right: Math.min(x.right, y.right) } : x; };
  const m = document.querySelector("${mid}"), w = ink("${mid}"), [l, r] = [ink("${a}"), ink("${b}")];
  return { says: m.textContent.trim(), lap: Math.max(l ? l.right - w.left : -99, r ? w.right - r.left : -99), cut: m.scrollWidth - m.clientWidth, off: Math.max(-w.left, w.right - innerWidth), size: parseFloat(getComputedStyle(m.querySelector(".fit") ?? m).fontSize) };
})()`;
interface Middle {
  says: string;
  lap: number;
  cut: number;
  off: number;
  size: number;
}
async function between(page: Page, who: string, [mid, a, b]: [string, string, string], does: string, apart = 0) {
  const x = (await page.evaluate(middle(mid, a, b))) as Middle;
  if (x.lap > -apart || x.cut > 0 || x.off > 0 || !x.says.endsWith(does)) no(who, `"${x.says}" is ${(-x.lap).toFixed(1)} px from a name instead of ${apart}, ${x.cut} px are cut, ${x.off.toFixed(0)} px are off the screen`);
  else say(who, `"${x.says}", ${x.size.toFixed(0)} px, ${(-x.lap).toFixed(0)} px to the next name`);
}
/** Every address in view that stands on one line, as it is seen: whole, its last half, or cut a second time. */
const ADDRESSES = `(() => {
  const seen = [];
  for (const e of document.querySelectorAll("body *")) {
    if (!/^\\s*[GC][A-Z2-7]{3}…[A-Z2-7]{4}\\s*$/.test(e.textContent) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = e.getBoundingClientRect();
    if (!box.width || getComputedStyle(e).overflowX !== "hidden") continue;
    const inside = (r) => r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
    const outside = (r) => r.bottom <= box.top + 0.5 || r.top >= box.bottom - 0.5;
    const [first, last] = [...e.children].map((x) => x.getBoundingClientRect());
    const gone = first && !first.width;
    // The pill of a stand is as wide as what it says.
    const pill = e.closest(".os-says")?.getBoundingClientRect(), on = (r) => !pill || (r.left >= pill.left && r.right <= pill.right);
    const says = e.textContent.trim(), where = (e.parentElement.className || e.parentElement.tagName) + "";
    if (last) seen.push({ says: !gone && inside(first) ? says : says.slice(4), where, good: inside(last) && on(last) && (gone || inside(first) || outside(first)) });
    else seen.push({ says, where, good: e.scrollWidth <= e.clientWidth });
  }
  return seen;
})()`;
/** On the landing page the two fighters stand beside each other: the px between what is written about them. */
const CORNERS = `(() => {
  const [a, b] = ["a", "b"].map((k) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".lx-corner." + k)); return r.getBoundingClientRect(); });
  return b.left - a.right;
})()`;
async function addresses(page: Page, who: string, least: number) {
  const all = (await page.evaluate(ADDRESSES)) as { says: string; where: string; good: boolean }[];
  for (const x of all.filter((x) => !x.good)) no(who, `${x.says} is cut a second time or runs out of its place in "${x.where}"`);
  if (all.length < least) no(who, `only ${all.length} addresses found, there should be ${least}`);
  else if (all.every((x) => x.good)) say(who, `${all.length} addresses, none cut twice: ${[...new Set(all.map((x) => x.says))].slice(0, 8).join(", ")}`);
}
const named = (page: Page, account: string, name: string) => page.evaluate(`import("/src/lib/names.ts").then((x) => x.noteName(${JSON.stringify(account)}, ${JSON.stringify(name)}))`);

const { clash, royale } = new Agon();
const [id, war] = [arg("id") ?? "168", arg("war")];
const winner = (await clash.get(BigInt(id)))?.winner;
if (!winner) throw new Error(`fight #${id} has no winner`);
const shortOf = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const short = shortOf(winner);
const players = (await royale.get(9n))!.entries.map((e) => e.player);
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  for (const { name: size, ...how } of SIZES) {
    const page = await (await b.newContext({ ...how, reducedMotion: still ? "reduce" : "no-preference" })).newPage();
    page.on("pageerror", (e) => no(size, e.message));
    page.on("console", (m) => m.type() === "error" && /same key/.test(m.text()) && no(size, m.text().slice(0, 200)));
    await page.goto(`${WEB}/clash/${id}`);
    await page.waitForSelector(".ring.on .st-clock.won, .ring.on");
    await page.locator(".st-clock.word").waitFor();
    await page.evaluate("document.fonts.ready.then(() => 0)");
    await page.locator(".race-end.b").waitFor();
    await addresses(page, `${size} fight #${id}`, 2);
    // On a desk there is the room to keep the winner's line clear of the names.
    const apart = how.viewport.width >= 700 ? 16 : 0;
    for (const [what, name] of Object.entries(NAMES)) {
      if (name) await named(page, winner, name);
      await page.waitForTimeout(700);
      await between(page, `${size} ${what}, header`, [".st-clock", ".st-fighter.a .st-who b", ".st-fighter.b .st-who b"], "wins", apart);
      if (what !== "short") await page.screenshot({ path: `${out}/header-${size}-${what.replace(" ", "-")}${still ? "-still" : ""}.jpg`, type: "jpeg", quality: 88 });
      for (const [does, tone, call] of [["wins!", "gold", true], ["leads!", "teal", false]] as const) {
        await page.evaluate(`window.__shout(${JSON.stringify(`${name || short} ${does}`)}, "${tone}", ${call})`);
        await page.waitForSelector(".shout");
        const x = (await page.evaluate(MEASURE)) as { room: number; when: number; large: number; size: number; lines: string[] };
        const text = `"${x.lines?.join(" / ")}", ${x.size?.toFixed(0)} px, lands from ${x.large?.toFixed(2)} times that, ${x.room.toFixed(1)} px to the edge at least`;
        if (!(x.room >= 0)) no(`${size} ${what}`, `${text}, at ${x.when} ms`);
        else say(`${size} ${what}`, text);
        if (!x.lines?.at(-1)?.endsWith(does)) no(`${size} ${what}`, `"${does}" isn't whole`);
        if (what !== "short") await page.locator(".ring").screenshot({ path: `${out}/${call ? "call" : "shout"}-${size}-${what.replace(" ", "-")}${still ? "-still" : ""}.jpg`, type: "jpeg", quality: 88 });
        await page.evaluate(`document.querySelector(".shout")?.getAnimations()[0]?.finish()`);
        await page.waitForSelector(".shout", { state: "detached" });
      }
    }
    // A war's squads go by the names they have on the contract.
    if (war) {
      await page.goto(`${WEB}/clash/${war}`);
      await page.locator(".ring.on").waitFor();
      await page.waitForTimeout(2_500);
      await between(page, `${size} war #${war}`, [".st-clock", ".st-fighter.a .st-who b", ".st-fighter.b .st-who b"], "wins", apart);
      await page.screenshot({ path: `${out}/war-${size}.jpg`, type: "jpeg", quality: 88 });
    }
    // The last fight on Home, if it has a winner.
    await page.goto(`${WEB}/home`);
    const strip = page.locator("a.strip");
    await strip.waitFor({ timeout: 40_000 });
    const shown = /clash\/(\d+)/.exec((await strip.getAttribute("href"))!)![1];
    const won = (await clash.get(BigInt(shown)))?.winner;
    if (!won) say(size, `fight #${shown} on Home has no winner yet`);
    else
      for (const [what, name] of Object.entries(NAMES)) {
        if (name) await named(page, won, name);
        await page.waitForTimeout(400);
        await between(page, `${size} ${what}, Home`, [".strip-clock", ".strip-score.a", ".strip-score.b"], "won");
        await between(page, `${size} ${what}, corners on Home`, [".strip-pot", ".strip-who.a b", ".strip-who.b b"], "");
        if (what !== "short") await strip.screenshot({ path: `${out}/home-${size}-${what.replace(" ", "-")}.jpg`, type: "jpeg", quality: 88 });
      }
    for (const [path, ready, least] of [["home", "a.strip", 0], ["leaderboard", ".lines-1", 0], ["calls", ".main", 0], ["royale/9", ".os-says b", 1], ["", ".lx-who", 0]] as const) {
      await page.goto(`${WEB}/${path}`);
      await page.locator(ready).first().waitFor({ timeout: 40_000 });
      await page.waitForTimeout(2_500);
      // Its players all have names. Once the server has given them, they go by their address here, as somebody without a
      // name does; a house bot keeps its own.
      if (path === "royale/9") for (const a of players) await named(page, a, shortOf(a));
      await page.waitForTimeout(400);
      await addresses(page, `${size} /${path}`, least);
    }
    const gap = (await page.evaluate(CORNERS)) as number;
    if (gap < 8) no(`${size} landing page`, `${gap.toFixed(0)} px between the two corners`);
    else say(`${size} landing page`, `${gap.toFixed(0)} px between the two corners`);
    await page.close();
  }
} finally {
  await shut(b);
}
say("all", bad ? `${bad} things are wrong` : "good");
process.exit(bad ? 1 : 0);
