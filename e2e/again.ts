/**
 * A finished fight watched again, at both sizes: the button, the way to the bell, the same winner as on chain, and a link
 * that plays it by itself. Needs a page (DOHYO_WEB) and testnet, no account.
 *   tsx e2e/again.ts <folder for pictures> [--fight=1145]
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon, statusOf } from "../packages/sdk/dist/index.js";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/again.ts <folder for pictures> [--fight=<number>]");
mkdirSync(out, { recursive: true });
const id = process.argv.find((a) => a.startsWith("--fight="))?.slice(8) ?? "1145";
const chain = await new Agon().clash.get(BigInt(id));
if (statusOf(chain.status) !== "Settled" || !chain.winner) throw new Error(`Fight #${id} has no winner.`);
const scores = [chain.a_score, chain.b_score].map((s) => Number(s) / 1e7);

let bad = 0;
const check = (ok: boolean, what: string) => (console.log(`${ok ? "ok " : "BAD"} ${what}`), ok || bad++);
/** What stands on the page, read in one go. */
const read = (p: Page) =>
  p.evaluate(`(() => {
    const t = (s) => document.querySelector(s)?.innerText.trim() ?? "";
    const n = (s) => Number(t(s).replace("−", "-").replace("%", ""));
    return { ring: document.querySelector(".ring")?.dataset.ring, clock: t(".st-clock"), pot: t(".st-pot"), a: n(".race-end.a b"), b: n(".race-end.b b"), button: t(".replay"), day: t(".replay-day"),
      wide: document.documentElement.scrollWidth - innerWidth, points: Number(document.querySelector(".race")?.dataset.race) };
  })()`) as Promise<{ ring: string; clock: string; pot: string; a: number; b: number; button: string; day: string; wide: number; points: number }>;
const same = (r: { a: number; b: number }) => Math.abs(r.a - scores[0]) < 0.002 && Math.abs(r.b - scores[1]) < 0.002;
const secs = (clock: string) => clock.split(":").reduce((s, x) => s * 60 + Number(x), 0);

const browser = await chromium.launch({ channel: "chrome", args: ["--mute-audio"] });
try {
  for (const [size, how] of [["phone", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }], ["desk", { viewport: { width: 1440, height: 900 } }]] as const) {
    const ctx = await browser.newContext(how);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => check(false, `${size}: ${e.message}`));
    const shot = (name: string) => p.screenshot({ path: `${out}/again-${name}-${size}.png` });
    await p.goto(`${WEB}/clash/${id}`);
    const again = p.getByRole("button", { name: "Watch again" });
    await again.waitFor({ timeout: 40_000 });
    await p.waitForFunction("document.querySelector('.ring')?.dataset.ring === 'over' && Number(document.querySelector('.race')?.dataset.race) > 20", undefined, { timeout: 30_000 });
    await p.waitForTimeout(1_200);
    const before = await read(p);
    check(same(before), `${size}: the page shows the scores of the contract, ${before.a} and ${before.b}`);
    await shot("0-result");

    await again.click();
    const from = Date.now();
    await p.waitForTimeout(2_300);
    const ritual = await read(p);
    check(ritual.ring === "ready" && /^00:0[1-4]$/.test(ritual.clock), `${size}: first the ritual, ${ritual.clock} to the bell`);
    check(/Replay/.test(ritual.pot) && !/Live/.test(ritual.pot) && /\d{4}/.test(ritual.day), `${size}: it says that it is a replay, of ${ritual.day}`);
    await shot("1-ritual");
    let [was, turns] = [Infinity, 0];
    for (const at of [7, 11, 15, 18.4]) {
      await p.waitForTimeout(Math.max(0, from + at * 1_000 - Date.now()));
      const r = await read(p);
      check(r.ring === "live" && secs(r.clock) < was, `${size}: ${at} s in, ${r.clock} left, ${r.a}% against ${r.b}%`);
      check(!r.wide, `${size}: nothing sticks out sideways`);
      was = secs(r.clock);
      if (r.button === "Skip") turns++;
      await shot(`2-${String(at).replace(".", "-")}s`);
    }
    check(turns === 4, `${size}: it can be skipped all the way`);
    await p.waitForFunction("document.querySelector('.ring')?.dataset.ring === 'over'", undefined, { timeout: 8_000 });
    const took = (Date.now() - from) / 1_000;
    check(took < 22, `${size}: the last bell after ${took.toFixed(1)} s`);
    await p.waitForTimeout(700);
    await shot("3-throw");
    await p.waitForTimeout(3_000);
    const after = await read(p);
    check(same(after) && after.button === "Watch again" && after.clock === before.clock, `${size}: it ends as it did: "${after.clock}"`);
    await shot("4-over");

    await again.click();
    await p.waitForTimeout(6_000);
    await p.getByRole("button", { name: "Skip" }).click();
    await p.waitForTimeout(400);
    check(same(await read(p)), `${size}: Skip goes to the result`);

    await p.goto(`${WEB}/clash/${id}?again`);
    await p.waitForFunction("document.querySelector('.ring')?.dataset.ring === 'live'", undefined, { timeout: 40_000 });
    check(true, `${size}: a link with ?again plays it by itself`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(bad ? `${bad} BAD` : "ALL OK");
process.exit(bad ? 1 : 0);
