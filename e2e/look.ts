/** One state of a page on a phone, whole and with the browser's bars: a picture of each, and the words that lie on other words. */
import type { Page } from "@playwright/test";
import { LAPS } from "./audit.ts";
import { out, say } from "./players.ts";

let wrong = 0;
export const bad = () => wrong;
/** With `keyboard` the lower part of the screen is taken, as on a phone that is being typed on. The page goes back to the size it had. */
export async function look(page: Page, name: string, how: { keyboard?: boolean; whole?: boolean; heights?: number[] } = {}) {
  const before = page.viewportSize()!;
  for (const h of how.heights ?? [844, 664]) {
    const height = how.keyboard ? h - 336 : h;
    await page.setViewportSize({ width: 390, height });
    await page.waitForTimeout(900);
    const { lap, hid } = (await page.evaluate(LAPS)) as Record<"lap" | "hid", string[]>;
    const wide = (await page.evaluate("document.documentElement.scrollWidth - innerWidth")) as number;
    await page.screenshot({ path: `${out}/${name}-${h}.png` });
    if (how.whole) await page.screenshot({ path: `${out}/${name}-${h}-whole.png`, fullPage: true });
    if (lap.length || wide > 0) wrong++;
    say(`${name} 390x${height}`, `${lap.length || wide > 0 ? "NOT good" : "good"}${wide > 0 ? `, ${wide} px too wide` : ""}${lap.length ? `, words on words: ${lap.slice(0, 6).join("; ")}` : ""}${hid.length ? `, look at: ${hid.slice(0, 6).join("; ")}` : ""}`);
  }
  await page.setViewportSize(before);
}

/** An open sheet: as it comes, and then with everything unfolded on a screen so tall that nothing of it has to scroll. */
export async function sheet(page: Page, name: string) {
  const open = page.locator(".sheet").last();
  await open.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(1_500);
  await look(page, name);
  const tall = (await open.evaluate((e) => {
    for (const d of e.querySelectorAll("details")) d.open = true;
    return Math.max(...[e, ...e.querySelectorAll("*")].map((n) => n.scrollHeight));
  })) as number;
  if (tall > 730) await look(page, `${name}-all`, { heights: [Math.min(3_000, Math.ceil((tall + 120) / 0.86))] });
}
