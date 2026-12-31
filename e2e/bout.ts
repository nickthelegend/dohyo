/**
 * Plays a practice bout from the first tap to the end, on a phone and on a desk, over a real past hour of prices, and
 * looks at the ring the whole time: hands together, both inside the rope until the bell, no words over a face, the same
 * verdict as the prices, and frames quick enough.
 *
 *   npx tsx e2e/bout.ts <out-dir> [--size=phone | --size=desk] [--fighter=mimi] [--call=down] [--still]
 *
 * --still is for whoever asks their computer for less movement: no shake, no dust, no slow motion, and the bout still ends right.
 */
import "./dev-page.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/bout.ts <out-dir>");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "desk", viewport: { width: 1440, height: 900 } },
].filter((s) => !arg("size") || arg("size") === s.name);
const still = process.argv.includes("--still");
let bad = 0;
const t0 = Date.now();
const say = (who: string, what: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s [${who}] ${what}`);
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));

/** The ring's own account of itself, and whether the words that are up cover a face. A string, so no build step touches it. */
const LOOK = `(() => {
  const ring = document.querySelector(".ring");
  const s = window.__bout?.see();
  if (!ring || !s) return null;
  const box = ring.getBoundingClientRect();
  const w = ring.querySelector(".shout")?.getBoundingClientRect();
  const hud = ring.querySelector(".bout-hud, .fight-hud")?.getBoundingClientRect();
  const hit = (r, h) => r && Math.min(r.right, h.right) - Math.max(r.left, h.left) > 6 && Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top) > 6;
  const heads = [s.a, s.b].filter(Boolean).map((m) => ({ left: m.head.x + box.left, right: m.head.x + m.head.width + box.left, top: m.head.y + box.top, bottom: m.head.y + m.head.height + box.top }));
  return { ...s, a: s.a && { x: s.a.x, pose: s.a.pose }, b: s.b && { x: s.b.x, pose: s.b.pose }, stage: document.querySelector("[data-stage]")?.dataset.stage, shout: ring.querySelector(".shout")?.textContent, covered: heads.some((h) => hit(w, h)), under: heads.some((h) => hit(hud, h)), over: document.documentElement.scrollWidth - innerWidth, tall: document.documentElement.scrollHeight - innerHeight };
})()`;
/** In every frame: how far the two faces at the lines' ends cover each other, and the words beside them. For the moments the lines cross. */
const WATCH = `(() => {
  const m = (window.__ends = { faces: 0, words: 0, jump: 0, frames: 0 });
  let was = null;
  const over = (p, q) => Math.min(Math.min(p.right, q.right) - Math.max(p.left, q.left), Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top));
  const said = (window.__said = {});
  let then = performance.now();
  const step = () => {
    const word = document.querySelector(".shout")?.textContent;
    const t = performance.now();
    if (word) said[word] = (said[word] ?? 0) + t - then;
    then = t;
    const e = ["a", "b"].map((k) => document.querySelector(".race-end." + k));
    if (e[0] && e[1]) {
      const f = e.map((x) => x.firstElementChild.getBoundingClientRect());
      const w = e.map((x) => x.lastElementChild);
      const seen = w.every((x) => Number(getComputedStyle(x).opacity) > 0.25);
      // Round faces: they touch when their middles are closer than one of them is wide.
      m.faces = Math.max(m.faces, f[0].width - Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y));
      if (seen) m.words = Math.max(m.words, over(w[0].getBoundingClientRect(), w[1].getBoundingClientRect()));
      if (was) m.jump = Math.max(m.jump, ...f.map((r, i) => Math.hypot(r.x - was[i].x, r.y - was[i].y)));
      was = f;
      m.frames++;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
})()`;
/** The part of the screen the prices have: on a desk at least 30%, a phone shares its height with the buttons. */
const share = (page: Page) => page.evaluate(`document.querySelector(".bout-lines").getBoundingClientRect().height / innerHeight`) as Promise<number>;
const lines = async (page: Page, name: string, when: string) => {
  const part = await share(page);
  say(name, `the lines have ${Math.round(part * 100)}% of the height ${when}`);
  if (part < (name === "desk" ? 0.3 : 0.25)) no(name, `the lines have only ${Math.round(part * 100)}% of the height ${when}`);
};
interface Look {
  phase: string;
  stage?: string;
  lead: number;
  gap: number;
  frame: number;
  work: number;
  bits: number;
  shout?: string;
  covered: boolean;
  under: boolean;
  over: number;
  tall: number;
  a: { x: number; pose: string } | null;
  b: { x: number; pose: string } | null;
}
const look = (page: Page) => page.evaluate(LOOK) as Promise<Look | null>;

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  for (const { name, ...how } of SIZES) {
    const ctx = await browser.newContext({ ...how, reducedMotion: still ? "reduce" : "no-preference" });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => no(name, `page error: ${e.message}`));
    const pictures: string[] = [];
    // Chrome's own books: what really came down the line. A picture from its cache, or a "304, you have it", costs nothing.
    let bytes = 0;
    const books = await ctx.newCDPSession(page);
    await books.send("Network.enable");
    const asked = new Map<string, string>();
    books.on("Network.requestWillBeSent", (e) => /\/art\/(fighters|ring)/.test(e.request.url) && asked.set(e.requestId, new URL(e.request.url).pathname));
    books.on("Network.loadingFinished", (e) => {
      if (!asked.has(e.requestId) || e.encodedDataLength < 1_000) return;
      pictures.push(asked.get(e.requestId)!);
      bytes += e.encodedDataLength;
    });
    const shot = (what: string) => page.screenshot({ path: `${out}/${name}-${still ? "still-" : ""}${what}.jpg`, type: "jpeg", quality: 88 });
    await page.addInitScript(`localStorage.setItem("dohyo:bout", JSON.stringify({ fighter: ${JSON.stringify(arg("fighter") ?? "hana")} }))`);
    await page.goto(`${WEB}/practice/bout`);
    await page.waitForSelector(".ring.on");
    await page.waitForTimeout(650);
    await shot("0-leap");
    await page.waitForSelector(".past svg, .err", { timeout: 40_000 });
    await page.waitForTimeout(1_600);
    await shot("1-pick");
    const wide = (await look(page))!;
    if (wide.over > 0 || wide.tall > 0) no(name, `${wide.over} px too wide, ${wide.tall} px too tall`);
    await lines(page, name, "before the pick");
    await page.evaluate(WATCH);
    await page.getByRole("button", { name: arg("call") === "down" ? "Down" : "Up" }).click();
    await page.locator(".bout-hud").getByText("You", { exact: true }).waitFor({ timeout: 10_000 });
    for (const [ms, what] of [[620, "2-stamp"], [2_050, "3-salt"], [1_000, "4-line"], [1_330, "5-crash"], [350, "6-fight"]] as const) {
      await page.waitForTimeout(ms);
      await shot(what);
    }
    let [most, turns, side, apart, last] = [0, 0, 0, 0, ""];
    const seen = new Set<string>();
    let n = 7;
    const end = Date.now() + 180_000;
    for (;;) {
      if (Date.now() > end) throw new Error(`${name}: no result three minutes after the pick. Did the development page load anew while this ran?`);
      const x = (await look(page))!;
      if (x.stage === "over") break;
      if (x.phase === "live") {
        apart = Math.max(apart, Math.abs(x.gap));
        const s = Math.sign(Math.round(x.lead * 8));
        if (s && side && s !== side) turns++;
        side = s || side;
        const edge = Math.abs(x.lead) > 0.85 ? (x.lead > 0 ? "edge-right" : "edge-left") : "";
        if (Math.abs(x.lead) > most) most = Math.abs(x.lead);
        if (edge && !seen.has(edge)) (seen.add(edge), await page.waitForTimeout(500), await shot(`${n++}-${edge}`));
      }
      if (x.covered) no(name, `"${x.shout}" is over a face`);
      if (still && x.bits) no(name, `${x.bits} bits of dust or confetti for somebody who asked for less movement`);
      if (x.under) no(name, "a face is under the names");
      if (x.shout && x.shout !== last) (last = x.shout), say(name, `"${last}"`), await shot(`${n++}-${last.replace(/\W+/g, "-").toLowerCase()}`);
      const clock = await page.locator(".bout-clock").innerText().catch(() => "");
      if (clock === "0:05" && !seen.has("ten")) (seen.add("ten"), await shot(`${n++}-last-ten`));
      if (clock === "0:20" && !seen.has("mid")) {
        seen.add("mid");
        await lines(page, name, "in the bout");
        say(name, `middle frame ${x.frame.toFixed(1)} ms, of it ${x.work.toFixed(1)} ms drawing; ${pictures.length} pictures, ${new Set(pictures).size} different`);
        await page.getByRole("button", { name: "Cheer" }).click();
        await page.waitForTimeout(90);
        await page.getByRole("button", { name: "Cheer" }).click();
        await page.waitForTimeout(120);
        await shot(`${n++}-cheer`);
      }
      await page.waitForTimeout(120);
    }
    for (const [ms, what] of [[350, "throw"], [700, "flying"], [900, "landed"], [900, "to-winner"], [900, "winner"], [2_600, "result"]] as const) {
      await page.waitForTimeout(ms);
      await shot(`${n++}-${what}`);
      if (await page.locator(".practice-bout button:disabled").count()) no(name, "a dead button stands there after the bell");
      const x = (await look(page))!;
      if (x.covered) no(name, `"${x.shout}" is over a face at the end`);
      if (what === "flying" && !x.shout) no(name, "no word on how it was won while somebody flies");
    }
    const x = (await look(page))!;
    say(name, `lead at the bell ${x.lead.toFixed(2)}, ${turns} turns, furthest ${most.toFixed(2)}, hands ${apart.toFixed(1)} units off at most, ${await page.locator(".bar-title").innerText()}, ${await page.locator(".found").innerText()}`);
    const ends = (await page.evaluate("window.__ends")) as { faces: number; words: number; jump: number; frames: number };
    say(name, `faces at the lines: ${ends.faces > 0 ? `${ends.faces.toFixed(0)} px over each other` : "never touched"}, words ${ends.words > 1 ? `${ends.words.toFixed(0)} px over each other` : "never touched"}, longest step in a frame ${ends.jump.toFixed(0)} px, ${ends.frames} frames`);
    // The words over the ring are for everybody, also for whoever asked for less movement.
    const said = Object.entries((await page.evaluate("window.__said")) as Record<string, number>);
    say(name, `words over the ring: ${said.map(([w, ms]) => `${w} ${(ms / 1000).toFixed(1)} s`).join(", ")}`);
    if (said.length < 2 || said.some(([, ms]) => ms < 800)) no(name, "words over the ring were gone before anybody could read them");
    if (ends.faces > 1 || ends.words > 2) no(name, "the two at the lines' ends covered each other");
    say(name, `${Math.round(bytes / 1024)} KB of fighters and ring`);
    if (!bytes || bytes > 700 * 1024) no(name, "the pictures of a first bout have to stay under 700 KB");
    if (apart > 60) no(name, `the hands were ${apart.toFixed(0)} units apart`);
    const twice = pictures.filter((p, i) => pictures.indexOf(p) !== i);
    if (twice.length) no(name, `loaded twice: ${twice.join(", ")}`);
    if (x.over > 0 || x.tall > 0) no(name, `${x.over} px too wide, ${x.tall} px too tall at the end`);
    await ctx.close();
  }
} finally {
  await shut(browser);
}
say("all", bad ? `${bad} things wrong` : "good");
process.exit(bad ? 1 : 0);
