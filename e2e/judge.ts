/** Read-only browser regressions against the local app. pnpm exec tsx e2e/judge.ts */
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { Agon, statusOf, TESTNET } from "../packages/sdk/src/index.ts";
import { shut } from "./shut.ts";

const web = process.env.DOHYO_WEB ?? "http://localhost:5190";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const path of ["clash/abc", "rooms/-1", "squads/abc/vault", "royale/1e4", "calls/1.5", "party/0", `live/${TESTNET.readAccount}/abc`, `quick/${TESTNET.readAccount}/abc`]) {
    await page.goto(`${web}/${path}`);
    await page.getByRole("heading", { name: "Wrong tunnel" }).waitFor();
  }
  await page.goto(web);
  const source = page.locator('footer a[href="https://github.com/nickthelegend/dohyo"]');
  await source.waitFor();
  assert.match(await source.innerText(), /GitHub/);

  await page.goto(`${web}/home`);
  const quote = page.locator(".desk .px > b").filter({ hasText: "$" }).first();
  await quote.waitFor({ timeout: 60_000 });
  await page.context().setOffline(true);
  await page.getByText("No connection. Reconnecting…").first().waitFor();
  await page.getByText("Old price", { exact: true }).first().waitFor();
  const before = await quote.innerText();
  await page.waitForTimeout(1_500);
  assert.equal(await quote.innerText(), before);
  await page.context().setOffline(false);
  await page.getByText("No connection. Reconnecting…").first().waitFor({ state: "hidden" });
  await page.getByText("Old price", { exact: true }).first().waitFor({ state: "hidden", timeout: 60_000 });

  const api = new Agon();
  const id = process.env.DOHYO_ROYALE;
  const live = id ? await api.royale.get(BigInt(id)) : (await api.royale.list(0n, 20)).find((r) => statusOf(r.status) === "Live");
  if (!live) console.log("SKIP chart. No live royale among the latest 20.");
  else {
    assert.equal(statusOf(live.status), "Live");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto(`${web}/royale/${live.id}`);
      await page.locator(".round-plot polyline").first().waitFor({ timeout: 60_000 });
      await page.getByText("Live estimate", { exact: true }).waitFor();
      assert(await page.evaluate(() => {
        const plot = document.querySelector(".round-plot")!.getBoundingClientRect();
        const clock = document.querySelector(".oval-mid p:not(.big-pot)")!.getBoundingClientRect();
        return plot.width > 290 && plot.height >= 200 && document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll(".os-says")].every((el) => {
            const box = el.getBoundingClientRect();
            return !box.width || box.right <= clock.left || box.left >= clock.right || box.bottom <= clock.top || box.top >= clock.bottom;
          });
      }), `Chart and knockout must fit at ${width}px`);
      await page.getByRole("button", { name: "Details", exact: true }).click();
      await page.getByRole("heading", { name: "Contract scores" }).waitFor();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await shut(browser);
}
