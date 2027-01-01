/**
 * The first look around, start to end, at a phone's size and a desk's: each step has to light something real that is on
 * screen, with the card beside it and not over it.
 *
 *   npx tsx e2e/tour.ts <out-dir>
 */
import "../packages/sdk/src/old-names.ts";
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { hasQuick } from "../packages/sdk/dist/index.js";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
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
    const tiles = new Set<string>();
    for (let i = 1; ; i++) {
      await page.locator(".tour-hole").waitFor({ timeout: 30_000 });
      await page.waitForTimeout(900);
      const got = (await page.evaluate(`(() => {
        const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; };
        // A slanted tile of Play is lit whole, and not a letter of its neighbours' names is.
        const light = document.querySelector(".tour-hole");
        const names = [...document.querySelectorAll(".slant")].map((t) => {
          const r = document.createRange();
          r.selectNodeContents(t.querySelector(".slant-t"));
          const b = r.getBoundingClientRect();
          const lit = [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].filter(([x, y]) => light.isPointInFill(new DOMPoint(x, y))).length;
          return { t: t.dataset.tour, lit };
        });
        return { hole: box(".tour-hole"), card: box(".tour-card"), n: document.querySelector(".tour-card .num").innerText, says: document.querySelector(".tour-card p").innerText, names };
      })()`)) as { names: { t: string; lit: number }[]; hole: { x: number; y: number; r: number; b: number }; card: { x: number; y: number; r: number; b: number }; n: string; says: string };
      const { hole, card, names } = got;
      const over = Math.min(hole.r, card.r) - Math.max(hole.x, card.x) > 0 && Math.min(hole.b, card.b) - Math.max(hole.y, card.y) > 1;
      const inside = card.x >= 0 && card.y >= 0 && card.r <= w && card.b <= h && hole.b > 0 && hole.y < h && hole.r > 0 && hole.x < w;
      const [at, of] = got.n.split("/").map(Number);
      const mine = names.find((n) => got.says.toLowerCase().startsWith({ clash: "fight:", squads: "play alone" }[n.t] ?? `${n.t}:`));
      const spill = names.filter((n) => (n === mine ? n.lit < 4 : n.lit > 0)).map((n) => n.t);
      const ok = inside && !over && at === i && (!names.length || !mine || !spill.length);
      if (mine) tiles.add(mine.t);
      if (!ok) bad++;
      console.log(`${ok ? "ok " : "BAD"} ${w} ${got.n} ${got.says}${over ? " (the card covers it)" : ""}${inside ? "" : " (off screen)"}${mine && spill.length ? ` (wrong light on ${spill.join(", ")})` : ""}${at === i ? "" : ` (step ${i} was skipped)`}`);
      await page.screenshot({ path: `${out}/tour-${w}-${String(at).padStart(2, "0")}.jpg`, type: "jpeg", quality: 82 });
      await page.locator(".tour-card .go").click();
      if (at === of) break;
      if (at !== i) i = at;
    }
    await page.locator(".tour").waitFor({ state: "detached", timeout: 5_000 });
    const has = hasQuick() ? 5 : 4;
    if (tiles.size !== has) (bad++, console.log("BAD", w, `${tiles.size} of Play's ${has} tiles were lit`));
    // It came once. It doesn't come again by itself.
    await page.goto(`${WEB}/home`);
    await page.waitForTimeout(2_500);
    if (await page.locator(".tour").count()) (bad++, console.log("BAD", w, "it came back"));
    await page.context().close();
  }
} finally {
  await shut(browser);
}
console.log(bad ? `${bad} faults` : "ALL OK");
process.exit(bad ? 1 : 0);
