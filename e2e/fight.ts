/**
 * The bout on the page of real fights, on testnet. Without --id it looks for one that is on right now, opens it halfway
 * and stays to the end: the two have to stand where the score is at once, without an entrance, and nobody may fly before
 * Reflector's prices are out. With --id it opens finished ones: they show how it ended, without playing it again.
 *
 *   npx tsx e2e/fight.ts <out-dir> [--id=129,107] [--size=phone | --size=desk] [--stay=150]
 */
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon, RESOLUTION, statusOf } from "../packages/sdk/src/index.ts";

const WEB = process.env.AGON_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/fight.ts <out-dir>");
mkdirSync(out, { recursive: true });
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  { name: "desk", viewport: { width: 1440, height: 900 } },
].filter((s) => !arg("size") || arg("size") === s.name);
const agon = new Agon();
const now = () => Date.now() / 1000;
let bad = 0;
const say = (who: string, what: string) => console.log(`${new Date().toISOString().slice(11, 19)} [${who}] ${what}`);
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));

const LOOK = `(() => {
  const ring = document.querySelector(".ring");
  const s = window.__bout?.see();
  if (!ring) return null;
  const box = (e) => { const r = e?.getBoundingClientRect(); return r && { h: Math.round(r.height), out: r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1 }; };
  // The names and what stands between them, by the ink itself: a box can be narrower than the words that run out of it.
  const words = () => {
    const ink = (q) => { const e = ring.querySelector(q); if (!e || !e.textContent) return null; const r = document.createRange(); r.selectNodeContents(e); const a = r.getBoundingClientRect(), b = e.getBoundingClientRect(); return getComputedStyle(e).overflow === "hidden" ? b : a; };
    const [a, m, b] = [ink(".st-fighter.a .st-who b"), ink(".st-clock"), ink(".st-fighter.b .st-who b")];
    return Math.round(Math.max(a && m ? a.right - m.left : -99, b && m ? m.right - b.left : -99));
  };
  return { ring: ring.dataset.ring, s: s && { phase: s.phase, lead: s.lead, gap: s.gap, slip: s.slip, frame: s.frame, work: s.work, a: s.a?.pose, b: s.b?.pose }, shout: ring.querySelector(".shout")?.textContent, clock: document.querySelector(".st-clock")?.textContent, race: box(document.querySelector(".race, [data-chart]")), stage: box(ring), lap: words(), over: document.documentElement.scrollWidth - innerWidth, tall: document.documentElement.scrollHeight - innerHeight, way: document.querySelector("[data-technique]")?.dataset.technique };
})()`;
interface Look {
  ring: string;
  s?: { phase: string; lead: number; gap: number; slip: number; frame: number; work: number; a?: string; b?: string };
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
  if (x.lap > 0) no(who, `a name runs ${x.lap} px into the words in the middle`);
  if (!x.race || x.race.out) no(who, "the lines aren't all on the screen");
  else say(who, `ring ${x.stage.h} px, lines ${x.race.h} px high`);
}

const ids = arg("id")?.split(",").map(BigInt);
// Asked before any browser starts, so looking for a fight costs nothing.
const live = ids ? undefined : (await agon.clash.list(0n, 25)).find((c) => statusOf(c.status) === "Matched" && now() > Number(c.start_ts) + 20 && now() < Number(c.start_ts) + c.rounds * RESOLUTION - 25);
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
        while (now() < until) {
          const x = (await look(page))!;
          if (x.shout && !seen.has(x.shout)) say(name, `"${x.shout}" with ${x.clock}`), await once(x.shout, `shout-${x.shout.replace(/\W+/g, "-").toLowerCase()}`);
          if (x.ring === "live" && end - now() < 25) await once("dark", "3-last-minute");
          if (x.ring === "live" && end - now() < 6 && !seen.has("ten")) (await once("ten", "4-last-ten")), say(name, `middle frame ${x.s!.frame.toFixed(1)} ms, of it ${x.s!.work.toFixed(1)} ms drawing`);
          if (x.ring === "hold") await once("hold", "5-hold");
          if (x.ring === "over" && x.clock === "Bell!") no(name, "somebody flew before there was a price");
          if (x.ring === "over" || x.ring === "even") {
            for (const [ms, what] of [[500, "6-throw"], [1_200, "7-land"], [1_600, "8-winner"], [2_500, "9-after"]] as const) await page.waitForTimeout(ms), await shot(what);
            say(name, `${(await look(page))!.clock}, ${(await look(page))!.way ?? "no name for it yet"}`);
            break;
          }
          await page.waitForTimeout(300);
        }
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
      await page.screenshot({ path: `${out}/fight-${name}-${id}.jpg`, type: "jpeg", quality: 88 });
      await page.context().close();
    }
} finally {
  await browser.close();
}
say("all", bad ? `${bad} things wrong` : "good");
process.exit(bad ? 1 : 0);
