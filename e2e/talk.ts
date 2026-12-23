/**
 * Four passkey players start a squad and talk in it, on Stellar testnet and on this game's own server. Three hold a key
 * to the vault, the fourth joins the talk through the captain's link. Every message is typed into the page and signed
 * by its author's chat key; the challenge in it is a real clash that another player takes from the chat.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/talk.ts <out-dir> [--keep=<file>]
 *
 * With --keep the four passkeys and the squad's number stay on disk, and the next run picks them up instead of making
 * new ones. They are throwaway testnet accounts; the file is for the machine that made them.
 */
import { chromium } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { DESK, WEB, at, bar, fail, kept, open, out, player, save, say, sticker, type } from "./players.ts";
import { shut } from "./shut.ts";

async function main() {
  const crowd = await chromium.launch({ channel: "chrome", headless: true });
  const seat = (viewport = { width: 1280, height: 860 }) => crowd.newContext({ viewport });
  try {
    const kai = await player(await seat(DESK), "Kai");
    const [noa, ren, ivy] = await Promise.all((["Noa", "Ren", "Ivy"] as const).map(async (n) => player(await seat(), n)));

    // The app reads this list, and a dev server reloads the page when it changes. So all four at once, before the squad.
    if (!kept.squad) for (const p of [kai, noa, ren, ivy]) noteScriptAccount(p.address, "pnpm demo");
    await kai.page.waitForTimeout(2500);

    // --- the squad, on chain ---
    if (!kept.squad) {
      await kai.page.goto(`${WEB}/play/squads`);
      await kai.page.getByLabel("Squad name").fill("Night Shift");
      await kai.page.getByRole("button", { name: "Start squad" }).click();
      await kai.page.waitForURL(/\/squads\/\d+/, { timeout: 120_000 }).catch((e) => fail(kai, "starting the squad", e));
      kept.squad = /squads\/(\d+)/.exec(kai.page.url())![1];
      const id = kept.squad;
      say("Kai", `squad #${id}`);
      await kai.page.goto(`${WEB}/squads/${id}/vault`);
      // Two browsers fight over one clipboard, so the links are read from the page.
      await kai.page.getByRole("button", { name: "Copy the invite link" }).waitFor({ timeout: 40_000 }).catch((e) => fail(kai, "no invite link", e));
      const seats = `${WEB}/squads/${id}#k=${await kai.page.evaluate(`localStorage.getItem("agon:invite:${id}")`)}`;
      for (const p of [noa, ren]) {
        await p.page.goto(seats);
        await p.page.getByRole("button", { name: "Join this squad" }).click({ timeout: 60_000 });
        await p.page.waitForFunction("!!document.querySelector('.key.you')", undefined, { timeout: 120_000 }).catch((e) => fail(p, "taking a key", e));
        say(p.name, "holds a key");
      }
      await kai.page.getByLabel("XLM to send to the vault").waitFor({ timeout: 90_000 });
      await kai.page.getByLabel("XLM to send to the vault").fill("10");
      await kai.page.getByRole("button", { name: "Fund vault" }).click();
      await kai.page.waitForFunction("/10\\s*\\.00/.test(document.querySelector('.squad-money')?.innerText ?? '')", undefined, { timeout: 120_000 }).catch((e) => fail(kai, "funding the vault", e));
      say("Kai", "vault has 10 XLM");
      save();
    }
    const id = kept.squad!;

    // --- the talk ---
    for (const p of [kai, noa, ren]) {
      await p.page.goto(`${WEB}/squads/${id}/general`);
      await p.page.getByRole("button", { name: "Use passkey" }).waitFor({ timeout: 40_000 }).catch((e) => fail(p, "no passkey button", e));
      if (p === kai) await p.page.screenshot({ path: `${out}/gate-1440.jpg`, type: "jpeg", quality: 88 });
      await open(p);
    }
    await type(kai, "vault's open and there's 10 XLM in it");
    await type(noa, "three keys, two to move it. I like that");
    await sticker(ren, "Charge");
    // The fourth has no key. The captain's link lets her into the talk.
    await kai.page.getByRole("button", { name: "Invite", exact: true }).click();
    await kai.page.getByRole("button", { name: "Copy an invite link" }).click();
    const link = await kai.page.getByLabel("Invite link").inputValue({ timeout: 20_000 }).catch((e) => fail(kai, "making the link", e));
    await kai.page.getByRole("button", { name: "Close" }).click();
    await ivy.page.goto(link);
    await ivy.page.getByRole("button", { name: "Join the talk" }).click({ timeout: 40_000 }).catch((e) => fail(ivy, "no way in", e));
    await ivy.page.locator(".writer textarea").waitFor({ timeout: 60_000 }).catch((e) => fail(ivy, "joining the talk", e));
    say("Ivy", "joined the talk with the link");
    await type(ivy, "hey! no key for me, I'm here to watch");
    await bar(kai, "no key for me", "Reply");
    await type(kai, `${at(ivy)} best seat in the house`);
    await bar(noa, "three keys", "React 🔥").catch(() => undefined);
    await bar(ren, "best seat", "React 😂");
    await bar(ivy, "best seat", "React 😂");

    // --- a real fight, thrown and taken in the chat ---
    await noa.page.getByRole("button", { name: "Add something" }).click();
    await noa.page.getByRole("menuitem", { name: "Challenge" }).click();
    await noa.page.locator(".sheet").getByRole("button", { name: /BTC|Bitcoin/ }).first().click();
    await noa.page.getByRole("button", { name: "Challenge everyone here" }).click();
    await noa.page.locator(".cc").last().waitFor({ timeout: 120_000 }).catch((e) => fail(noa, "throwing the challenge", e));
    say("Noa", "threw a challenge");
    await type(noa, "BTC up. who says no?");
    await kai.page.waitForTimeout(1500);
    await kai.page.screenshot({ path: `${out}/open-1440.jpg`, type: "jpeg", quality: 88 });
    await ren.page.locator(".cc").last().getByRole("button", { name: /Fight it/ }).click().catch((e) => fail(ren, "no way to take it", e));
    await kai.page.waitForFunction("[...document.querySelectorAll('.cc')].at(-1)?.innerText.includes('Ren')", undefined, { timeout: 120_000 }).catch((e) => fail(ren, "taking the challenge", e));
    say("Ren", "took it");
    await type(ren, "me");
    await type(ivy, "🍿");
    await noa.page.goto(`${WEB}/squads/${id}/calls`);
    await noa.page.locator(".writer textarea").waitFor();
    await type(noa, "I'm on BTC up until the bell");
    await kai.page.waitForTimeout(2500);

    await kai.page.screenshot({ path: `${out}/squad-1440.jpg`, type: "jpeg", quality: 92 });
    console.log(JSON.stringify({ id, path: `/squads/${id}/general`, players: Object.fromEntries([kai, noa, ren, ivy].map((p) => [p.name, p.address])) }));
  } finally {
    await shut(crowd);
  }
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
