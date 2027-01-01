/** What the browser tests of the Live bout share. */
import type { Page } from "@playwright/test";
import { Agon, statusOf } from "../packages/sdk/dist/index.js";
import { WEB, say } from "./players.ts";

const agon = new Agon();
/** The big button of the pick screen, whoever it calls for. */
export const goButton = (page: Page) => page.locator(".desk-go .btn.lg", { hasText: "Winner gets" });

/** At the top of the page: coins, price, chart, stake and button are on the screen together, and nothing lies over them. */
export async function together(page: Page): Promise<{ ok: boolean; says: string }> {
  await page.evaluate("scrollTo(0, 0)");
  await page.waitForTimeout(300);
  const got = (await page.evaluate(`(() => {
    const parts = { coins: ".desk .cchips", price: ".desk .px > b", chart: ".desk [data-chart]", stake: ".desk-go .seg", button: ".desk-go .btn.lg" };
    return Object.entries(parts).map(([name, at]) => {
      const e = document.querySelector(at);
      if (!e) return { name, no: "missing" };
      const r = e.getBoundingClientRect();
      const [x, l] = [Math.min(r.right, innerWidth) - 6, Math.max(0, r.left) + 6];
      const over = [[l, r.top + 3], [l, r.bottom - 3], [x, r.top + 3], [x, r.bottom - 3]].map(([a, b]) => document.elementFromPoint(a, b)).find((h) => !h || !(e.contains(h) || h.contains(e)));
      return { name, from: Math.round(r.top), to: Math.round(r.bottom), no: r.top < 0 || r.bottom > innerHeight ? "outside the screen" : over === undefined ? "" : "covered" };
    });
  })()`)) as { name: string; from?: number; to?: number; no: string }[];
  const chart = got.find((g) => g.name === "chart")!;
  const tall = (chart.to ?? 0) - (chart.from ?? 0);
  // On a low phone (375x667) everything gives way a little: the chart is 199 px there.
  const least = ((await page.evaluate("innerHeight")) as number) < 700 ? 190 : 200;
  return { ok: got.every((g) => !g.no) && tall >= least, says: got.map((g) => `${g.name} ${g.no || `${g.from}-${g.to}`}`).join(", ") };
}

/** An earlier run that stopped in the middle can leave a bout open, or matched and not finished. This ends it, as its player would. */
export async function clearCorner(page: Page, address: string) {
  for (const b of await agon.live.boutsOf(address)) {
    const st = statusOf(b.status);
    if (st !== "Open" && st !== "Matched") continue;
    await page.goto(`${WEB}/live/${b.a}/${b.n}`);
    if (st === "Open") await page.getByRole("button", { name: "Take it back" }).click({ timeout: 40_000 });
    await page.locator(".stage.duo.is-won, .stage.duo.is-even, .off").first().waitFor({ timeout: 120_000 });
    say("all", `bout ${b.n} of an earlier run was still ${st.toLowerCase()}, and is over now`);
  }
}

/** The ring in one of these states: open, picked, ready, live, paying, won or even. */
export const stage = (page: Page, ...is: string[]) => page.locator(is.map((x) => `.stage.duo.is-${x}`).join(", ")).first();
export const coinButton = (page: Page, c: string) => page.getByRole("group", { name: /coin$/i }).getByRole("button", { name: c, exact: true });
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
