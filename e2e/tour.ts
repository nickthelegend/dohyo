/**
 * The first look around, start to end, at a phone's size and a desk's: each step has to light something real that is on
 * screen, with the card beside it and not over it.
 *
 *   npx tsx e2e/tour.ts <out-dir>
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const WEB = process.env.AGON_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out) throw new Error("usage: tsx e2e/tour.ts <out-dir>");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
let bad = 0;
try {
  for (const [w, h] of [[390, 844], [1440, 900]] as const) {
    const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 900 ? 2 : 1 })).newPage();
    page.on("pageerror", (e) => (bad++, console.log(w, "pageerror", e.message)));
    await page.goto(`${WEB}/home#tour`);
    for (let i = 1; ; i++) {
      await page.locator(".tour-hole").waitFor({ timeout: 30_000 });
      await page.waitForTimeout(900);
      const got = (await page.evaluate(`(() => {
        const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; };
        return { hole: box(".tour-hole"), card: box(".tour-card"), n: document.querySelector(".tour-card .num").innerText, says: document.querySelector(".tour-card p").innerText };
      })()`)) as { hole: { x: number; y: number; r: number; b: number }; card: { x: number; y: number; r: number; b: number }; n: string; says: string };
      const { hole, card } = got;
      const over = Math.min(hole.r, card.r) - Math.max(hole.x, card.x) > 0 && Math.min(hole.b, card.b) - Math.max(hole.y, card.y) > 1;
      const inside = card.x >= 0 && card.y >= 0 && card.r <= w && card.b <= h && hole.b > 0 && hole.y < h && hole.r > 0 && hole.x < w;
      const [at, of] = got.n.split("/").map(Number);
      const ok = inside && !over && at === i;
      if (!ok) bad++;
      console.log(`${ok ? "ok " : "BAD"} ${w} ${got.n} ${got.says}${over ? " (the card covers it)" : ""}${inside ? "" : " (off screen)"}${at === i ? "" : ` (step ${i} was skipped)`}`);
      await page.screenshot({ path: `${out}/tour-${w}-${String(at).padStart(2, "0")}.jpg`, type: "jpeg", quality: 82 });
      await page.locator(".tour-card .go").click();
      if (at === of) break;
      if (at !== i) i = at;
    }
    await page.locator(".tour").waitFor({ state: "detached", timeout: 5_000 });
    // It came once. It doesn't come again by itself.
    await page.goto(`${WEB}/home`);
    await page.waitForTimeout(2_500);
    if (await page.locator(".tour").count()) (bad++, console.log("BAD", w, "it came back"));
    await page.context().close();
  }
} finally {
  await browser.close().catch(() => undefined);
}
console.log(bad ? `${bad} faults` : "ALL OK");
process.exit(bad ? 1 : 0);
