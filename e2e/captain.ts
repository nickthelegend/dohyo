/**
 * What a captain can do in a squad, done in the real pages against this game's own server, with the players e2e/talk.ts
 * left behind: a friend's mention, an own message taken back, somebody else's removed, a new channel with slow mode, a
 * new crest, and a friend removed, who then can't read the talk any more until a new link lets them in again.
 *
 *   npx tsx e2e/captain.ts <out-dir> --keep=<the file e2e/talk.ts wrote>
 */
import { chromium } from "@playwright/test";
import { DESK, WEB, at, bar, channel, fail, kept, open, out, player, say, type } from "./players.ts";
import { shut } from "./shut.ts";

const ok = (yes: unknown, what: string) => {
  if (!yes) throw new Error(`not so: ${what}`);
  say("ok", what);
};
async function main() {
  const id = kept.squad;
  if (!id || !kept.players.Ivy) throw new Error("Run e2e/talk.ts with the same --keep file first.");
  const crowd = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const kai = await player(await crowd.newContext({ viewport: DESK }), "Kai");
    const ivy = await player(await crowd.newContext({ viewport: DESK }), "Ivy");
    const talk = `${WEB}/squads/${id}/general`;
    const stamp = Date.now().toString(36).slice(-4);
    await kai.page.goto(talk);
    await open(kai);
    await ivy.page.goto(`${WEB}/squads/${id}/wars`);
    await open(ivy);

    // A mention finds its way to somebody reading another channel.
    await type(kai, `${at(ivy)} look at this ${stamp}`);
    await ivy.page.locator(".chan .badge, .rail-item .badge").first().waitFor({ timeout: 15_000 }).catch((e) => fail(ivy, "no badge for a mention", e));
    ok(true, "a mention shows as a badge while Ivy reads another channel");
    await channel(ivy, "general");
    await ivy.page.waitForFunction("!document.querySelector('.chan .badge')", undefined, { timeout: 15_000 }).catch((e) => fail(ivy, "the badge stays after reading", e));
    ok(true, "and goes once it is read");
    await ivy.page.locator(".writer textarea").pressSequentially("so", { delay: 60 });
    await kai.page.waitForFunction(`(document.querySelector('.typing')?.innerText ?? '').includes("${ivy.name} is typing")`, undefined, { timeout: 10_000 }).catch((e) => fail(kai, "typing", e));
    ok(true, "Kai sees Ivy typing");
    await ivy.page.locator(".writer textarea").fill("");

    // Fast, as people do it: half a sentence here, a click on another channel, and on with the keys without a click into its
    // field. All of it belongs there, and the half sentence stays here.
    await ivy.page.locator(".writer textarea").fill("half a thought");
    const fast = `straight on ${stamp}`;
    await ivy.page.getByRole("link", { name: /calls/ }).first().click();
    // The field takes keys 8 to 36 ms after the click, measured. A hand needs longer than this to get from the mouse to them.
    await ivy.page.waitForTimeout(100);
    await ivy.page.keyboard.type(fast, { delay: 12 });
    await ivy.page.keyboard.press("Enter");
    // By this run's stamp: the channel still has the sentences of earlier runs.
    const said = ivy.page.locator(".msg:not(.sending) .say", { hasText: stamp }).last();
    await said.waitFor({ timeout: 15_000 }).catch((e) => fail(ivy, "typing right after the click", e));
    const [words, title] = [(await said.innerText()).trim(), (await ivy.page.locator(".chan-head h2").innerText()).trim()];
    ok(words === fast && title === "calls", `whoever types right after the click writes there, every letter: "${words}" in #${title}`);
    await channel(ivy, "general");
    ok((await ivy.page.locator(".writer textarea").inputValue()) === "half a thought" && !(await ivy.page.locator(".chat").innerText()).includes(fast), "what was begun in the first channel is still there, and nothing else is");
    await ivy.page.locator(".writer textarea").fill("");

    // Deleting: your own, and as captain anybody's.
    await type(kai, `typo ${stamp}`);
    await bar(kai, `typo ${stamp}`, "More");
    await kai.page.getByRole("button", { name: "Delete" }).click();
    await kai.page.waitForFunction(`!document.querySelector('.chat').innerText.includes('typo ${stamp}')`, undefined, { timeout: 15_000 });
    await type(ivy, `spam ${stamp}`);
    await kai.page.locator(".msg", { hasText: `spam ${stamp}` }).waitFor({ timeout: 15_000 });
    await bar(kai, `spam ${stamp}`, "More");
    await kai.page.getByRole("button", { name: "Delete" }).click();
    await ivy.page.waitForFunction("document.querySelector('.chat').innerText.includes('Removed by the captain')", undefined, { timeout: 15_000 }).catch((e) => fail(ivy, "removed by the captain", e));
    ok(true, "your own message goes, and the captain can remove a friend's");

    // The squad's settings.
    await kai.page.getByRole("button", { name: "Squad settings" }).click();
    const sheet = kai.page.locator(".sheet");
    await sheet.getByLabel("New channel").fill(`night-${stamp}`);
    await sheet.getByRole("button", { name: "Add" }).click();
    await sheet.getByRole("button", { name: new RegExp(`night-${stamp}`) }).click();
    await sheet.getByRole("group", { name: `Wait between messages in night-${stamp}` }).getByRole("button", { name: "30s", exact: true }).click();
    await sheet.locator(".set-chan", { hasText: `night-${stamp}` }).getByText("Slow 30s").waitFor({ timeout: 15_000 }).catch((e) => fail(kai, "slow mode", e));
    await kai.page.screenshot({ path: `${out}/settings-1440.jpg`, type: "jpeg", quality: 88 });
    await channel(ivy, `night-${stamp}`);
    await type(ivy, "first one here");
    await ivy.page.getByRole("status", { name: /^Wait \d+ seconds$/ }).waitFor({ timeout: 10_000 }).catch((e) => fail(ivy, "no countdown in slow mode", e));
    await ivy.page.locator(".writer textarea").fill("too soon");
    await ivy.page.locator(".writer textarea").press("Enter");
    await ivy.page.waitForTimeout(1_500);
    ok((await ivy.page.locator(".writer textarea").inputValue()) === "too soon" && !(await ivy.page.locator(".chat").innerText()).includes("Not sent"), "slow mode counts down for a friend, and what is written too soon stays in the field");
    await ivy.page.screenshot({ path: `${out}/slow-1440.jpg`, type: "jpeg", quality: 88 });
    await sheet.getByRole("button", { name: "Remove" }).click();
    await sheet.getByRole("button", { name: /Yes, remove it/ }).click();
    await ivy.page.waitForFunction(`![...document.querySelectorAll('.chan')].some((x) => x.innerText.includes('night-${stamp}'))`, undefined, { timeout: 20_000 }).catch((e) => fail(ivy, "the removed channel stays", e));
    ok(true, "a channel comes and goes for everybody");
    await kai.page.getByRole("button", { name: "Close" }).click();

    // Out, and in again.
    await kai.page.locator(".srv-lobby").getByText("Ivy").click();
    await kai.page.getByRole("button", { name: "Remove from the squad" }).click();
    await kai.page.getByRole("button", { name: "Yes, remove Ivy" }).click();
    await ivy.page.waitForFunction("!document.querySelector('.writer textarea')", undefined, { timeout: 20_000 }).catch((e) => fail(ivy, "still in the talk after being removed", e));
    await ivy.page.goto(talk);
    await ivy.page.waitForTimeout(6_000);
    ok(!(await ivy.page.locator(".writer textarea").isVisible()), "somebody removed is out of the talk, also after a reload");
    await kai.page.getByRole("button", { name: "Invite", exact: true }).click();
    await kai.page.getByRole("button", { name: "Copy an invite link" }).click();
    const link = await kai.page.getByLabel("Invite link").inputValue({ timeout: 20_000 });
    await ivy.page.goto("about:blank");
    await ivy.page.goto(link);
    await ivy.page.getByRole("button", { name: "Join the talk" }).click({ timeout: 40_000 }).catch((e) => fail(ivy, "no way back in", e));
    await ivy.page.locator(".writer textarea").waitFor({ timeout: 60_000 }).catch((e) => fail(ivy, "coming back", e));
    ok(true, "a new link lets them in again");
  } finally {
    await shut(crowd);
  }
}
main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
