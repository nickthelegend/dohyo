/**
 * The bout on the page of real fights, on testnet. Without --id it looks for one that is on right now, opens it halfway
 * and stays to the end: the two have to stand where the score is at once, without an entrance, and nobody may fly before
 * the contract pays. With --id it opens finished ones: they show how it ended, without playing it again.
 *
 *   npx tsx e2e/fight.ts <out-dir> [--id=129,107 | --live=228] [--size=phone,low,desk] [--stay=150] [--bell [--whole]] [--way]
 */
import "./dev-page.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon, RESOLUTION, statusOf } from "../packages/sdk/src/index.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/fight.ts <out-dir>");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  // A phone with its browser's bars. Only when asked for: a third page would take time from the two that measure it.
  { name: "low", viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "desk", viewport: { width: 1440, height: 900 } },
].filter((s) => (arg("size") ? arg("size")!.split(",").includes(s.name) : s.name !== "low"));
const agon = new Agon();
const now = () => Date.now() / 1000;
let bad = 0;
const say = (who: string, what: string) => console.log(`${new Date().toISOString().slice(11, 19)} [${who}] ${what}`);
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));

const LOOK = `(() => {
  const ring = document.querySelector(".ring");
  const s = window.__bout?.see();
  if (!ring) return null;
  const box = (e) => { const r = e?.getBoundingClientRect(); return r && { h: Math.round(r.height), out: r.top < -1 || r.bottom > Math.min(innerHeight, document.querySelector(".clash-main > .dock")?.getBoundingClientRect().top ?? innerHeight) + 1 || r.left < -1 || r.right > innerWidth + 1 }; };
  // The names and what stands between them, by the ink itself: a box can be narrower than the words that run out of it.
  const words = () => {
    const ink = (q) => { const e = ring.querySelector(q); if (!e || !e.textContent) return null; const r = document.createRange(); r.selectNodeContents(e); const a = r.getBoundingClientRect(), b = e.getBoundingClientRect(); return getComputedStyle(e).overflow === "hidden" ? b : a; };
    const [a, m, b] = [ink(".st-fighter.a .st-who b"), ink(".st-clock"), ink(".st-fighter.b .st-who b")];
    return Math.round(Math.max(a && m ? a.right - m.left : -99, b && m ? m.right - b.left : -99));
  };
  const at = (q, side) => document.querySelector(q)?.getBoundingClientRect()[side];
  return { bar: Math.round(at(".fight-hud > .tug", "bottom") ?? -1), pile: Math.round((at(".track", "bottom") ?? 0) - (at(".clash-main > .throw", "top") ?? 9999)), ring: ring.dataset.ring, s: s && { phase: s.phase, lead: s.lead, gap: s.gap, slip: s.slip, frame: s.frame, work: s.work, head: Math.round(ring.getBoundingClientRect().top + s.top), a: s.a?.pose, b: s.b?.pose }, shout: ring.querySelector(".shout")?.textContent, clock: document.querySelector(".st-clock")?.textContent, race: box(document.querySelector(".race, [data-chart]")), stage: box(ring), lap: words(), over: document.documentElement.scrollWidth - innerWidth, tall: document.documentElement.scrollHeight - innerHeight, way: document.querySelector("[data-technique]")?.dataset.technique };
})()`;
interface Look {
  ring: string;
  /** Where the bar that shows who leads ends, on the page. Heads stay below it. */
  bar: number;
  /** How many pixels the lines and the counters under them reach into the row of stickers. */
  pile: number;
  s?: { phase: string; lead: number; gap: number; slip: number; frame: number; work: number; /** Where the higher of the two heads ends, on the page. */ head: number; a?: string; b?: string };
  shout?: string;
  clock?: string;
  race?: { h: number; out: boolean };
  stage: { h: number; out: boolean };
  /** How many pixels the names run into the words between them. */
  lap: number;
  over: number;
  tall: number;
  way?: string;
}
const look = (p: Page) => p.evaluate(LOOK) as Promise<Look | null>;
function fits(who: string, x: Look) {
  if (x.over > 0 || x.tall > 0) no(who, `${x.over} px too wide, ${x.tall} px too tall`);
  if (x.ring === "live" && x.s && x.bar > 0 && x.s.head < x.bar) no(who, `a head is ${x.bar - x.s.head} px behind the bar`);
  if (x.pile > 0) no(who, `the counters lie ${x.pile} px on the stickers to throw`);
  if (x.lap > 0) no(who, `a name runs ${x.lap} px into the words in the middle`);
  if (!x.race || x.race.out) no(who, "the lines aren't all in sight over the buttons");
  else say(who, `ring ${x.stage.h} px, lines ${x.race.h} px high`);
  // You trade on the lines: on a desk they get at least 30% of its 900 pixels.
  if (who.startsWith("desk") && x.race && x.race.h < 270) no(who, `the lines are only ${x.race.h} px high`);
}

const ids = arg("id")?.split(",").map(BigInt);
/**
 * --bell: from half a minute before the opening bell of the next fight until the two are at it. With --whole both pages
 * stay to the result, until the name of how it was won turns up by itself. That one comes from the game server.
 */
if (process.argv.includes("--bell")) {
  const next = (await agon.clash.list(0n, 25)).filter((c) => statusOf(c.status) === "Matched" && Number(c.start_ts) > now() + 22).sort((a, b) => Number(a.start_ts - b.start_ts))[0];
  if (!next) {
    console.log("nobody waits for a bell right now");
    process.exit(3);
  }
  const bell = Number(next.start_ts);
  say("all", `#${next.id} starts in ${Math.round(bell - now())} s: ${next.a.market.symbol} ${next.a.up ? "up" : "down"} against ${next.b.market.symbol} ${next.b.up ? "up" : "down"}`);
  await new Promise((r) => setTimeout(r, Math.max(0, bell - now() - 30) * 1000));
  const crowd = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
  await Promise.all(
    SIZES.map(async ({ name, ...how }) => {
      const page = await (await crowd.newContext(how)).newPage();
      page.on("pageerror", (e) => no(name, `page error: ${e.message}`));
      const shot = (what: string) => page.screenshot({ path: `${out}/bell-${name}-${what}.jpg`, type: "jpeg", quality: 88 });
      await page.goto(`${WEB}/clash/${next.id}`);
      await page.waitForSelector(".ring.on", { timeout: 40_000 });
      await page.waitForTimeout(1_500);
      const calm = (await look(page))!;
      if (calm.ring !== "rest" || calm.s?.a !== "ready" || calm.s?.b !== "ready") no(name, `before the bell the ring says ${calm.ring}: ${calm.s?.a}, ${calm.s?.b}`);
      fits(name, calm);
      await shot("1-waiting");
      const said: string[] = [];
      const seen = new Set<string>();
      let n = 2;
      while (now() < bell + 14) {
        const x = (await look(page))!;
        const at = now() - bell;
        if (x.shout && !said.includes(x.shout)) said.push(x.shout), say(name, `"${x.shout}" ${at.toFixed(1)} s after the bell`), await shot(`${n++}-${x.shout.replace(/\W+/g, "-").toLowerCase()}`);
        for (const [t, what] of [[-4, "stamp"], [-2.2, "salt"], [-0.8, "line"], [1.2, "crash"], [8, "at-it"]] as const) if (at >= t && !seen.has(what)) seen.add(what), say(name, `${what}: ring ${x.ring}, ${x.s?.a} and ${x.s?.b}, ${x.clock}`), await shot(`${n++}-${what}`);
        await page.waitForTimeout(80);
      }
      const x = (await look(page))!;
      if (x.ring !== "live" || x.s?.a !== "push" || x.s?.b !== "push") no(name, `14 s after the bell the ring says ${x.ring}: ${x.s?.a}, ${x.s?.b}`);
      if (!process.argv.includes("--whole")) return;

      const end = bell + next.rounds * RESOLUTION;
      let was = "";
      for (;;) {
        const y = (await look(page))!;
        const at = (now() - end).toFixed(1);
        if (y.shout && y.shout !== was && !/leads!$/.test(y.shout)) say(name, `"${y.shout}" ${at} s from the last bell`), await shot(`${n++}-${y.shout.replace(/\W+/g, "-").toLowerCase()}`);
        was = y.shout ?? "";
        if (y.s && Math.abs(y.s.slip) > 90) no(name, `the pair is ${y.s.slip.toFixed(0)} units off the score`);
        if (y.ring === "hold" && !seen.has("hold")) seen.add("hold"), say(name, `they hold still ${at} s after the last bell`), await shot(`${n++}-hold`);
        if (y.ring === "over" || y.ring === "even") {
          say(name, `${y.clock} ${at} s after the last bell`);
          for (const [ms, what] of [[150, "throw"], [450, "flying"], [700, "landed"], [600, "jump"], [1_300, "winner"]] as const) await page.waitForTimeout(ms), await shot(`${n++}-${what}`);
          break;
        }
        if (now() > end + 150) return no(name, `no result ${at} s after the last bell`);
        await page.waitForTimeout(now() > end - 15 ? 90 : 700);
      }
      if ((await look(page))!.ring === "even") return;
      await page.waitForSelector(".st-way", { timeout: 180_000 }).catch(() => no(name, "nobody said how it was won"));
      say(name, `"${await page.locator(".st-way").innerText().catch(() => "")}" ${(now() - end).toFixed(1)} s after the last bell, without a reload`);
      await page.waitForTimeout(700);
      await shot(`${n++}-way`);
      fits(name, (await look(page))!);
    }),
  );
  await shut(crowd);
  say("all", bad ? `${bad} things wrong` : "good");
  process.exit(bad ? 1 : 0);
}
// --live=<id>: this one, from 20 seconds after its first bell on.
const wanted = arg("live") ? (await agon.clash.get(BigInt(arg("live")!)))! : undefined;
if (wanted) await new Promise((r) => setTimeout(r, Math.max(0, Number(wanted.start_ts) + 21 - now()) * 1000));
// Asked before any browser starts, so looking for a fight costs nothing.
const live = ids ? undefined : wanted ?? (await agon.clash.list(0n, 25)).find((c) => statusOf(c.status) === "Matched" && now() > Number(c.start_ts) + 20 && now() < Number(c.start_ts) + c.rounds * RESOLUTION - 25);
if (!ids && !live) {
  console.log("no fight is on right now");
  process.exit(3);
}
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  if (live) {
    const end = Number(live.start_ts) + live.rounds * RESOLUTION;
    say("all", `#${live.id} is on: ${live.a.market.symbol} ${live.a.up ? "up" : "down"} against ${live.b.market.symbol} ${live.b.up ? "up" : "down"}, ${Math.round(end - now())} s to go`);
    // Both sizes watch the same fight, each on its own page of one browser.
    await Promise.all(
      SIZES.map(async ({ name, ...how }) => {
        const page = await (await browser.newContext(how)).newPage();
        page.on("pageerror", (e) => no(name, `page error: ${e.message}`));
        await page.goto(`${WEB}/clash/${live.id}`);
        const shot = (what: string) => page.screenshot({ path: `${out}/fight-${name}-${what}.jpg`, type: "jpeg", quality: 88 });
        await page.waitForSelector(".ring.on", { timeout: 40_000 });
        const first = (await look(page))!;
        if (first.ring !== "live" || first.s?.phase !== "live") no(name, `opened halfway, but the ring says ${first.ring}/${first.s?.phase}`);
        if (first.shout) no(name, `opened halfway, and it shouts "${first.shout}"`);
        if (Math.abs(first.s!.slip) > 60) no(name, `the pair starts ${first.s!.slip.toFixed(0)} units from the score`);
        if (first.s!.a !== "push" || first.s!.b !== "push") no(name, `they aren't at it: ${first.s!.a}, ${first.s!.b}`);
        await shot("1-halfway");
        await page.waitForTimeout(2_500);
        await shot("2-settled");
        fits(name, (await look(page))!);
        // Another tab for a while: nothing moves, and coming back is no jump.
        const cover = await page.context().newPage();
        await cover.bringToFront();
        await cover.waitForTimeout(4_000);
        await cover.close();
        await page.bringToFront();
        await page.waitForTimeout(400);
        const back = (await look(page))!;
        if (Math.abs(back.s!.slip) > 60) no(name, `back from another tab the pair is ${back.s!.slip.toFixed(0)} units off`);
        const until = now() + Number(arg("stay") ?? 150);
        const seen = new Set<string>();
        const once = async (k: string, what = k) => !seen.has(k) && (seen.add(k), await shot(what));
        let hidden = 0;
        while (now() < until) {
          const x = (await look(page))!;
          if (x.ring === "live" && x.s) hidden = Math.max(hidden, x.bar - x.s.head);
          if (x.shout && !seen.has(x.shout)) say(name, `"${x.shout}" with ${x.clock}`), await once(x.shout, `shout-${x.shout.replace(/\W+/g, "-").toLowerCase()}`);
          if (x.ring === "live" && end - now() < 25) await once("dark", "3-last-minute");
          if (x.ring === "live" && end - now() < 6 && !seen.has("ten")) (await once("ten", "4-last-ten")), say(name, `middle frame ${x.s!.frame.toFixed(1)} ms, of it ${x.s!.work.toFixed(1)} ms drawing`);
          if (x.ring === "hold") await once("hold", "5-hold");
          if (x.ring === "over" && !seen.has("paid")) {
            const result = await agon.clash.get(live.id);
            if (statusOf(result.status) !== "Settled" || !result.winner) no(name, "Somebody flew before the contract paid.");
            seen.add("paid");
          }
          if (x.ring === "over" || x.ring === "even") {
            for (const [ms, what] of [[500, "6-throw"], [1_200, "7-land"], [1_600, "8-winner"], [2_500, "9-after"]] as const) await page.waitForTimeout(ms), await shot(what);
            say(name, `${(await look(page))!.clock}, ${(await look(page))!.way ?? "no name for it yet"}`);
            break;
          }
          await page.waitForTimeout(300);
        }
        if (hidden > 0) no(name, `while they shoved each other a head was up to ${hidden} px behind the bar`);
      }),
    );
  }
  for (const id of ids ?? [])
    for (const { name, ...how } of SIZES) {
      const page = await (await browser.newContext(how)).newPage();
      page.on("pageerror", (e) => no(name, `page error: ${e.message}`));
      await page.goto(`${WEB}/clash/${id}`);
      await page.waitForSelector(".ring.on, .off", { timeout: 40_000 });
      await page.waitForTimeout(2_600);
      const x = await look(page);
      say(name, `#${id}: ${x ? `${x.ring}, ${x.clock}, ${x.s?.a} and ${x.s?.b}` : "called off"}`);
      if (x?.shout) no(name, `#${id} was over long ago, and it shouts "${x.shout}"`);
      if (x) fits(`${name} #${id}`, x);
      // The game server names how it was won. It works that out by itself after its start, one fight a second.
      if (process.argv.includes("--way") && x?.ring === "even") {
        // Nobody won a draw, so there is nothing to name.
        await page.waitForTimeout(5_000);
        if (await page.locator(".st-way").count()) no(name, `#${id} ended level and says how it was won`);
      } else if (process.argv.includes("--way")) {
        const t = now();
        await page.waitForSelector(".st-way", { timeout: 90_000 }).catch(() => no(name, `#${id} still has no name for how it was won`));
        say(name, `#${id}: "${await page.locator(".st-way").innerText().catch(() => "")}" after ${Math.round(now() - t)} s, ring ${await page.locator(".stage").getAttribute("data-technique")}`);
        const y = await look(page);
        if (y) fits(`${name} #${id}`, y);
      }
      await page.screenshot({ path: `${out}/fight-${name}-${id}.jpg`, type: "jpeg", quality: 88 });
      await page.context().close();
    }
} finally {
  await shut(browser);
}
say("all", bad ? `${bad} things wrong` : "good");
process.exit(bad ? 1 : 0);
