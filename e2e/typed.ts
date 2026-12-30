/**
 * The line to type on Home, as a visitor: it sets the desk up and starts nothing. What it can't read it says, with two
 * examples to press; what Home has no button for opens the desk with every choice, filled in.
 *
 *   npx tsx e2e/typed.ts <out-dir>
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out) throw new Error("usage: tsx e2e/typed.ts <out-dir>");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
let bad = 0;
const check = (ok: boolean, what: string) => (ok || bad++, console.log(ok ? "ok " : "BAD", what));

/** The desk as it stands: coin, side, stake, length. */
const DESK = `(() => {
  const on = (label) => document.querySelector('[aria-label="' + label + '"] [aria-pressed="true"]')?.innerText.trim() ?? "";
  const s = document.querySelector(".cchips [aria-pressed=true]")?.getAttribute("aria-label");
  return [s, on("Direction").replace(/[^a-z]/gi, ""), on("Stake").split("\\n")[0], document.querySelector(".desk-ask").textContent.match(/in (\\d+) min/)?.[1]].join(" ");
})()`;
try {
  for (const [w, h] of [[360, 640], [390, 844], [1024, 720], [1440, 900]] as const) {
    const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })).newPage();
    page.on("pageerror", (e) => (bad++, console.log("BAD", w, "pageerror", e.message)));
    const shot = (name: string) => page.screenshot({ path: `${out}/${name}-${w}x${h}.png` });
    const line = page.getByLabel("Type your fight");
    const type = async (s: string) => (await line.fill(s), await line.press("Enter"), await page.waitForTimeout(700));
    const desk = () => page.evaluate<string>(DESK);
    await page.goto(`${WEB}/home`);
    await page.locator(".desk [data-drawn], .desk [data-chart]").first().waitFor({ timeout: 40_000 });
    await page.waitForTimeout(3_500);
    await shot("home");
    // The button to fight is what a stranger sees first; the line must not push it off the screen.
    const go = await page.locator(".desk-go .btn").boundingBox();
    check(!!go && go.y + go.height <= h - (w < 900 ? 68 : 0), `${w}: the button to fight stands whole on the first screen`);
    await type("eth down 5 xlm");
    check((await desk()) === "ETH Down 5 5", `${w}: "eth down 5 xlm" is ${await desk()}`);
    const again = await page.locator(".desk-go .btn").boundingBox();
    check(!!again && again.y >= 0 && again.y + again.height <= h, `${w}: the button is in sight once the line is read`);
    check(new URL(page.url()).pathname === "/home" && !(await page.locator("[role=dialog]").count()), `${w}: nothing has started`);
    await shot("set");
    await type("doge to the moon");
    const said = await page.locator(".typed-no").innerText();
    check(/What is "doge"/.test(said) && /BTC up 2 XLM/.test(said) && /ETH down 5 min/.test(said), `${w}: ${said.replace(/\n/g, " | ")}`);
    check((await desk()) === "ETH Down 5 5", `${w}: the desk stays as it was`);
    const low = await page.locator(".typed-no button").last().evaluate((b) => {
      const r = b.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.bottom - 3) === b;
    });
    check(low, `${w}: the answer stands in full sight, with nothing over it`);
    await shot("no");
    await page.getByRole("button", { name: "BTC up 2 XLM", exact: true }).click();
    await page.waitForTimeout(500);
    check((await desk()) === "BTC Up 2 5" && !(await page.locator(".typed-no").count()), `${w}: a pressed example is ${await desk()}`);
    await type("sol down 10 xlm 15 min");
    await page.waitForURL(/\/play\/clash\?/, { timeout: 10_000 });
    await page.waitForTimeout(2_500);
    check((await desk()) === "SOL Down 10 15", `${w}: what Home has no button for opens as ${await desk()}`);
    const over = await page.evaluate<number>("document.documentElement.scrollWidth - innerWidth");
    check(over <= 0, `${w}: no sideways scroll`);
    await shot("more");
    await page.context().close();
  }
} finally {
  await shut(browser);
}
console.log(bad ? `${bad} faults` : "ALL OK");
process.exit(bad ? 1 : 0);
