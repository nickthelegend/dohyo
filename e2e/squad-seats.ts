/** A solo founder seats one bot. The last seat is either a second key or a friend. */
import type { Page } from "@playwright/test";
import { Agon, secondKeySeat } from "../packages/sdk/src/index.ts";
import { virtualAuthenticator } from "./authenticator.ts";
import { freeName } from "./names.ts";
import { waitText } from "./wait.ts";

async function waitWithBot(page: Page) {
  const web = new URL(page.url()).origin;
  const id = /squads\/(\d+)/.exec(page.url())![1];
  const seat = page.getByRole("button", { name: "Seat one house bot" });
  await seat.click({ timeout: 60_000 });
  await page.getByRole("heading", { name: "Waiting for one friend" }).waitFor({ timeout: 120_000 });
  await page.getByRole("button", { name: "Copy the invite link" }).waitFor();
  await page.locator('.fill a[href="/practice"]').waitFor();
  if (await seat.count() || await page.getByRole("button", { name: "Fund vault" }).count()) throw new Error("The second bot or vault was offered before the friend joined.");
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The waiting page scrolls sideways.");
  const agon = new Agon();
  const waiting = await agon.squads.get(BigInt(id));
  if (waiting.members.length !== 2 || waiting.vault) throw new Error("The squad should be waiting for one friend.");
  await page.getByRole("button", { name: "Play alone" }).waitFor();
  await page.getByText("Your second key stays in this browser.", { exact: true }).waitFor();
  return { web, id, agon };
}

export async function fillAlone(page: Page) {
  const { web, id, agon } = await waitWithBot(page);
  await page.getByRole("button", { name: "Play alone" }).click();
  await page.locator(".key.second").getByText("Your second key").waitFor({ timeout: 180_000 });
  const full = await agon.squads.get(BigInt(id));
  const second = secondKeySeat(full);
  const bots = await agon.season.houseNames(full.members.map((m) => m.address));
  if (!full.vault || !second || !bots[1] || bots.filter(Boolean).length !== 1) throw new Error("Expected the founder, one bot and a second key.");
  const url = `${web}/squads/${id}/vault`;
  await page.goto(url);
  await page.getByRole("button", { name: "Fund vault" }).waitFor({ timeout: 60_000 });
  await page.locator(".key.second").getByText("Your second key").waitFor();
  if (await page.getByText("Second key: on another device.").count()) throw new Error("The second key was lost on reload.");
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The solo vault scrolls sideways.");
  return { url, id, founder: full.founder, bot: full.members[1].address, second: second.address, vault: full.vault };
}

export async function fillWithFriend(page: Page, name: string) {
  const { web, id, agon } = await waitWithBot(page);
  const key = await page.evaluate((n) => localStorage.getItem(`agon:invite:${n}`), id);
  if (!key) throw new Error("The founder has no seat link.");

  const ctx = await page.context().browser()!.newContext({ viewport: { width: 1280, height: 860 } });
  try {
    const friend = await ctx.newPage();
    await virtualAuthenticator(friend);
    await friend.goto(`${web}/me`);
    await friend.getByRole("button", { name: "Pick your name" }).click();
    await friend.getByLabel("Fighter name").first().fill(await freeName(web, name));
    await friend.getByRole("button", { name: /Create my passkey account/ }).first().click();
    await waitText(friend, "Room wallet", 180_000);
    await friend.waitForFunction("Object.values(localStorage).some((v) => /Funded /.test(v))", undefined, { timeout: 120_000 });
    await friend.goto(`${web}/squads/${id}#k=${key}`);
    await friend.getByRole("button", { name: "Join this squad" }).click({ timeout: 60_000 });
    await friend.locator(".key.you").waitFor({ timeout: 120_000 });
    await page.getByRole("button", { name: "Fund vault" }).waitFor({ timeout: 120_000 });
    const full = await agon.squads.get(BigInt(id));
    const bots = await agon.season.houseNames(full.members.map((m) => m.address));
    if (!full.vault || bots.filter(Boolean).length !== 1 || full.members.filter((m) => m.key.length > 65).length !== 2) throw new Error("Expected a vault with two passkeys and one house bot.");
  } finally {
    await ctx.close();
  }
}
