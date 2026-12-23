/**
 * Every practice game, played to its end on real prices, at a phone's size and a desk's. At the end the result has to
 * stand there with your fighter beside it, the clock and the buttons have to be gone, and nothing may lie on "Again".
 * Mines is played three times, for the three ways a fighter can take it, and has to show where the four worst coins were.
 * No account, no contract, no stake.
 *
 * With --still the browser asks for less movement: then the four turn over at once and the fighter doesn't hop.
 *
 *   npx tsx e2e/practice.ts <out-dir> [--only=mines,rocket] [--size=390] [--phone=664] [--still]
 */
import "../packages/sdk/src/old-names.ts";
import { chromium, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { shut } from "./shut.ts";

const WEB = process.env.DOHYO_WEB ?? "http://localhost:5190";
const out = process.argv[2];
if (!out || out.startsWith("--")) throw new Error("usage: tsx e2e/practice.ts <out-dir> [--only=<games>] [--size=<width>]");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = arg("only")?.split(",");
const size = Number(arg("size") ?? 0);
const still = process.argv.includes("--still");
mkdirSync(out, { recursive: true });

const button = (p: Page, name: RegExp | string) => p.getByRole("button", { name });
const over = (p: Page, ms = 60_000) => p.locator(".g-end").waitFor({ timeout: ms });
const ended = async (p: Page) => (await p.locator(".g-end").count()) > 0;
const board = async (p: Page) => (await p.locator(".board").boundingBox())!;
/** Taps coins until one of the four worst turns up or `n` are open. */
async function tapCoins(p: Page, n: number) {
  for (let i = 0; i < n && !(await p.locator(".g-mines .mine").count()); i++) {
    await p.locator(".g-mines button:not(.open):not(:disabled)").nth((i * 5) % 4).click();
    await p.waitForTimeout(150);
  }
}

const PLAY: Record<string, (p: Page) => Promise<void>> = {
  async "tap-grid"(p) {
    const r = await board(p);
    for (const [x, y] of [[0.5, 0.45], [0.62, 0.55], [0.62, 0.4], [0.75, 0.5], [0.86, 0.6]]) {
      await p.mouse.click(r.x + r.width * x, r.y + r.height * y);
      await p.waitForTimeout(300);
    }
  },
  async "draw-the-line"(p) {
    const r = await board(p);
    await p.mouse.move(r.x + r.width * 0.29, r.y + r.height * 0.5);
    await p.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await p.mouse.move(r.x + r.width * (0.29 + i * 0.027), r.y + r.height * (0.5 - 0.07 * Math.sin(i / 4)));
      await p.waitForTimeout(20);
    }
    await p.mouse.up();
  },
  async rocket(p) {
    await button(p, "Launch").click();
    await p.waitForTimeout(6_000);
    // It may have crashed by then: that is an end too.
    if (!(await ended(p))) await button(p, /Land with/).click({ timeout: 3_000 }).catch(() => undefined);
  },
  async "hot-streak"(p) {
    await button(p, "Up").click();
    await p.waitForTimeout(9_500);
    if (!(await ended(p))) await button(p, /Stop with/).click({ timeout: 1_000 }).catch(() => button(p, "Down").click());
  },
  async "safe-zone"(p) {
    await button(p, /Go for/).click();
  },
  async "path-pick"(p) {
    await button(p, /Leg 2/).click();
    await button(p, /Go for/).click();
  },
  async "candle-call"(p) {
    for (let i = 0; i < 5; i++) await button(p, i % 2 ? "Wick" : "Body").click({ timeout: 20_000 });
  },
  async "coin-race"(p) {
    await p.locator(".g-runners button").nth(1).click();
  },
  async rewind(p) {
    for (let i = 0; i < 8 && !(await ended(p)); i++) {
      await button(p, "Up").click();
      await p.waitForTimeout(4_000);
      const stop = button(p, /Stop with/);
      if (!(await ended(p)) && (await stop.count())) await stop.click();
      else if (!(await ended(p))) await button(p, /Next/).click();
      await p.waitForTimeout(400);
    }
  },
  async mines(p) {
    await tapCoins(p, 1);
    if (!(await p.locator(".g-mines .mine").count())) await button(p, /Stop with/).click();
  },
  async "more-or-less"(p) {
    await p.locator(".g-pair button").first().click();
    await p.waitForTimeout(2_200);
    if (!(await ended(p))) await button(p, /Stop with/).click();
  },
};

/** What is wrong with the end of a round, as somebody would see it. */
const LOOK = `(() => {
  const bad = [];
  const q = (s) => document.querySelector(s);
  const box = (e) => e.getBoundingClientRect();
  const seen = (e) => !!e && getComputedStyle(e).visibility !== "hidden" && e.getClientRects().length > 0;
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const [bar, man, words, again, dock] = [q(".g-end"), q(".g-man"), q(".g-end span"), q(".g-end .btn"), q(".g-dock")];
  if (seen(q(".g-left"))) bad.push("the clock still stands there");
  if (seen(dock)) bad.push("the buttons still stand there");
  if (box(bar).top > box(dock).top + 1) bad.push("the bar is lower than the buttons were");
  if (!man || !man.naturalWidth) bad.push("no fighter");
  else {
    if (meet(box(man), box(again)) || meet(box(man), box(words))) bad.push("the fighter covers something");
    if (box(man).left < 0 || box(man).bottom > box(bar).bottom + 1) bad.push("the fighter stands outside");
  }
  if (meet(box(words), box(again))) bad.push("the words run into Again");
  if (box(words).width + 0.5 < words.scrollWidth) bad.push("the words are cut");
  if (box(again).height < 44 || box(again).right > innerWidth) bad.push("Again can't be tapped");
  const n = Number(q(".g-end b").textContent);
  const how = q(".g-end i").textContent === "New best" ? "win" : n ? "ready" : "sit";
  if (man && !man.src.includes("-" + how + ".")) bad.push("the wrong pose: " + man.src.split("/").pop());
  if (document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight) bad.push("the page scrolls");
  const tiles = [...document.querySelectorAll(".g-mines button")];
  if (tiles.length) {
    const mines = tiles.filter((t) => t.matches(".mine"));
    if (mines.length !== 4) bad.push(mines.length + " of 4 mines shown");
    for (const t of mines) {
      if (!/^[A-Z0-9]+\\s*[+−][\\d.]+%$/.test(t.innerText.trim())) bad.push("a mine without its name and number: " + t.innerText);
      if (man && meet(box(t), box(man)) || meet(box(t), box(bar))) bad.push("a mine is covered");
    }
  }
  return { bad, n, how };
})()`;

let bad = 0;
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [w, h] of [[390, Number(arg("phone") ?? 844)], [1440, 900]] as const) {
    if (size && size !== w) continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: still ? "reduce" : "no-preference", ...(w < 900 ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}) });
    for (const [game, play] of Object.entries(PLAY)) {
      if (only && !only.includes(game)) continue;
      const p = await ctx.newPage();
      const errors: string[] = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const look = async (as: string) => {
        if (still && game === "mines") {
          // In the picture right after the first of them, all four are there.
          await p.locator(".g-mines .mine").first().waitFor({ timeout: 5_000 });
          await p.waitForTimeout(60);
          const n = await p.locator(".g-mines .mine").count();
          if (n !== 4) (bad++, console.log(`BAD ${w} ${as}: only ${n} of 4 mines at once, with less movement`));
        }
        await over(p);
        if (still) {
          const moves = await p.evaluate(`Promise.all([0, 40, 120, 240].map((ms) => new Promise((r) => setTimeout(() => r(Math.round(document.querySelector(".g-man").getBoundingClientRect().top)), ms)))).then((y) => new Set(y).size > 1)`);
          if (moves) (bad++, console.log(`BAD ${w} ${as}: the fighter moves, with less movement`));
        }
        await p.waitForTimeout(1_300);
        const got = (await p.evaluate(LOOK)) as { bad: string[]; n: number; how: string };
        const faults = [...got.bad, ...errors];
        bad += faults.length;
        console.log(`${faults.length ? "BAD" : "ok "} ${w} ${as}: ${got.n}, ${{ win: "new best", ready: "points", sit: "nothing" }[got.how]}${faults.map((f) => `\n      ${f}`).join("")}`);
        await p.screenshot({ path: `${out}/practice-${as.replaceAll(" ", "-")}-${w}.jpg`, type: "jpeg", quality: 86 });
        return got.how;
      };
      try {
        await p.goto(`${WEB}/practice/${game}`);
        await p.locator(".board-line, .g-lane, .g-old, .g-mines button, .g-pair button").first().waitFor({ state: "attached", timeout: 30_000 });
        await p.waitForTimeout(1_000);
        await play(p);
        const how = await look(game);
        if (game === "mines") {
          // Until each of the three has been seen: one coin and stop, once for a best and once more, then on until it's a bad one.
          const ways = new Set([how]);
          for (let i = 0; i < 20 && ways.size < 3; i++) {
            await button(p, "Again").click();
            await p.locator(".g-mines button:not(:disabled)").first().waitFor({ timeout: 30_000 });
            if (ways.has("win") && ways.has("ready")) await tapCoins(p, 13);
            else await play(p);
            await over(p);
            const again = await p.locator(".g-end i").innerText();
            const kind = again === "New best" ? "win" : again === "points" ? "ready" : "sit";
            if (!ways.has(kind)) ways.add(await look(`mines ${kind}`));
          }
          if (ways.size < 3) (bad++, console.log(`BAD ${w} mines: only ${[...ways].join(" and ")} came up in 21 rounds`));
        }
      } catch (e) {
        bad++;
        console.log(`BAD ${w} ${game}: ${(e as Error).message.split("\n")[0]} ${errors.join(" ")}`);
        await p.screenshot({ path: `${out}/failed-${game}-${w}.jpg`, type: "jpeg", quality: 80 });
      }
      await p.close();
    }
    await ctx.close();
  }
} finally {
  await shut(browser);
}
console.log(bad ? `${bad} faults` : "ALL OK");
process.exit(bad ? 1 : 0);
