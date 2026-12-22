/**
 * How a real fight begins, on testnet: somebody on a phone opens one against a friend and stands there beside an empty
 * corner, the friend opens the link on a computer, takes the corner and leaps into the ring on both screens. Two people
 * with passkey accounts made here. Needs the game server (AGON_KEEPER=off is enough) and the app:
 *
 *   npx tsx e2e/entrance.ts <out-dir> [--keep=<file>] [--bell]
 *
 * --bell stays until the opening bell, five to ten minutes later.
 */
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { noteScriptAccount } from "../scripts/lib.ts";
import { DESK, WEB, fail, out, player, say, type Player } from "./players.ts";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
let bad = 0;
const no = (who: string, what: string) => (bad++, say(`BAD ${who}`, what));
interface Look {
  ring: string;
  a: { pose: string; x: number } | null;
  b: { pose: string; x: number } | null;
  top: number;
  hop: number;
  floor: number;
  h: number;
  shout?: string;
  clock?: string;
  over: number;
  tall: number;
}
const look = (p: Page) =>
  p.evaluate(`(() => {
    const ring = document.querySelector(".ring");
    const s = window.__bout?.see();
    const brief = (m) => m && { pose: m.pose, x: Math.round(m.x) };
    return ring && s && { ring: ring.dataset.ring, a: brief(s.a), b: brief(s.b), top: s.top, hop: s.hop, floor: s.floor, h: ring.clientHeight, shout: ring.querySelector(".shout")?.textContent, clock: document.querySelector(".st-clock")?.textContent, over: document.documentElement.scrollWidth - innerWidth, tall: document.documentElement.scrollHeight - innerHeight };
  })()`) as Promise<Look | null>;
const shot = (p: Player, what: string) => p.page.screenshot({ path: `${out}/enter-${p.name}-${what}.jpg`, type: "jpeg", quality: 88 });
async function until(p: Player, what: string, yes: (x: Look) => boolean, ms: number): Promise<Look> {
  for (const end = Date.now() + ms; ; await p.page.waitForTimeout(40)) {
    const x = await look(p.page);
    if (x && yes(x)) return x;
    if (Date.now() > end) return fail(p, what, new Error(`not after ${ms / 1000} s, the ring says ${JSON.stringify(x)}`));
  }
}
const fits = (p: Player, x: Look) => (x.over > 0 || x.tall > 0) && no(p.name, `${x.over} px too wide, ${x.tall} px too tall`);

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const rin = await player(await browser.newContext(PHONE), "Rin");
  const sora = await player(await browser.newContext({ viewport: DESK }), "Sora");
  for (const p of [rin, sora]) {
    noteScriptAccount(p.address, "pnpm test:browser");
    p.page.on("pageerror", (e) => no(p.name, `page error: ${e.message}`));
  }

  await rin.page.goto(`${WEB}/play/clash?against=${sora.address}`);
  await rin.page.getByRole("button", { name: "1 XLM each" }).click({ timeout: 40_000 }).catch((e) => fail(rin, "picking a stake", e));
  await rin.page.getByRole("button", { name: /^Send it/ }).click({ timeout: 40_000 }).catch((e) => fail(rin, "no button to open it", e));
  await rin.page.waitForURL(/\/clash\/\d+/, { timeout: 120_000 }).catch((e) => fail(rin, "opening the fight", e));
  const path = new URL(rin.page.url()).pathname;
  say(rin.name, `opened ${path}`);
  const alone = await until(rin, "the ring with one of them", (x) => x.ring === "rest" && !!x.a, 60_000);
  if (alone.b) no(rin.name, "somebody stands in the empty corner");
  await rin.page.waitForTimeout(1_800);
  fits(rin, alone);
  await shot(rin, "1-empty-corner");
  await sora.page.goto(WEB + path);
  await until(sora, "the ring with one of them", (x) => !!x.a && !x.b, 60_000);
  await sora.page.waitForTimeout(1_800);
  await shot(sora, "1-empty-corner");

  // Both watch from the same moment: whoever comes is in the air before they stand.
  await sora.page.getByRole("button", { name: /and fight$/ }).click({ timeout: 40_000 }).catch((e) => fail(sora, "taking the corner", e));
  await Promise.all(
    [rin, sora].map(async (p) => {
      const first = await until(p, "the rival", (x) => !!x.b, 120_000);
      const seen = [first];
      for (let i = 0; i < 4; i++) {
        await shot(p, `2-arrival-${i + 1}`);
        await p.page.waitForTimeout(130);
        seen.push((await look(p.page))!);
      }
      const high = Math.max(...seen.map((x) => x.hop));
      say(p.name, `the rival came at ${seen.map((x) => x.b?.x).join(", ")} px, ${Math.round(high)} units off the ground`);
      if (high < 20) no(p.name, "the rival was just there, nobody saw them leap in");
      await p.page.waitForTimeout(1_600);
      const both = (await look(p.page))!;
      if (both.a?.pose !== "ready" || both.b?.pose !== "ready") no(p.name, `they stand there as ${both.a?.pose} and ${both.b?.pose}`);
      fits(p, both);
      say(p.name, `both ready, ${both.clock} to the bell`);
      await shot(p, "3-both");
    }),
  );

  if (process.argv.includes("--bell"))
    await Promise.all(
      [rin, sora].map(async (p) => {
        await until(p, "the last seconds", (x) => x.ring === "ready" || x.ring === "live", 660_000);
        for (let i = 0; i < 9; i++) {
          await shot(p, `4-bell-${i + 1}`);
          await p.page.waitForTimeout(650);
        }
        const x = await until(p, "the fight", (l) => l.ring === "live", 30_000);
        say(p.name, `the bell rang: ${x.a?.pose} and ${x.b?.pose}`);
      }),
    );
} finally {
  await browser.close();
}
say("all", bad ? `${bad} things wrong` : "good");
process.exit(bad ? 1 : 0);
