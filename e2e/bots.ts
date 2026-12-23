/**
 * A house bot says it is one wherever it stands. The register on the Season contract answers after the page is there, so
 * every place has to notice: this opens a squad with bots in it, straight from its address as somebody without an account,
 * and compares the list of who holds a key with the three beside the vault. It also looks for a bot's name from before.
 * Read only.
 *
 *   npx tsx e2e/bots.ts [<out-dir>]
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const WEB = process.env.AGON_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
let bad = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  page.on("pageerror", (e) => (bad++, console.log("pageerror", e.message)));
  await page.goto(`${WEB}/play/squads`);
  const withBots = page.locator(".pennant", { has: page.locator(".chip-tag", { hasText: /bots/i }) });
  await withBots.first().waitFor({ timeout: 60_000 });
  const squads = await withBots.evaluateAll((all) => all.slice(0, 3).map((a) => a.getAttribute("href")!));
  for (const href of squads) {
    await page.goto(`${WEB}${href}/vault`);
    await page.locator(".key .chip-tag.house").first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(4000);
    const { bots, bare } = await page.evaluate<{ bots: string[]; bare: string[] }>(`(() => {
      const name = (e) => e.querySelector("b").firstChild.textContent.trim();
      const bots = [...document.querySelectorAll(".key")].filter((k) => k.querySelector(".chip-tag.house")).map(name);
      const rows = [...document.querySelectorAll(".lobby li")];
      return { bots, bare: bots.filter((n) => !rows.some((r) => name(r) === n && r.querySelector(".chip-tag.house"))) };
    })()`);
    // The contract keeps the names from when they joined; the app says today's.
    const old = (await page.locator("body").innerText()).match(/Talos|Milon|Atalanta/g) ?? [];
    const ok = bots.length > 0 && bare.length === 0 && old.length === 0;
    if (!ok) bad++;
    console.log(ok ? "ok " : "BAD", href, `bots: ${bots.join(", ") || "none"}`, bare.length ? `without a tag in the list: ${bare.join(", ")}` : "", old.length ? `old names: ${[...new Set(old)].join(", ")}` : "");
    if (out) await page.screenshot({ path: `${out}/bots-${href.split("/").pop()}.png` });
  }
} finally {
  await browser.close();
}
console.log(bad ? `${bad} BAD` : "ALL OK");
process.exit(bad ? 1 : 0);
