/** Against the local app with its house running. One tap through payout, a fresh Stellar read, then a real passkey. */
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";
import { TESTNET, checkBout, readBout, xlmBalance } from "../packages/sdk/dist/index.js";
import { keepAccount } from "../scripts/accounts.ts";
import { passkeyAddress } from "../scripts/lib.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { WEB, out } from "./players.ts";

assert(["localhost", "127.0.0.1"].includes(new URL(WEB).hostname));
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const { cdp } = await virtualAuthenticator(page, "Ours · Live save");
  let account = "", prompts = 0, guest = "";
  cdp.on("WebAuthn.credentialAdded", ({ credential }) => {
    account = passkeyAddress(Buffer.from(credential.credentialId, "base64"));
    prompts++;
  });
  cdp.on("WebAuthn.credentialAsserted", () => prompts++);
  // As for other scripted accounts, list this test's new key before the first transaction.
  await page.route(`${TESTNET.friendbot}/**`, async (route) => {
    const secret = await page.evaluate(() => sessionStorage.getItem("dohyo:quick:test-key"));
    assert(secret);
    guest = Keypair.fromSecret(secret).publicKey();
    assert.equal(new URL(route.request().url()).searchParams.get("addr"), guest);
    keepAccount(guest, { secret }, "Ours · browser Live test");
    await route.continue();
  });
  const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const verify = async (lines = 5) => {
    await page.getByRole("button", { name: "Details", exact: true }).click();
    const check = page.getByRole("button", { name: "Check it yourself" });
    const read = page.waitForRequest((r) => r.url().startsWith(TESTNET.rpcUrl) && r.postData()?.includes("simulateTransaction") === true);
    await check.click();
    await read;
    await page.locator('.bout-check[data-check="true"]').waitFor();
    assert.equal(await page.locator(".bout-check > div").count(), lines);
    await fits();
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  };
  await page.goto(`${WEB}/play/live`);
  const fight = page.locator(".desk-go button.btn", { hasText: "Fight" });
  await fight.waitFor({ timeout: 90_000 });
  await page.locator("[data-chart]").first().waitFor();
  await fits();
  await fight.dblclick();
  await fight.getByText("Test key", { exact: true }).waitFor();
  assert(await fight.evaluate((el) => {
    const button = el.getBoundingClientRect();
    return [".spinner", ".two", ".pays"].every((s) => {
      const r = el.querySelector(s)!.getBoundingClientRect();
      return r.left >= button.left && r.right <= button.right && r.top >= button.top && r.bottom <= button.bottom;
    });
  }), "The spinner and both lines fit inside Fight.");
  await page.waitForURL(/\/live\/G[A-Z2-7]{55}\/1$/, { timeout: 120_000 });
  assert(page.url().endsWith(`/live/${guest}/1`));
  await page.reload();
  const save = page.getByRole("button", { name: /Save it with a passkey/ });
  await save.waitFor({ timeout: 150_000 });
  assert.equal(prompts, 0);
  assert(checkBout(await readBout(`${guest}:1`)).ok);
  await fits();
  await page.screenshot({ path: `${out}/guest-paid.png` });
  await verify();
  // The same key fights again, still without a prompt.
  await page.getByRole("button", { name: "Again", exact: true }).click();
  await page.waitForURL(new RegExp(`/live/${guest}/2$`), { timeout: 120_000 });
  await save.waitFor({ timeout: 150_000 });
  assert.equal(prompts, 0);
  assert(checkBout(await readBout(`${guest}:2`)).ok);
  await fits();
  await page.screenshot({ path: `${out}/guest-again.png` });
  await save.click();
  await page.waitForFunction(() => !sessionStorage.getItem("dohyo:quick:test-key"), undefined, { timeout: 180_000 });
  assert(account && (await xlmBalance(account)) > 0n);
  await page.goto(`${WEB}/clash/1`);
  await verify(4);
  console.log("One tap, payout, passkey save and both Stellar checks passed.");
} finally {
  await browser.close();
}
