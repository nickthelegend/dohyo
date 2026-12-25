/** Probe: one passkey account end to end (create, deposit, session key). Prints the activity list. */
import "../packages/sdk/src/old-names.ts";
import { chromium } from "@playwright/test";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { waitText } from "./wait.ts";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on("console", (m) => { if (m.type() === "error") console.log("console:", m.text().slice(0, 300)); });
await virtualAuthenticator(page, "e2e/probe-account.ts");
await page.goto(`${WEB}/me`);
await page.getByLabel("Fighter name").fill(await freeName(WEB, "Probe"));
await page.getByRole("button", { name: "Create my passkey account" }).click();
await waitText(page, "Room wallet");
console.log("account", await page.locator('a[href*="/contract/C"]').first().getAttribute("href"));
await page.getByRole("tab", { name: "Wallet & keys" }).click();
await waitText(page, "Funded from testnet friendbot", 120_000).catch((e) => console.log(e.message.slice(0, 400)));
await page.getByRole("button", { name: "Deposit" }).click();
await waitText(page, "Deposited 5 XLM", 120_000).catch((e) => console.log(e.message.slice(0, 600)));
await page.getByRole("button", { name: "Start a 2-hour session" }).click();
await waitText(page, "Session key added", 120_000).catch((e) => console.log(e.message.slice(0, 600)));
console.log((await page.locator("main").innerText()).slice(0, 1500));
await page.screenshot({ path: "scripts/.live/probe-me.png" });
await shut(browser);
