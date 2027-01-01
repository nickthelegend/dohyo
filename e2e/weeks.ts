/**
 * Ranks, from week to week, at 1440 and at 390 px: under the name of a week stand only that week's pot and players, from the
 * tap on. Testnet's answers come two seconds late here, every change of the page in between is read, and each is compared with
 * what the Season contract says about that week. No account, nothing on the chain.
 *
 *   DOHYO_WEB=<page> npx tsx e2e/weeks.ts <out-dir>
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { Agon, stroopsToXlm } from "../packages/sdk/src/index.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out) throw new Error("npx tsx e2e/weeks.ts <out-dir>");
mkdirSync(out, { recursive: true });

const { season } = new Agon();
const now = await season.season();
const truth = new Map(
  await Promise.all(
    (["This week", "Last week", "2 weeks ago"] as const).map(async (name, k) => {
      const [s, board] = await Promise.all([season.summary(now - BigInt(k)), season.board(now - BigInt(k))]);
      return [name as string, { pot: `${stroopsToXlm(s.pot, 0)} XLM`, best: board.slice(0, 3).map((x) => x.player) }] as const;
    }),
  ),
);

/** What the page says now: the week that is pressed, the pot, who stands on the three stands, and where the buttons and the middle stand are. */
const READ = `(() => ({
  week: document.querySelector('.board-weeks [aria-pressed="true"]')?.textContent ?? "",
  pot: document.querySelector(".hall-pot > b")?.textContent ?? "",
  best: [...document.querySelectorAll(".hall a.hall-pod")].map((a) => a.getAttribute("href").slice(3)),
  top: Math.round((document.querySelector(".board-weeks")?.getBoundingClientRect().top ?? 0) + scrollY),
  stand: Math.round(document.querySelector(".hall-pod.h1 .hall-stand")?.getBoundingClientRect().top ?? 0),
}))()`;
interface Seen { week: string; pot: string; best: string[]; top: number; stand: number }

let faults = 0;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const [name, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
    const page = await (await browser.newContext({ viewport })).newPage();
    await page.addInitScript("globalThis.__name ??= (f) => f; try { localStorage.setItem('dohyo:tour', '1') } catch {}");
    await page.goto(`${WEB}/leaderboard`);
    await page.locator(".hall a.hall-pod").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1_500);
    await page.route(/soroban-testnet/, async (r) => {
      await new Promise((f) => setTimeout(f, 2_000));
      await r.continue().catch(() => undefined);
    });
    for (const week of ["Last week", "2 weeks ago", "All time", "This week"]) {
      const real = truth.get(week);
      const file = `${out}/weeks-${name}-${week.replaceAll(" ", "-").toLowerCase()}`;
      await page.evaluate(`(() => { const seen = window.__seen = []; window.__watch?.disconnect(); window.__watch = new MutationObserver(() => seen.push(${READ})); window.__watch.observe(document.querySelector(".ranks"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-pressed", "href"] }); })()`);
      await page.getByRole("button", { name: week, exact: true }).click();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${file}-at-once.png` });
      const there = real ? `s.pot === ${JSON.stringify(real.pot)} && s.best.join() === ${JSON.stringify(real.best.join())}` : "s.best.length > 0";
      const came = await page.waitForFunction(`(() => { const s = ${READ}; return ${there}; })()`, undefined, { timeout: 60_000 }).then(() => true, () => false);
      await page.waitForTimeout(1_200);
      await page.screenshot({ path: `${file}.png` });
      const seen = ((await page.evaluate("window.__seen")) as Seen[]).filter((s) => s.week === week);
      const wrong = seen.filter((s) => (s.pot && s.pot !== (real?.pot ?? "All time")) || (real && s.best.some((a, i) => a !== real.best[i])));
      // The stands rise by 10 px as they come, and a name plate of three lines lifts one by 20 more. Without its plate it would fall by 50.
      const moved = new Set(seen.map((s) => s.top)).size > 1 || Math.max(...seen.map((s) => s.stand)) - Math.min(...seen.map((s) => s.stand)) > 40;
      if (!came || !seen.length || wrong.length || moved) faults++;
      console.log(`${!came || !seen.length || wrong.length || moved ? "BAD" : "ok "} ${name} ${week}: ${real?.pot ?? "no pot"}, ${seen.length} states${came ? "" : ", it never came"}${wrong.length ? `, ${wrong.length} with another week's numbers ("${wrong[0].pot}")` : ""}${moved ? ", and the page moved" : ""}`);
    }
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(faults ? `${faults} faults` : "ALL OK");
process.exit(faults ? 1 : 0);
