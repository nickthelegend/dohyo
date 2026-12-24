/** An earlier run that stopped in the middle can leave a quick bout open, or matched and not finished. This ends it, as its player would. */
import type { Page } from "@playwright/test";
import { Agon, statusOf } from "../packages/sdk/dist/index.js";
import { WEB, say } from "./players.ts";

const agon = new Agon();
export async function clearCorner(page: Page, address: string) {
  for (const b of await agon.quick.boutsOf(address)) {
    const st = statusOf(b.status);
    if (st !== "Open" && st !== "Matched") continue;
    await page.goto(`${WEB}/quick/${b.a}/${b.n}`);
    if (st === "Open") await page.getByRole("button", { name: "Take it back" }).click({ timeout: 40_000 });
    await page.locator(".stage.quick.is-won, .stage.quick.is-even, .off").first().waitFor({ timeout: 120_000 });
    say("all", `bout ${b.n} of an earlier run was still ${st.toLowerCase()}, and is over now`);
  }
}
