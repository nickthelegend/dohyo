/**
 * How a real fight begins, on testnet: somebody on a phone opens one against a friend and stands there beside an empty
 * corner, the friend opens the link on a computer, takes the corner and leaps into the ring on both screens. Two people
 * with passkey accounts made here. Needs the game server (DOHYO_KEEPER=off is enough) and the app:
 *
 *   npx tsx e2e/entrance.ts <out-dir> [--keep=<file>] [--uncounted] [--bell | --end=<fight>]
 *
 * --uncounted fights for half an XLM, which the Season contract never counts. The app offers no stake that small, so a
 * throwaway account opens such a fight and calls it off again, and Rin opens hers from that one, as a rematch.
 * --bell stays until the opening bell, five to ten minutes later. --end brings the two back for the end of the fight they
 * opened earlier (same --keep): the throw, the winner pressing "Settle now" because no keeper runs, and how it was won
 * turning up on both screens without a reload.
 */
import { chromium } from "@playwright/test";
import type { Page } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";
import { Agon, STROOPS, TESTNET, nextBoundary, sendWithKeypair, type Side } from "../packages/sdk/dist/index.js";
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

/** In every frame until the end: how far the white marker of Fight / BTC / ETH is outside its bar, and how far the bar went. */
const MARKER = `(() => {
  const m = (window.__marker = { off: 0, moved: 0, n: 0 });
  let first;
  const step = () => {
    const bar = document.querySelector(".track .seg.has-pill")?.getBoundingClientRect();
    const pill = document.querySelector(".track .seg.has-pill .m-pill")?.getBoundingClientRect();
    if (bar && pill) {
      first ??= bar.top;
      m.n++;
      m.moved = Math.max(m.moved, Math.abs(bar.top - first));
      m.off = Math.max(m.off, bar.top - pill.top, pill.bottom - bar.bottom, bar.left - pill.left, pill.right - bar.right);
    }
    requestAnimationFrame(step);
  };
  step();
})()`;

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] });
try {
  const rin = await player(await browser.newContext(PHONE), "Rin");
  const sora = await player(await browser.newContext({ viewport: DESK }), "Sora");
  for (const p of [rin, sora]) {
    noteScriptAccount(p.address, "pnpm test:browser");
    p.page.on("pageerror", (e) => no(p.name, `page error: ${e.message}`));
  }
  const ends = process.argv.find((a) => a.startsWith("--end="))?.slice(6);
  if (ends) await end(rin, sora, ends);
  else await begin(rin, sora);
} finally {
  await browser.close();
}
say("all", bad ? `${bad} things wrong` : "good");
process.exit(bad ? 1 : 0);

async function end(rin: Player, sora: Player, id: string) {
  const both = [rin, sora];
  const results = await Promise.all(
    both.map(async (p) => {
      await p.page.goto(`${WEB}/clash/${id}`);
      await p.page.waitForSelector(".ring.on", { timeout: 60_000 });
      await p.page.evaluate(MARKER);
      const x = await until(p, "the result", (l) => l.ring === "over" || l.ring === "even", 420_000);
      for (const [ms, what] of [[150, "throw"], [450, "flying"], [700, "landed"], [600, "jump"], [1_300, "winner"]] as const) await p.page.waitForTimeout(ms), await shot(p, `5-${what}`);
      const after = (await look(p.page))!;
      fits(p, after);
      say(p.name, `#${id}: ${after.clock}`);
      const m = (await p.page.evaluate("window.__marker")) as { off: number; moved: number; n: number };
      if (!m.n) say(p.name, "came too late to see the tabs move");
      else say(p.name, `the tabs moved ${Math.round(m.moved)} px at the bell, their marker was ${Math.round(m.off)} px outside them at most, ${m.n} frames`);
      if (m.off > 1) no(p.name, "the marker of the tabs flew out of its bar");
      return { p, tie: x.ring === "even", won: /^You win/.test(after.clock ?? "") };
    }),
  );
  if (results.some((r) => r.tie)) return say("all", "a tie: nobody was thrown, so there is no name for it");
  const winner = results.find((r) => r.won)?.p;
  if (!winner || results.every((r) => r.won)) return no("all", "the two screens don't agree on who won");
  await winner.page.getByRole("button", { name: "Settle now" }).click({ timeout: 120_000 }).catch((e) => fail(winner, "settling the fight", e));
  say(winner.name, "won, and pressed \"Settle now\"");
  const pressed = Date.now();
  const names = await Promise.all(
    both.map(async (p) => {
      const way = p.page.locator(".st-way");
      await way.waitFor({ timeout: 240_000 }).catch(() => no(p.name, "nobody said how it was won"));
      const name = (await way.innerText({ timeout: 1_000 }).catch(() => "")).trim();
      if (name) say(p.name, `"${name}" ${((Date.now() - pressed) / 1000).toFixed(1)} s after settling, without a reload`);
      await p.page.waitForTimeout(700);
      await shot(p, "6-way");
      fits(p, (await look(p.page))!);
      return name;
    }),
  );
  if (names[0] !== names[1]) no("all", `one screen says "${names[0]}", the other "${names[1]}"`);
}

/** A fight for half an XLM each that nobody is in any more. */
async function half(): Promise<bigint> {
  const kp = Keypair.random();
  noteScriptAccount(kp.publicKey(), "pnpm test:browser");
  const paid = await fetch(`${TESTNET.friendbot}?addr=${kp.publicKey()}`);
  if (!paid.ok) throw new Error(`friendbot answers ${paid.status}, so nobody can open the small fight`);
  const { clash } = new Agon(kp.publicKey());
  const up = (symbol: string): Side => ({ market: { feed: 0, symbol }, up: true });
  const { result: id } = await sendWithKeypair<bigint>(clash.h, await clash.open({ creator: kp.publicKey(), a: up("BTC"), b: up("ETH"), stake: STROOPS / 2n, startTs: nextBoundary(360), rounds: 1 }), kp);
  await sendWithKeypair(clash.h, await clash.cancel(id), kp);
  say("all", `#${id} for half an XLM each was opened and called off`);
  return id;
}

async function begin(rin: Player, sora: Player) {
  const small = process.argv.includes("--uncounted") && (await half());
  await rin.page.goto(`${WEB}/play/clash?${small ? `rematch=${small}&` : ""}against=${sora.address}`);
  await rin.page.getByRole("button", { name: small ? "0.5 XLM each" : "1 XLM each", exact: true }).click({ timeout: 40_000 }).catch((e) => fail(rin, "picking a stake", e));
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
}
