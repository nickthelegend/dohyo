/**
 * One squad calls another out, and the other accepts: two captains in separate browsers, each with a friend and
 * one house bot in their squad. Every step is a tap in the real pages, and both votes go through the server's signing inbox.
 *
 *   pnpm start                        (in another terminal)
 *   npx tsx e2e/callout.ts <out-dir> [--unanswered]
 *
 * With --unanswered nobody accepts, so there is no fight, and every state is looked at on a phone.
 */
import { chromium } from "@playwright/test";
import { Agon, statusOf } from "../packages/sdk/src/index.ts";
import { noteScriptAccount } from "../scripts/lib.ts";
import { DESK, WEB, fail, out, player, say, type Player } from "./players.ts";
import { AUDIT } from "./audit.ts";
import { bad, look } from "./look.ts";
import { fillWithFriend } from "./squad-seats.ts";
import { shut } from "./shut.ts";

const STAKE = "2";
/** As long as a squad's name may be, because it has to fit wherever it stands. */
const LONG = "Paper Cranes of the Eastern Bay";
const CALLS = "Night Shift of the Northern Gate";
const unanswered = process.argv.includes("--unanswered");
async function squad(p: Player, name: string): Promise<string> {
  await p.page.goto(`${WEB}/play/squads`);
  await p.page.getByLabel("Squad name").fill(name);
  await p.page.getByRole("button", { name: "Start squad" }).click();
  await p.page.waitForURL(/\/squads\/\d+/, { timeout: 120_000 }).catch((e) => fail(p, "starting the squad", e));
  const id = /squads\/(\d+)/.exec(p.page.url())![1];
  await p.page.goto(`${WEB}/squads/${id}/vault`);
  await fillWithFriend(p.page, name === CALLS ? "Ren" : "Noa").catch((e) => fail(p, "seating a bot and a friend", e));
  await p.page.getByRole("button", { name: "Fund vault" }).click({ timeout: 120_000 }).catch((e) => fail(p, "no vault to fund", e));
  await p.page.waitForFunction("/5\\s*\\.00/.test(document.querySelector('.squad-money')?.innerText ?? '')", undefined, { timeout: 120_000 }).catch((e) => fail(p, "funding the vault", e));
  say(p.name, `squad #${id}, ${name}, with 5 XLM in its vault`);
  return id;
}

async function main() {
  const crowd = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const kai = await player(await crowd.newContext({ viewport: DESK }), "Kai");
    const ivy = await player(await crowd.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }), "Ivy");
    for (const p of [kai, ivy]) {
      noteScriptAccount(p.address, "pnpm demo");
      p.page.on("request", (r) => {
        const path = new URL(r.url()).pathname;
        if (r.method() === "POST" && /\/proposals/.test(path)) say(p.name, `${path.replace(/^.*\/squads/, "squads")} ${r.headers().authorization ? "signed in" : "NOT SIGNED IN"}`);
      });
    }
    const [mine, theirs] = await Promise.all([squad(kai, CALLS), squad(ivy, LONG)]);

    await kai.page.goto(`${WEB}/squads/${theirs}`);
    await kai.page.getByRole("button", { name: "Fight this squad" }).first().click({ timeout: 60_000 }).catch((e) => fail(kai, "no call-out button", e));
    const sheet = kai.page.locator(".sheet");
    await sheet.getByRole("button", { name: `${STAKE} XLM each`, exact: true }).click({ timeout: 20_000 }).catch((e) => fail(kai, "picking a stake", e));
    await kai.page.screenshot({ path: `${out}/callout-sheet.jpg`, type: "jpeg", quality: 85 });
    if (unanswered) await look(kai.page, "callout-sheet");
    await sheet.getByRole("button", { name: `Sign for ${CALLS}` }).click({ timeout: 20_000 }).catch((e) => fail(kai, "no button to sign", e));
    await kai.page.waitForURL(new RegExp(`/squads/${mine}/(wars|vault)`), { timeout: 120_000 }).catch((e) => fail(kai, "calling out", e));
    const card = kai.page.locator(".srv-main").getByText("Called out").last();
    await card.waitFor({ timeout: 40_000 }).catch((e) => fail(kai, "the call-out in the caller's own channel", e));
    await kai.page.waitForTimeout(3_000);
    if (!new RegExp(`/squads/${mine}/wars`).test(kai.page.url()) || !(await card.isVisible())) await fail(kai, "the caller doesn't stay in the own channel", new Error(kai.page.url()));
    say("Kai", `called ${LONG} out, and sees it in ${new URL(kai.page.url()).pathname}`);

    await ivy.page.goto(`${WEB}/squads/${theirs}/wars`);
    const chat = ivy.page.getByRole("button", { name: "Use passkey" });
    await chat.click({ timeout: 40_000 }).catch((e) => fail(ivy, "opening the chat", e));
    const accept = ivy.page.getByRole("button", { name: `Put in ${STAKE} XLM for ${LONG}` });
    await accept.waitFor({ timeout: 60_000 }).catch((e) => fail(ivy, "no challenge to accept", e));
    const { cut, spill } = await ivy.page.evaluate<Record<"cut" | "spill", [string, string][]>>(AUDIT);
    const broken = [...cut, ...spill].filter(([words]) => /^(Put in|Sign|View)/.test(words));
    if (broken.length) await fail(ivy, `a button's words are cut off: ${broken.map(([words, by]) => `"${words}" by ${by}`).join(", ")}`, new Error("see the picture"));
    await kai.page.screenshot({ path: `${out}/callout-kai.jpg`, type: "jpeg", quality: 85 });
    await ivy.page.screenshot({ path: `${out}/callout-ivy.jpg`, type: "jpeg", quality: 85 });
    const clash = BigInt(/\/clash\/(\d+)/.exec((await ivy.page.locator("a[href*='/clash/']").last().getAttribute("href", { timeout: 20_000 })) ?? "")?.[1] ?? 0);
    if (unanswered) {
      await look(kai.page, "callout-sent");
      await look(ivy.page, "callout-received");
      await ivy.page.goto(`${WEB}/clash/${clash}`);
      await ivy.page.locator(".ring").waitFor({ timeout: 60_000 });
      await ivy.page.waitForTimeout(3_500);
      await look(ivy.page, "callout-fight", { whole: true, fight: true });
      await ivy.page.goto(`${WEB}/squads/${theirs}/vault`);
      await ivy.page.locator(".squad-money").waitFor({ timeout: 60_000 });
      await ivy.page.waitForTimeout(3_500);
      await look(ivy.page, "callout-vault", { whole: true });
      say("all", bad() ? `${bad()} states to look at` : "nothing lies on anything, nothing too wide");
      if (bad()) process.exitCode = 1;
      return;
    }
    await accept.click();

    const agon = new Agon();
    for (let i = 0; ; i++) {
      const c = await agon.clash.get(clash);
      if (statusOf(c.status) === "Matched") {
        say("chain", `clash #${clash} is on: ${c.a.market.symbol} ${c.a.up ? "up" : "down"} against ${c.b.market.symbol} ${c.b.up ? "up" : "down"}, ${c.stake / 10_000_000n} XLM each, bell at ${new Date(Number(c.start_ts) * 1000).toISOString().slice(11, 16)} UTC`);
        break;
      }
      if (i > 30) await fail(ivy, "accepting", new Error(`clash #${clash} is still ${statusOf(c.status)}`));
      await ivy.page.waitForTimeout(3_000);
    }
    await ivy.page.waitForTimeout(4_000);
    await ivy.page.screenshot({ path: `${out}/callout-accepted.jpg`, type: "jpeg", quality: 85 });
  } finally {
    await shut(crowd);
  }
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
